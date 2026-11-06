import asyncio
import logging
import time
from typing import Dict, Any, List
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.middleware.cors import CORSMiddleware
import httpx
import psutil
import json

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("TelemetryServer")

OLLAMA_BASE_URL = "http://localhost:11434"

# Try initializing NVIDIA ML library for GPU/VRAM monitoring
NVML_AVAILABLE = False
try:
    import pynvml
    pynvml.nvmlInit()
    device_count = pynvml.nvmlDeviceGetCount()
    if device_count > 0:
        NVML_AVAILABLE = True
        logger.info(f"NVIDIA GPU detected. Found {device_count} device(s).")
    else:
        logger.warning("No NVIDIA GPUs found via NVML.")
except Exception as e:
    logger.warning(f"pynvml initialization failed: {e}. Falling back to RAM/CPU telemetry.")


def get_hardware_telemetry() -> Dict[str, Any]:
    """Polls physical system resources (GPU VRAM, System RAM, CPU usage)."""
    ram = psutil.virtual_memory()
    ram_used_gb = round(ram.used / (1024 ** 3), 2)
    ram_total_gb = round(ram.total / (1024 ** 3), 2)
    ram_percent = ram.percent
    cpu_percent = psutil.cpu_percent(interval=None)

    vram_used_gb = 0.0
    vram_total_gb = 0.0
    vram_percent = 0.0
    gpu_utilization = 0.0
    gpu_name = "N/A"

    if NVML_AVAILABLE:
        try:
            handle = pynvml.nvmlDeviceGetHandleByIndex(0)
            gpu_name = pynvml.nvmlDeviceGetName(handle)
            mem_info = pynvml.nvmlDeviceGetMemoryInfo(handle)
            vram_used_gb = round(mem_info.used / (1024 ** 3), 2)
            vram_total_gb = round(mem_info.total / (1024 ** 3), 2)
            vram_percent = round((mem_info.used / mem_info.total) * 100, 1)
            utilization = pynvml.nvmlDeviceGetUtilizationRates(handle)
            gpu_utilization = float(utilization.gpu)
        except Exception as err:
            logger.error(f"Error reading GPU telemetry: {err}")

    return {
        "event": "telemetry_tick",
        "timestamp": time.time(),
        "gpu": {
            "name": gpu_name if isinstance(gpu_name, str) else gpu_name.decode('utf-8', errors='ignore'),
            "vram_used_gb": vram_used_gb,
            "vram_total_gb": vram_total_gb,
            "vram_percent": vram_percent,
            "utilization_percent": gpu_utilization
        },
        "system": {
            "ram_used_gb": ram_used_gb,
            "ram_total_gb": ram_total_gb,
            "ram_percent": ram_percent,
            "cpu_percent": cpu_percent
        }
    }


# Initialize FastAPI App
app = FastAPI(title="LLM Local Hardware & Ollama Visualizer")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
async def health_check():
    return {"status": "ok", "nvml_active": NVML_AVAILABLE}


# --- OLLAMA PROXY ENDPOINTS ---

@app.get("/api/models")
async def list_local_models():
    """Fetches the list of installed models from Ollama."""
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(f"{OLLAMA_BASE_URL}/api/tags")
            if response.status_code == 200:
                return response.json()
            raise HTTPException(status_code=response.status_code, detail="Failed to fetch models from Ollama")
    except httpx.ConnectError:
        raise HTTPException(status_code=503, detail="Ollama is not running. Please start Ollama locally.")


@app.get("/api/running")
async def list_running_models():
    """Checks which models are currently loaded into VRAM/RAM by Ollama."""
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(f"{OLLAMA_BASE_URL}/api/ps")
            if response.status_code == 200:
                return response.json()
            return {"models": []}
    except httpx.ConnectError:
        return {"models": []}


@app.post("/api/unload")
async def unload_model(data: dict):
    """Evicts a model from VRAM/RAM by sending keep_alive: 0 to Ollama."""
    model_name = data.get("model")
    if not model_name:
        raise HTTPException(status_code=400, detail="Model name is required")
    
    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{OLLAMA_BASE_URL}/api/generate",
                json={"model": model_name, "keep_alive": 0},
                timeout=10.0
            )
            return {"status": "success", "message": f"Model {model_name} unloaded from memory."}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to unload model: {str(e)}")


@app.websocket("/ws/telemetry")
async def websocket_telemetry_endpoint(websocket: WebSocket):
    """Streams hardware stats every 500ms."""
    await websocket.accept()
    logger.info("Client connected to telemetry stream.")
    try:
        while True:
            telemetry_data = get_hardware_telemetry()
            await websocket.send_json(telemetry_data)
            await asyncio.sleep(0.5)
    except WebSocketDisconnect:
        logger.info("Client disconnected from telemetry stream.")
    except Exception as e:
        logger.error(f"WebSocket error: {e}")
        await websocket.close()


@app.websocket("/ws/chat")
async def websocket_chat_proxy(websocket: WebSocket):
    """
    Proxies chat prompts to Ollama, streams response tokens back via WebSocket,
    and calculates Tokens per Second (t/s) and Time to First Token (TTFT).
    """
    await websocket.accept()
    try:
        while True:
            data = await websocket.receive_json()
            model = data.get("model")
            prompt = data.get("prompt")
            
            if not model or not prompt:
                await websocket.send_json({"error": "Model and prompt are required."})
                continue

            payload = {
                "model": model,
                "messages": [{"role": "user", "content": prompt}]
            }

            start_time = time.time()
            first_token_time = None
            eval_count = 0
            eval_duration = 0

            async with httpx.AsyncClient(timeout=None) as client:
                async with client.stream("POST", f"{OLLAMA_BASE_URL}/api/chat", json=payload) as response:
                    if response.status_code != 200:
                        await websocket.send_json({"error": "Ollama chat error", "status": response.status_code})
                        continue

                    async for line in response.aiter_lines():
                        if line:
                            chunk = json.loads(line)
                            message_chunk = chunk.get("message", {}).get("content", "")
                            
                            if message_chunk and first_token_time is None:
                                first_token_time = time.time()

                            if chunk.get("done", False):
                                eval_count = chunk.get("eval_count", 0)
                                eval_duration = chunk.get("eval_duration", 1)
                                
                                tps = round((eval_count / eval_duration) * 1e9, 2) if eval_duration > 0 else 0.0
                                ttft_ms = round((first_token_time - start_time) * 1000, 2) if first_token_time else 0.0

                                await websocket.send_json({
                                    "done": True,
                                    "metrics": {
                                        "tokens_per_second": tps,
                                        "ttft_ms": ttft_ms,
                                        "eval_count": eval_count
                                    }
                                })
                            else:
                                await websocket.send_json({
                                    "done": False,
                                    "token": message_chunk
                                })

    except WebSocketDisconnect:
        logger.info("Chat client disconnected.")
    except Exception as e:
        logger.error(f"Chat proxy error: {e}")
        try:
            await websocket.send_json({"error": str(e)})
        except:
            pass


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("telemetry_server:app", host="0.0.0.0", port=8000, reload=True)
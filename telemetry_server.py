import asyncio
import logging
from typing import Dict, Any
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
import psutil

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("TelemetryServer")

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
    
    # 1. System RAM Stats
    ram = psutil.virtual_memory()
    ram_used_gb = round(ram.used / (1024 ** 3), 2)
    ram_total_gb = round(ram.total / (1024 ** 3), 2)
    ram_percent = ram.percent

    # 2. CPU Usage
    cpu_percent = psutil.cpu_percent(interval=None)

    # 3. GPU VRAM & Utilization Stats
    vram_used_gb = 0.0
    vram_total_gb = 0.0
    vram_percent = 0.0
    gpu_utilization = 0.0
    gpu_name = "N/A"

    if NVML_AVAILABLE:
        try:
            # Monitoring primary GPU (Index 0)
            handle = pynvml.nvmlDeviceGetHandleByIndex(0)
            gpu_name = pynvml.nvmlDeviceGetName(handle)
            
            # Memory Info
            mem_info = pynvml.nvmlDeviceGetMemoryInfo(handle)
            vram_used_gb = round(mem_info.used / (1024 ** 3), 2)
            vram_total_gb = round(mem_info.total / (1024 ** 3), 2)
            vram_percent = round((mem_info.used / mem_info.total) * 100, 1)

            # GPU Core Utilization
            utilization = pynvml.nvmlDeviceGetUtilizationRates(handle)
            gpu_utilization = float(utilization.gpu)
        except Exception as err:
            logger.error(f"Error reading GPU telemetry: {err}")

    return {
        "event": "telemetry_tick",
        "timestamp": asyncio.get_event_loop().time(),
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
app = FastAPI(title="LLM Local Hardware Telemetry")

# Enable CORS for frontend connection
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
async def health_check():
    """Simple REST health check endpoint."""
    return {"status": "ok", "nvml_active": NVML_AVAILABLE, "rating":"Approved"}


@app.websocket("/ws/telemetry")
async def websocket_telemetry_endpoint(websocket: WebSocket):
    """
    WebSocket endpoint streaming live VRAM and RAM stats 
    every 500ms to connected frontend clients.
    """
    await websocket.accept()
    logger.info("Client connected to telemetry stream.")
    
    try:
        while True:
            # Gather current metrics
            telemetry_data = get_hardware_telemetry()
            
            # Send JSON payload across WebSocket
            await websocket.send_json(telemetry_data)
            
            # Sample every 500ms
            await asyncio.sleep(0.5)
            
    except WebSocketDisconnect:
        logger.info("Client disconnected from telemetry stream.")
    except Exception as e:
        logger.error(f"WebSocket error: {e}")
        await websocket.close()


if __name__ == "__main__":
    import uvicorn
    # Run server on port 8000
    uvicorn.run("telemetry_server:app", host="0.0.0.0", port=8000, reload=True)
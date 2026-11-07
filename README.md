# ⚡ Local LLM Telemetry & Hardware Visualizer

A real-time hardware telemetry visualizer and dynamic chat interface built for monitoring local LLMs (running via **Ollama**). Track VRAM pressure, System RAM, GPU utilization, Time to First Token (**TTFT**), and generation speeds (**t/s**) live as your models stream back responses.

Designed & Built with ⚡ by **Harry**.

---

## 📸 Key Features

- **Real-Time Hardware Telemetry:** Streams live GPU VRAM usage, System RAM, and CPU utilization via WebSockets (500ms intervals).
- **Dynamic Recharts Dashboard:** Visualizes memory pressure and resource spikes as models parse prompts and generate tokens.
- **Ollama Control Hub:** 
  - Dynamically lists installed local models (`/api/tags`).
  - Monitors currently loaded models in memory (`/api/ps`).
  - Hot-swaps models and evicts VRAM instantly on-demand using `keep_alive: 0`.
- **Live Streaming Chat & Performance Metrics:** 
  - Real-time token streaming proxy (`/ws/chat`).
  - Automatically calculates **Tokens per Second ($t/s$)**, **Time to First Token (TTFT)** in milliseconds, and total token count.
- **Sleek Modern UI:** Crafted with React, Tailwind CSS v4, and a clean dark theme featuring orange accents and green chat highlights.

---

## 🛠️ Tech Stack

### **Backend**
- **Framework:** FastAPI (Python 3.10+)
- **ASGI Server:** Uvicorn (Standard with WebSocket handlers)
- **Telemetry Samplers:** `pynvml` (NVIDIA ML Engine) & `psutil` (System RAM/CPU)
- **HTTP Client:** `httpx` (Async Ollama REST proxy)

### **Frontend**
- **Framework:** Vite + React
- **Styling:** Tailwind CSS v4
- **Data Visualization:** Recharts
- **Icons:** Lucide React

---

## 📁 Project Structure

```text
LLM-Visualizer/
│
├── telemetry_server.py         # FastAPI WebSocket & Ollama proxy backend
├── test_ws.py                  # Standalone WebSocket connection test script
├── venv/                       # Python virtual environment
│
└── frontend/                   # React + Vite frontend application
    ├── src/
    │   ├── App.jsx             # Main dashboard & telemetry UI
    │   ├── App.css
    │   └── index.css           # Tailwind CSS v4 entry point
    ├── vite.config.js          # Vite config with @tailwindcss/vite plugin
    └── package.json
```

---

## 🚀 Getting Started

### **Prerequisites**
1. **Ollama:** Download and start Ollama locally from [ollama.com](https://ollama.com).
2. **Node.js & npm:** Ensure Node.js (v18+) is installed.
3. **Python:** Ensure Python 3.10+ is installed.

---

### **1. Backend Setup (FastAPI)**

1. Open your terminal in the root project directory:
   ```bash
   # Activate your virtual environment
   venv\Scripts\activate      # Windows
   # source venv/bin/activate  # macOS / Linux
   ```

2. Install required dependencies:
   ```bash
   pip install fastapi "uvicorn[standard]" psutil nvidia-ml-py httpx websockets
   ```

3. Start the telemetry server:
   ```bash
   python telemetry_server.py
   ```
   *The server will start running on `http://localhost:8000`.*

---

### **2. Frontend Setup (React + Vite)**

1. Open a second terminal tab inside the `frontend/` directory:
   ```bash
   cd frontend
   ```

2. Install JavaScript packages:
   ```bash
   npm install
   ```

3. Launch the development server:
   ```bash
   npm run dev
   ```
   *Navigate to `http://localhost:5173` in your browser.*

---

## 🧪 Verification & Usage

1. Open **`http://localhost:5173`** in your browser.
2. Confirm the top-left **VRAM** and **RAM** cards start updating live every 500ms.
3. Pick an installed model from the **Active Model Selector** dropdown.
4. Send a message in the chat box:
   - Watch the **Recharts line graph** spike vertically as the model loads into VRAM.
   - Inspect the real-time speed metric (**t/s**) and TTFT in the top session header once generation completes.
5. Click **Unload** under *Loaded in Memory* to drop the model out of VRAM instantly and watch your graph return to baseline.

---
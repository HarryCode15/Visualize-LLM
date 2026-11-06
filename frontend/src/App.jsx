import './App.css'
import { useState, useEffect, useRef } from 'react';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { Cpu, HardDrive, Terminal, Send, Trash2, RefreshCw, Activity } from 'lucide-react';

export default function App() {
  // Telemetry state
  const [telemetryHistory, setTelemetryHistory] = useState([]);
  const [currentStats, setCurrentStats] = useState({
    gpu: { name: 'N/A', vram_used_gb: 0, vram_total_gb: 0, vram_percent: 0, utilization_percent: 0 },
    system: { ram_used_gb: 0, ram_total_gb: 0, ram_percent: 0, cpu_percent: 0 }
  });

  // Model & Chat state
  const [models, setModels] = useState([]);
  const [runningModels, setRunningModels] = useState([]);
  const [selectedModel, setSelectedModel] = useState('');
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [lastMetrics, setLastMetrics] = useState(null);

  const chatSocketRef = useRef(null);
  const messagesEndRef = useRef(null);

  // 1. Connect to Hardware Telemetry WebSocket
  useEffect(() => {
    const ws = new WebSocket("ws://localhost:8000/ws/telemetry");
    
    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      setCurrentStats(data);
      
      setTelemetryHistory((prev) => {
        const newHistory = [...prev, {
          time: new Date().toLocaleTimeString(),
          vram: data.gpu.vram_used_gb,
          ram: data.system.ram_used_gb,
          cpu: data.system.cpu_percent
        }];
        if (newHistory.length > 30) newHistory.shift();
        return newHistory;
      });
    };

    return () => ws.close();
  }, []);

  // 2. Fetch Installed Models & Running Status
  const fetchModels = async () => {
    try {
      const res = await fetch("http://localhost:8000/api/models");
      const data = await res.json();
      if (data.models) {
        setModels(data.models);
        if (data.models.length > 0 && !selectedModel) {
          setSelectedModel(data.models[0].name);
        }
      }
    } catch (err) {
      console.error("Failed to fetch models:", err);
    }
  };

  const fetchRunningModels = async () => {
    try {
      const res = await fetch("http://localhost:8000/api/running");
      const data = await res.json();
      setRunningModels(data.models || []);
    } catch (err) {
      console.error("Failed to fetch running models:", err);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchModels();
    fetchRunningModels();
    const interval = setInterval(fetchRunningModels, 3000);
    return () => clearInterval(interval);
  }, []);

  // 3. Connect to Chat WebSocket Proxy
  useEffect(() => {
    const chatWs = new WebSocket("ws://localhost:8000/ws/chat");
    chatSocketRef.current = chatWs;

    chatWs.onmessage = (event) => {
      const data = JSON.parse(event.data);
      
      if (data.error) {
        alert(data.error);
        setIsGenerating(false);
        return;
      }

      if (data.done) {
        setLastMetrics(data.metrics);
        setIsGenerating(false);
      } else if (data.token) {
        setMessages((prev) => {
          const lastMsg = prev[prev.length - 1];
          if (lastMsg && lastMsg.role === 'assistant' && lastMsg.isStreaming) {
            return [
              ...prev.slice(0, -1),
              { ...lastMsg, content: lastMsg.content + data.token }
            ];
          }
          return [...prev, { role: 'assistant', content: data.token, isStreaming: true }];
        });
      }
    };

    return () => chatWs.close();
  }, []);

  // Auto-scroll chat window
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSendMessage = (e) => {
    e.preventDefault();
    if (!prompt.trim() || !selectedModel || isGenerating) return;

    const userMessage = { role: 'user', content: prompt };
    setMessages((prev) => [...prev, userMessage]);
    setIsGenerating(true);
    setLastMetrics(null);

    chatSocketRef.current.send(JSON.stringify({
      model: selectedModel,
      prompt: prompt
    }));

    setPrompt('');
  };

  const handleUnloadModel = async (modelName) => {
    try {
      await fetch("http://localhost:8000/api/unload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: modelName })
      });
      fetchRunningModels();
    } catch (err) {
      console.error("Failed to unload model:", err);
    }
  };

  return (
    <div className="flex h-screen bg-black text-neutral-100 font-sans overflow-hidden">
      
      {/* LEFT SIDE: Telemetry & Model Management Dashboard */}
      <div className="w-1/3 border-r border-neutral-900 flex flex-col p-4 bg-neutral-950">
        <div className="flex items-center gap-2 mb-6">
          <Activity className="text-orange-500 w-6 h-6 animate-pulse" />
          <h1 className="text-lg font-bold tracking-wider uppercase text-orange-500">LLM Telemetry Visualizer</h1>
        </div>

        {/* Hardware Status Cards */}
        <div className="grid grid-cols-2 gap-3 mb-6">
          <div className="bg-neutral-900/80 border border-neutral-850 p-3 rounded-lg">
            <div className="flex items-center justify-between text-neutral-400 text-xs mb-1">
              <span>GPU VRAM</span>
              <Cpu className="w-4 h-4 text-orange-500" />
            </div>
            <div className="text-xl font-bold text-neutral-100">{currentStats.gpu.vram_used_gb} GB</div>
            <div className="text-xs text-neutral-500">of {currentStats.gpu.vram_total_gb} GB ({currentStats.gpu.vram_percent}%)</div>
          </div>

          <div className="bg-neutral-900/80 border border-neutral-850 p-3 rounded-lg">
            <div className="flex items-center justify-between text-neutral-400 text-xs mb-1">
              <span>System RAM</span>
              <HardDrive className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="text-xl font-bold text-neutral-100">{currentStats.system.ram_used_gb} GB</div>
            <div className="text-xs text-neutral-500">of {currentStats.system.ram_total_gb} GB ({currentStats.system.ram_percent}%)</div>
          </div>
        </div>

        {/* Real-time Telemetry Line Chart */}
        <div className="bg-neutral-900/80 border border-neutral-850 p-3 rounded-lg mb-6 flex-1 flex flex-col">
          <span className="text-xs font-semibold text-neutral-400 mb-2 uppercase tracking-wide">Memory Pressure (GB)</span>
          <div className="flex-1 w-full min-h-[160px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={telemetryHistory}>
                <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
                <XAxis dataKey="time" stroke="#737373" textAnchor="end" tick={false} />
                <YAxis stroke="#737373" domain={[0, 'auto']} />
                <Tooltip contentStyle={{ backgroundColor: '#0a0a0a', borderColor: '#262626', color: '#f5f5f5' }} />
                <Line type="monotone" dataKey="vram" stroke="#f97316" strokeWidth={2} dot={false} name="VRAM (GB)" />
                <Line type="monotone" dataKey="ram" stroke="#10b981" strokeWidth={2} dot={false} name="RAM (GB)" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Model Selector & Control Center */}
        <div className="bg-neutral-900/80 border border-neutral-850 p-4 rounded-lg mb-4">
          <label className="block text-xs font-semibold text-neutral-400 mb-2 uppercase tracking-wide">Active Model Selector</label>
          <div className="flex gap-2 mb-4">
            <select 
              value={selectedModel} 
              onChange={(e) => setSelectedModel(e.target.value)}
              className="flex-1 bg-black border border-neutral-800 rounded px-3 py-2 text-sm text-neutral-200 focus:outline-none focus:border-orange-500"
            >
              {models.map((m) => (
                <option key={m.name} value={m.name}>{m.name}</option>
              ))}
            </select>
            <button onClick={fetchModels} className="p-2 bg-neutral-800 hover:bg-neutral-700 rounded text-neutral-300 transition-colors">
              <RefreshCw className="w-4 h-4 text-orange-500" />
            </button>
          </div>

          {/* Running Models Monitor */}
          <div className="text-xs text-neutral-400 font-semibold mb-1">Loaded in Memory:</div>
          {runningModels.length === 0 ? (
            <div className="text-xs text-neutral-500 italic">No models currently loaded.</div>
          ) : (
            runningModels.map((rm) => (
              <div key={rm.name} className="flex items-center justify-between bg-black p-2 rounded border border-neutral-850 text-xs">
                <span className="text-orange-400 font-medium truncate">{rm.name}</span>
                <button 
                  onClick={() => handleUnloadModel(rm.name)}
                  className="flex items-center gap-1 text-rose-400 hover:text-rose-300 bg-rose-950/30 px-2 py-1 rounded transition-colors"
                >
                  <Trash2 className="w-3 h-3" /> Unload
                </button>
              </div>
            ))
          )}
        </div>

        {/* Branding Footer */}
        <div className="pt-2 text-center border-t border-neutral-900">
          <p className="text-xs text-neutral-500 font-medium tracking-wider">
            Built with by <span className="text-orange-400 font-bold">HarryCode15</span>
          </p>
        </div>

      </div>

      {/* RIGHT SIDE: Chat Interface & Performance Metrics */}
      <div className="flex-1 flex flex-col bg-black">
        
        {/* Top Header with Metrics */}
        <div className="border-b border-neutral-900 p-4 flex items-center justify-between bg-neutral-950">
          <div className="flex items-center gap-2">
            <Terminal className="w-5 h-5 text-orange-500" />
            <span className="font-semibold text-sm">Active Session: <span className="text-orange-400">{selectedModel || 'None'}</span></span>
          </div>
          
          {lastMetrics && (
            <div className="flex items-center gap-4 text-xs bg-neutral-900 border border-neutral-800 px-3 py-1.5 rounded-lg">
              <div>Speed: <span className="text-emerald-400 font-bold">{lastMetrics.tokens_per_second} t/s</span></div>
              <div>TTFT: <span className="text-orange-400 font-bold">{lastMetrics.ttft_ms} ms</span></div>
              <div>Tokens: <span className="text-neutral-300 font-bold">{lastMetrics.eval_count}</span></div>
            </div>
          )}
        </div>

        {/* Message Log */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-neutral-600">
              <Terminal className="w-12 h-12 mb-2 stroke-1 text-neutral-700" />
              <p className="text-sm">Send a prompt below to start chatting and watch your VRAM spike in real-time.</p>
            </div>
          ) : (
            messages.map((msg, index) => (
              <div key={index} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-xl rounded-lg p-4 text-sm leading-relaxed ${
                  msg.role === 'user' 
                    ? 'bg-emerald-600 text-white font-medium shadow-md' 
                    : 'bg-emerald-950/40 border border-emerald-900/60 text-emerald-100 shadow-sm'
                }`}>
                  {msg.content}
                </div>
              </div>
            ))
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Prompt Input Footer */}
        <div className="p-4 border-t border-neutral-900 bg-neutral-950">
          <form onSubmit={handleSendMessage} className="flex gap-2">
            <input 
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={`Message ${selectedModel}...`}
              disabled={isGenerating}
              className="flex-1 bg-black border border-neutral-800 rounded-lg px-4 py-3 text-sm text-neutral-200 focus:outline-none focus:border-orange-500 disabled:opacity-50"
            />
            <button 
              type="submit" 
              disabled={isGenerating || !prompt.trim()}
              className="bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white px-5 rounded-lg flex items-center justify-center transition-colors"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>

      </div>

    </div>
  );
}
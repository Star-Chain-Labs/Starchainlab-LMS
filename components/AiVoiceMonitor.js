"use client";
import { useEffect, useRef, useState } from "react";
import { toast } from "../lib/toast";
import { Btn } from "./ui";

export default function AiVoiceMonitor({ crm }) {
  const [data, setData] = useState(null);
  const [whisper, setWhisper] = useState("");
  const [selectedCallId, setSelectedCallId] = useState("");
  const [listening, setListening] = useState(false);
  const canvasRef = useRef(null);
  const rafRef = useRef(null);

  const load = async () => {
    try {
      const r = await crm.api("/ai-voice/monitor");
      setData(r);
      if (!selectedCallId && r?.recentCalls?.[0]?.callId) {
        setSelectedCallId(r.recentCalls[0].callId);
      }
    } catch {}
  };

  useEffect(() => {
    load();
    const iv = setInterval(load, 8000);
    return () => clearInterval(iv);
  }, []);

  // Web Audio AnalyserNode waveform preview (lightweight, zero extra library)
  useEffect(() => {
    if (!listening || !canvasRef.current) return;
    let ctx;
    let analyser;
    let src;
    let stream;
    let stopped = false;

    navigator.mediaDevices
      ?.getUserMedia?.({ audio: true })
      .then((s) => {
        if (stopped) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        src = ctx.createMediaStreamSource(s);
        src.connect(analyser);
        const buf = new Uint8Array(analyser.frequencyBinCount);
        const draw = () => {
          if (stopped || !canvasRef.current) return;
          analyser.getByteFrequencyData(buf);
          const c = canvasRef.current;
          const g = c.getContext("2d");
          g.clearRect(0, 0, c.width, c.height);
          const bw = Math.max(3, Math.floor(c.width / buf.length));
          for (let i = 0; i < buf.length; i++) {
            const h = Math.max(2, (buf[i] / 255) * c.height);
            g.fillStyle = "var(--accent, #e11d48)";
            g.fillRect(i * bw, c.height - h, bw - 1, h);
          }
          rafRef.current = requestAnimationFrame(draw);
        };
        draw();
      })
      .catch(() => setListening(false));

    return () => {
      stopped = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      try { stream?.getTracks().forEach((t) => t.stop()); } catch {}
      try { ctx?.close(); } catch {}
    };
  }, [listening]);

  const sendAction = async (action) => {
    if (!selectedCallId) return toast("Select a call first", "err");
    try {
      await crm.api("/ai-voice/monitor", {
        method: "POST",
        body: { action, callId: selectedCallId, text: whisper },
      });
      if (action === "whisper") setWhisper("");
      toast(`Action '${action}' sent`, "ok");
      load();
    } catch (err) {
      toast(err.message || "Action failed", "err");
    }
  };

  if (!data) return null;
  const w = data.weekly || {};

  return (
    <div className="card mb-3">
      <div className="card-header d-flex justify-content-between align-items-center flex-wrap gap-2">
        <div className="d-flex align-items-center gap-2">
          <span className="badge bg-success-subtle text-success">
            AI Voice Monitor • {data.activePromptVersion || "v1.0"}
          </span>
          <small className="text-muted">
            Escalation: {data.escalationNumber || "—"} | {data.killSwitch ? "PAUSED" : "ACTIVE"}
          </small>
        </div>
        <div className="d-flex align-items-center gap-2 flex-wrap">
          <span className="badge bg-light text-dark border">Calls 7d: {w.totalCalls ?? 0}</span>
          <span className="badge bg-light text-dark border">Pickup: {w.pickupRate ?? 0}%</span>
          <span className="badge bg-light text-dark border">Transfer: {w.transferRate ?? 0}%</span>
          <span className="badge bg-light text-dark border">Unanswered Q: {w.unansweredQuestions ?? 0}</span>
        </div>
      </div>
      <div className="card-body">
        <div className="d-flex flex-wrap align-items-center gap-2">
          <Btn i="headphones" onClick={() => setListening((v) => !v)}>
            {listening ? "Stop Waveform" : "Listen / Waveform"}
          </Btn>
          <input
            className="form-control form-control-sm"
            style={{ maxWidth: 260 }}
            placeholder="Whisper instruction to AI..."
            value={whisper}
            onChange={(e) => setWhisper(e.target.value)}
          />
          <Btn i="send" onClick={() => sendAction("whisper")}>Whisper</Btn>
          <Btn i="user-check" onClick={() => sendAction("take_over")}>Take Over</Btn>
          <Btn i="phone-off" onClick={() => sendAction("disconnect")}>Disconnect</Btn>
          {listening && <canvas ref={canvasRef} width={160} height={28} className="rounded border" />}
        </div>
      </div>
    </div>
  );
}

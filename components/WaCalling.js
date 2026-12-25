"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Modal } from "./ui";
import { toast } from "../lib/toast";

export function useCallingStatus(active = true) {
  const [st, setSt] = useState({
    state: "not_connected",
    connectedNumber: "",
    qr: "",
    lastError: "",
    activeCall: null,
  });

  const refresh = async () => {
    try {
      const r = await fetch("/api/calling/session/status", {
        credentials: "include",
        cache: "no-store",
      });
      if (r.ok) {
        const j = await r.json();
        setSt(j);
        return j;
      }
    } catch {}
    return null;
  };

  useEffect(() => {
    if (!active) return;
    refresh();
    const t = setInterval(refresh, 8000);
    return () => clearInterval(t);
  }, [active]);

  return { status: st, setStatus: setSt, refresh };
}

export function CallingSetupCard({ wahaConnected }) {
  const [st, setSt] = useState({
    state: "not_connected",
    connectedNumber: "",
    qr: "",
    lastError: "",
  });
  const [bz, setBz] = useState(false);

  useEffect(() => {
    if (!wahaConnected) return;
    let es = null;
    try {
      es = new EventSource("/api/calling/session/qr/stream", {
        withCredentials: true,
      });
      es.onmessage = (ev) => {
        try {
          const d = JSON.parse(ev.data);
          if (d && d.state) setSt(d);
        } catch {}
      };
    } catch {}
    fetch("/api/calling/session/status", {
      credentials: "include",
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.state) setSt(d);
      })
      .catch(() => {});
    return () => {
      try {
        es?.close();
      } catch {}
    };
  }, [wahaConnected]);

  if (!wahaConnected) {
    return (
      <div className="p-3 border rounded bg-light">
        <div className="d-flex justify-content-between align-items-center mb-1">
          <h6 className="mb-0 fw-semibold">Calling setup</h6>
          <span className="badge badge-soft-secondary">WAHA required</span>
        </div>
        <small className="text-muted d-block">
          Connect WhatsApp Web (WAHA) first to enable WhatsApp Calling setup.
        </small>
      </div>
    );
  }

  const callAction = async (path, okMsg) => {
    setBz(true);
    try {
      const r = await fetch(path, { method: "POST", credentials: "include" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error || "Request failed");
      if (okMsg) toast.success(okMsg);
      const s = await fetch("/api/calling/session/status", {
        credentials: "include",
        cache: "no-store",
      })
        .then((x) => x.json())
        .catch(() => null);
      if (s?.state) setSt(s);
    } catch (e) {
      toast.error(e.message || "Calling action failed");
    }
    setBz(false);
  };

  const badge =
    st.state === "connected" ? (
      <span className="badge badge-soft-success">Calling live</span>
    ) : st.state === "waiting_qr" ? (
      <span className="badge badge-soft-warning">Waiting for QR scan</span>
    ) : st.state === "disconnected" ? (
      <span className="badge badge-soft-danger">Disconnected</span>
    ) : (
      <span className="badge badge-soft-secondary">Not connected</span>
    );

  return (
    <div className="p-3 border rounded">
      <div className="d-flex justify-content-between align-items-center mb-2">
        <h6 className="mb-0 fw-semibold">Calling setup (Separate Device)</h6>
        {badge}
      </div>
      {st.state === "connected" && (
        <div className="mb-2">
          <small className="text-success fw-semibold d-block">
            Connected number: +{st.connectedNumber || "Linked"}
          </small>
          <small className="text-muted d-block">
            WhatsApp Call button is now enabled on leads. All calls are recorded
            &amp; uploaded to Google Drive.
          </small>
        </div>
      )}
      {st.state === "waiting_qr" && (
        <div className="text-center my-2">
          {st.qr ? (
            <img
              src={st.qr}
              alt="WhatsApp Calling QR"
              width={200}
              height={200}
              style={{
                background: "#fff",
                padding: 6,
                borderRadius: 8,
                border: "1px solid #e2e8f0",
              }}
            />
          ) : (
            <div className="py-3">
              <div className="spin mx-auto mb-1" />
              <small className="text-muted">Generating calling QR…</small>
            </div>
          )}
          <small className="text-muted d-block mt-1">
            Scan this second QR with WhatsApp → Linked Devices on your calling
            phone.
          </small>
        </div>
      )}
      {st.lastError && st.state !== "connected" && (
        <small className="text-danger d-block mb-2">{st.lastError}</small>
      )}
      <div className="d-flex gap-2 flex-wrap pt-2 border-top">
        {st.state === "not_connected" && (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={bz}
            onClick={() =>
              callAction(
                "/api/calling/session/start",
                "Starting calling session…",
              )
            }
          >
            <i className="ti ti-qrcode me-1" />
            {bz ? "Starting…" : "Connect Calling"}
          </button>
        )}
        {st.state === "disconnected" && (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={bz}
            onClick={() =>
              callAction("/api/calling/session/start", "Reconnecting calling…")
            }
          >
            <i className="ti ti-refresh me-1" />
            {bz ? "Reconnecting…" : "Reconnect"}
          </button>
        )}
        {(st.state === "connected" ||
          st.state === "waiting_qr" ||
          st.state === "disconnected") && (
          <button
            type="button"
            className="btn btn-sm btn-outline-danger"
            disabled={bz}
            onClick={() =>
              callAction(
                "/api/calling/session/logout",
                "Calling session logged out",
              )
            }
          >
            <i className="ti ti-logout me-1" />
            Logout
          </button>
        )}
      </div>
    </div>
  );
}

export function WaCallModal({ lead, phone, onClose, onEnded }) {
  const [callState, setCallState] = useState("starting");
  const [wasConnected, setWasConnected] = useState(false);
  const [callId, setCallId] = useState("");
  const [err, setErr] = useState("");
  const [muted, setMuted] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [note, setNote] = useState("");
  const [follow, setFollow] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [sec, setSec] = useState(0);
  const mutedRef = useRef(false);
  const wsRef = useRef(null);
  const ctxRef = useRef(null);
  const streamRef = useRef(null);
  const sourceRef = useRef(null);
  const procRef = useRef(null);
  const gainRef = useRef(null);
  const nextPlayAtRef = useRef(0);

  mutedRef.current = muted;

  useEffect(() => {
    if (callState !== "connected") return;
    const t = setInterval(() => setSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [callState]);

  useEffect(() => {
    let cancelled = false;
    let audioCtx = null;
    const cleanup = () => {
      try {
        procRef.current?.disconnect();
      } catch {}
      try {
        sourceRef.current?.disconnect();
      } catch {}
      try {
        gainRef.current?.disconnect();
      } catch {}
      procRef.current = null;
      sourceRef.current = null;
      gainRef.current = null;
      try {
        wsRef.current?.close();
      } catch {}
      try {
        streamRef.current?.getTracks().forEach((t) => t.stop());
      } catch {}
      try {
        ctxRef.current?.close();
      } catch {}
    };

    (async () => {
      try {
        // Call lagne se pehle mic, warna lead ko khamoshi sunai deti hai
        if (!navigator.mediaDevices?.getUserMedia)
          throw new Error("Mic ke liye CRM ko localhost ya https par kholein");
        const micStream = await navigator.mediaDevices
          .getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          })
          .catch(() => {
            throw new Error("Browser me mic permission Allow karein");
          });
        if (cancelled) {
          micStream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = micStream;
        const r = await fetch("/api/calling/call", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ leadId: lead?.id || "", phone }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j?.error || "Failed to place WhatsApp call");
        if (cancelled) return;
        setCallId(j.callId);
        setCallState(j.status || "calling");

        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        audioCtx = new AudioCtx({ sampleRate: 16000 });
        audioCtx.resume?.().catch(() => {});
        ctxRef.current = audioCtx;
        nextPlayAtRef.current = audioCtx.currentTime;

        const ws = new WebSocket(j.wsUrl);
        ws.binaryType = "arraybuffer";
        wsRef.current = ws;

        ws.onmessage = (ev) => {
          if (typeof ev.data === "string") {
            try {
              const msg = JSON.parse(ev.data);
              if (msg.type === "call_state") {
                setCallState(msg.state);
                if (msg.state === "connected") setWasConnected(true);
                if (msg.state === "ended") {
                  cleanup();
                  setMinimized(false);
                  onEnded?.();
                }
              }
            } catch {}
            return;
          }
          const i16 = new Int16Array(ev.data);
          if (!i16.length || !ctxRef.current) return;
          const f32 = new Float32Array(i16.length);
          for (let i = 0; i < i16.length; i++) f32[i] = i16[i] / 32768;
          const buf = audioCtx.createBuffer(1, f32.length, 16000);
          buf.copyToChannel(f32, 0);
          const src = audioCtx.createBufferSource();
          src.buffer = buf;
          src.connect(audioCtx.destination);
          const startAt = Math.max(audioCtx.currentTime, nextPlayAtRef.current);
          src.start(startAt);
          nextPlayAtRef.current = startAt + buf.duration;
        };

        {
          const source = audioCtx.createMediaStreamSource(micStream);
          const proc = audioCtx.createScriptProcessor(512, 1, 1);
          const silentGain = audioCtx.createGain();
          silentGain.gain.value = 0;
          sourceRef.current = source;
          procRef.current = proc;
          gainRef.current = silentGain;
          proc.onaudioprocess = (e) => {
            if (ws.readyState !== WebSocket.OPEN) return;
            if (audioCtx.state === "suspended")
              audioCtx.resume().catch(() => {});
            const input = e.inputBuffer.getChannelData(0);
            const i16 = new Int16Array(input.length);
            if (!mutedRef.current) {
              for (let i = 0; i < input.length; i++) {
                const s = Math.max(-1, Math.min(1, input[i]));
                i16[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
              }
            }
            ws.send(i16.buffer);
          };
          source.connect(proc);
          proc.connect(silentGain);
          silentGain.connect(audioCtx.destination);
        }
      } catch (e) {
        if (!cancelled) {
          setErr(e.message || "Call failed");
          setCallState("ended");
        }
      }
    })();

    return () => {
      cancelled = true;
      cleanup();
    };
  }, [lead?.id, phone]);

  const hangup = async () => {
    try {
      await fetch("/api/calling/hangup", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callId }),
      });
    } catch {}
    setCallState("ended");
    setMinimized(false);
    onEnded?.();
  };

  const saveSummary = async (e) => {
    e?.preventDefault?.();
    if (!note.trim() && !follow) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      await fetch("/api/calling/note", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          callId,
          leadId: lead?.id || "",
          phone,
          name: lead?.name || "",
          note: note.trim(),
          follow,
        }),
      });
      setSaved(true);
      onEnded?.();
      setTimeout(() => onClose(), 400);
    } catch {
      setSaving(false);
    }
  };

  const mm = String(Math.floor(sec / 60)).padStart(2, "0");
  const ss = String(sec % 60).padStart(2, "0");

  if (minimized && callState !== "ended") {
    const pic = lead?.pic || "";
    const init = String(lead?.name || phone || "?")
      .trim()
      .charAt(0)
      .toUpperCase();
    const bubble = (
      <button
        type="button"
        onClick={() => setMinimized(false)}
        title={`Expand WhatsApp Call — ${lead?.name || phone} (${mm}:${ss})`}
        aria-label="Expand WhatsApp Call"
        className="p-0 border border-3 border-success rounded-circle shadow-lg bg-white d-flex align-items-center justify-content-center"
        style={{
          position: "fixed",
          bottom: 92,
          right: 28,
          width: 62,
          height: 62,
          zIndex: 9999,
          cursor: "pointer",
        }}
      >
        {pic ? (
          <img
            src={pic}
            alt={lead?.name || phone}
            className="w-100 h-100 rounded-circle object-fit-cover"
          />
        ) : (
          <span className="fw-bold fs-20 text-success">{init}</span>
        )}
        <span
          className="position-absolute bottom-0 end-0 rounded-circle bg-success text-white d-flex align-items-center justify-content-center border border-2 border-white"
          style={{ width: 24, height: 24 }}
        >
          <i className="ti ti-phone-calling fs-12" />
        </span>
      </button>
    );
    return typeof document !== "undefined"
      ? createPortal(bubble, document.body)
      : bubble;
  }

  return (
    <Modal
      title={`WhatsApp Call — ${lead?.name || phone}`}
      onClose={callState === "ended" ? onClose : () => setMinimized(true)}
    >
      <div className="text-center py-2">
        <div className="mb-2 d-flex justify-content-center align-items-center gap-2 flex-wrap">
          <span
            className={`badge badge-soft-${callState === "connected" ? "success" : callState === "ended" ? (wasConnected ? "secondary" : "danger") : "warning"} fs-13`}
          >
            {callState === "starting"
              ? "Connecting…"
              : callState === "calling"
                ? "Dialing…"
                : callState === "ringing"
                  ? "Ringing…"
                  : callState === "connected"
                    ? `Connected · ${mm}:${ss}`
                    : wasConnected
                      ? `Connected · ${mm}:${ss}`
                      : "Not Answered"}
          </span>
          {callState === "connected" && (
            <span className="badge badge-soft-danger fs-12">
              ● Silent Recording
            </span>
          )}
        </div>
        <div className="fw-semibold fs-16 mb-1">{lead?.name || phone}</div>
        <div className="text-muted small mb-3">{phone}</div>
        {err && <div className="alert alert-danger py-2 fs-13 mb-3">{err}</div>}
        {callState !== "ended" ? (
          <div className="d-flex justify-content-center gap-2">
            <button
              type="button"
              className={`btn btn-sm ${muted ? "btn-warning" : "btn-outline-secondary"}`}
              onClick={() => setMuted((m) => !m)}
            >
              <i className={`ti ti-microphone${muted ? "-off" : ""} me-1`} />
              {muted ? "Unmute" : "Mute"}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              onClick={() => setMinimized(true)}
            >
              <i className="ti ti-minus me-1" />
              Minimize
            </button>
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={hangup}
            >
              <i className="ti ti-phone-off me-1" />
              Hang Up
            </button>
          </div>
        ) : (
          <form
            onSubmit={saveSummary}
            className="text-start border-top pt-3 mt-2"
          >
            <div className="mb-2">
              <label className="form-label small fw-semibold mb-1">
                Kya baat huyi (Call Summary / Note)
              </label>
              <div className="d-flex flex-wrap gap-1 mb-2">
                {[
                  "Call nahi uthaya (Not Answered)",
                  "Busy — baad me call karna hai",
                  "Interested — details bhej di",
                ].map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    className={`btn btn-xs ${note === opt ? "btn-primary" : "btn-outline-secondary"}`}
                    style={{ fontSize: 11, padding: "2px 8px" }}
                    onClick={() => setNote(opt)}
                  >
                    {opt}
                  </button>
                ))}
              </div>
              <textarea
                className="form-control form-control-sm"
                rows={3}
                placeholder="Call summary, client requirement, ya outcome likhein…"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <div className="mb-3">
              <label className="form-label small fw-semibold mb-1">
                Next Follow-up
              </label>
              <input
                type="datetime-local"
                className="form-control form-control-sm"
                value={follow}
                onChange={(e) => setFollow(e.target.value)}
              />
            </div>
            <div className="d-flex justify-content-end gap-2">
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={onClose}
                disabled={saving}
              >
                Skip
              </button>
              <button
                type="submit"
                className="btn btn-sm btn-primary"
                disabled={saving}
              >
                {saved ? "Saved!" : saving ? "Saving…" : "Save & Close"}
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}

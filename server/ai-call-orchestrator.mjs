import WebSocket from "ws";

const CALLING_BASE = process.env.CALLING_SERVICE_URL || "http://127.0.0.1:8090";
const VOICE_WS_URL = process.env.VOICE_SERVICE_WS_URL || "ws://127.0.0.1:8095";

/**
 * Bridges a live WhatsApp call (/ws/calling) to the Python Voice Service (ws://127.0.0.1:8095).
 * Forwards 16kHz Int16 PCM bidirectionally and applies ducking / flush / end_call controls.
 */
export function attachAiVoiceToCall({ callId, wsPath, lead = {}, onEvent }) {
  const callingWsUrl = `${CALLING_BASE.replace(/^http/, "ws")}${wsPath}`;
  const callWs = new WebSocket(callingWsUrl, { perMessageDeflate: false });
  const voiceWs = new WebSocket(VOICE_WS_URL, { perMessageDeflate: false });

  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    try {
      callWs.close();
    } catch {}
    try {
      voiceWs.close();
    } catch {}
  };

  voiceWs.on("open", () => {
    voiceWs.send(
      JSON.stringify({ type: "session_start", call_id: callId, lead }),
    );
  });

  callWs.on("open", () => {
    callWs.send(JSON.stringify({ type: "set_max_queue_chunks", chunks: 10 })); // 200ms max buffer
  });

  callWs.on("message", (data, isBinary) => {
    if (isBinary) {
      if (voiceWs.readyState === WebSocket.OPEN) voiceWs.send(data);
      return;
    }
    try {
      const msg = JSON.parse(data.toString());
      if (msg?.type === "call_state" && voiceWs.readyState === WebSocket.OPEN) {
        voiceWs.send(JSON.stringify({ type: "call_state", state: msg.state }));
      }
      onEvent?.({ source: "calling", ...msg });
    } catch {}
  });

  voiceWs.on("message", (data, isBinary) => {
    if (isBinary) {
      if (callWs.readyState === WebSocket.OPEN) callWs.send(data);
      return;
    }
    try {
      const msg = JSON.parse(data.toString());
      if (msg?.type === "duck" && callWs.readyState === WebSocket.OPEN) {
        callWs.send(
          JSON.stringify({ type: "set_uplink_gain", gain: msg.gain }),
        );
      } else if (
        msg?.type === "flush" &&
        callWs.readyState === WebSocket.OPEN
      ) {
        callWs.send(JSON.stringify({ type: "flush_uplink" }));
      } else if (
        msg?.type === "end_call" &&
        callWs.readyState === WebSocket.OPEN
      ) {
        callWs.send(
          JSON.stringify({
            type: "end_call",
            reason: msg.reason || "ai_ended",
          }),
        );
      }
      onEvent?.({ source: "voice", ...msg });
    } catch {}
  });

  callWs.on("close", cleanup);
  voiceWs.on("close", cleanup);
  callWs.on("error", (err) =>
    onEvent?.({ source: "calling", type: "error", error: err.message }),
  );
  voiceWs.on("error", (err) =>
    onEvent?.({ source: "voice", type: "error", error: err.message }),
  );

  return { cleanup };
}

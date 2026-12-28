import asyncio
import json
import os
import re
import time
import urllib.request
from typing import Dict, List, Optional

import numpy as np
import torch
import websockets
from faster_whisper import WhisperModel
from piper.voice import PiperVoice
from silero_vad import load_silero_vad

HOST = os.environ.get("VOICE_SERVICE_HOST", "127.0.0.1")
PORT = int(os.environ.get("VOICE_SERVICE_PORT", "8095"))
WHISPER_SIZE = os.environ.get("WHISPER_MODEL_SIZE", "base")
VOICE_DIR = os.path.abspath(".cache-voice")
VOICE_NAME = os.environ.get("PIPER_VOICE", "hi_IN-pratham-medium")

SAMPLE_RATE = 16000
VAD_SAMPLES = 512       # 32ms @ 16kHz
CHUNK_20MS = 320        # 20ms @ 16kHz (640 bytes Int16)


def now_ms() -> int:
    return int(time.time() * 1000)


def resample_to_16k(pcm_i16: np.ndarray, src_rate: int) -> np.ndarray:
    if src_rate == SAMPLE_RATE or len(pcm_i16) == 0:
        return pcm_i16
    f32 = pcm_i16.astype(np.float32)
    n_out = max(1, int(round(len(f32) * SAMPLE_RATE / src_rate)))
    x_old = np.linspace(0.0, 1.0, len(f32), endpoint=False)
    x_new = np.linspace(0.0, 1.0, n_out, endpoint=False)
    out = np.interp(x_new, x_old, f32)
    return np.clip(out, -32768, 32767).astype(np.int16)


def split_phrases(text: str) -> List[str]:
    parts = [p.strip() for p in re.split(r"(?<=[।.?!,])\s+", text.strip()) if p.strip()]
    return parts or ([text.strip()] if text.strip() else [])


class VoiceEngineResources:
    def __init__(self):
        os.makedirs(VOICE_DIR, exist_ok=True)
        onnx_path = os.path.join(VOICE_DIR, f"{VOICE_NAME}.onnx")
        json_path = os.path.join(VOICE_DIR, f"{VOICE_NAME}.onnx.json")
        if not os.path.exists(onnx_path):
            base_url = "https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/hi/hi_IN/pratham/medium"
            urllib.request.urlretrieve(f"{base_url}/{VOICE_NAME}.onnx", onnx_path)
            urllib.request.urlretrieve(f"{base_url}/{VOICE_NAME}.onnx.json", json_path)

        print(f"[voice] Loading Silero VAD (onnx), Whisper ({WHISPER_SIZE}), Piper ({VOICE_NAME})...", flush=True)
        self.vad = load_silero_vad(onnx=True)
        self.whisper = WhisperModel(WHISPER_SIZE, device="cpu", compute_type="int8", cpu_threads=4)
        self.piper = PiperVoice.load(onnx_path, config_path=json_path)

        self.cache: Dict[str, bytes] = {
            "greeting": self.synth_pcm("नमस्ते, मैं स्टारचेन एआई असिस्टेंट बोल रहा हूँ। यह कॉल क्वालिटी के लिए रिकॉर्ड की जा रही है। क्या अभी बात करने का सही समय है?"),
            "wait": self.synth_pcm("एक सेकंड, मैं चेक कर रहा हूँ।"),
            "silence_6s": self.synth_pcm("हैलो, क्या आप लाइन पर हैं?"),
            "silence_15s": self.synth_pcm("लगता है अभी आप व्यस्त हैं, मैं आपका कॉलबैक शेड्यूल कर देता हूँ। धन्यवाद!"),
            "opt_out": self.synth_pcm("जी बिल्कुल, मैं आपका नंबर डू नॉट कॉल लिस्ट में डाल रहा हूँ। माफ़ कीजिए, धन्यवाद।"),
        }
        print("[voice] All models & cached clips ready.", flush=True)

    def synth_pcm(self, text: str) -> bytes:
        raw = bytearray()
        sr = 22050
        for chunk in self.piper.synthesize(text):
            sr = chunk.sample_rate
            raw.extend(chunk.audio_int16_bytes)
        if not raw:
            return b""
        arr = np.frombuffer(bytes(raw), dtype=np.int16)
        arr16 = resample_to_16k(arr, sr)
        return arr16.tobytes()


class LocalHinglishLLM:
    """Free local responder interface (no Ollama required). Swappable with llama-cpp-python on Linux VPS."""

    def reply(self, user_text: str, history: List[dict], lead: dict) -> dict:
        low = user_text.lower()
        if any(w in low for w in ["call mat", "mat karo", "do not call", "band karo", "don't call"]):
            return {"text": "जी बिल्कुल, मैं आपका नंबर डू नॉट कॉल में डाल रहा हूँ। धन्यवाद।", "action": "OPT_OUT"}
        if any(w in low for w in ["ruko", "ek minute", "suno", "hold", "wait"]):
            return {"text": "", "action": "WAIT_SILENT"}
        if any(w in low for w in ["price", "rate", "kitna", "cost", "pricing", "discount", "quotation", "fees"]):
            return {"text": "प्राइसिंग और डिस्काउंट की सही जानकारी के लिए मैं आपको हमारे सीनियर एडमिन से कनेक्ट कर सकता हूँ। क्या मैं अभी कॉल ट्रांसफर कर दूँ?", "action": "OFFER_TRANSFER"}
        if any(w in low for w in ["demo", "crm", "mlm", "software", "plan", "chahiye", "details", "jaankari"]):
            return {"text": "जी ज़रूर, हमारा सिस्टम लीड मैनेजमेंट, व्हाट्सएप ऑटोमेशन और बिलिंग सब संभालता है। आपकी टीम में कितने लोग काम करते हैं?", "action": "CONTINUE"}
        if any(w in low for w in ["haan", "yes", "ji", "bolo", "boliye", "theek"]):
            return {"text": "बहुत बढ़िया! बताइए आप किस बिज़नेस या सॉफ्टवेयर के बारे में जानकारी चाहते हैं?", "action": "CONTINUE"}
        return {"text": "जी समझ गया। क्या आप इसके प्राइसिंग या लाइव डेमो के बारे में जानना चाहेंगे?", "action": "CONTINUE"}


class CallSession:
    def __init__(self, ws, res: VoiceEngineResources, llm: LocalHinglishLLM):
        self.ws = ws
        self.res = res
        self.llm = llm
        self.call_id = "unknown"
        self.turn_id = 0
        self.state = "RINGING"
        self.lead: dict = {}
        self.history: List[dict] = []

        self.vad_buf = np.zeros(0, dtype=np.float32)
        self.utterance_buf: List[np.ndarray] = []
        self.speech_ms = 0
        self.silence_ms = 0
        self.total_silence_ms = 0
        self.is_ducked = False
        self.last_out_rms = 0.0
        self.last_out_at = 0.0
        self.silence_6s_sent = False

        self.speak_task: Optional[asyncio.Task] = None
        self.current_ai_text = ""
        self.frames_sent = 0
        self.total_frames = 1
        self.closed = False

    async def send_event(self, payload: dict):
        if self.closed:
            return
        msg = {**payload, "call_id": self.call_id, "turn_id": self.turn_id, "timestamp": now_ms()}
        try:
            await self.ws.send(json.dumps(msg))
        except Exception:
            pass

    async def set_state(self, new_state: str):
        self.state = new_state
        await self.send_event({"type": "state", "state": new_state})

    def trim_heard_history(self) -> str:
        if not self.history or self.history[-1].get("role") != "assistant":
            return ""
        ratio = min(1.0, max(0.0, self.frames_sent / max(1, self.total_frames)))
        words = self.history[-1]["content"].split()
        kept_count = max(1, int(round(len(words) * ratio))) if words else 0
        kept = " ".join(words[:kept_count])
        if kept_count < len(words):
            kept += " [interrupted]"
        self.history[-1]["content"] = kept
        return kept

    async def cancel_speech_and_flush(self, reason: str = "barge_in"):
        t_start = time.perf_counter()
        if self.speak_task and not self.speak_task.done():
            self.speak_task.cancel()
            try:
                await self.speak_task
            except asyncio.CancelledError:
                pass
        self.speak_task = None
        self.is_ducked = False
        kept = self.trim_heard_history()
        await self.send_event({"type": "flush", "reason": reason, "heard_text": kept})
        stop_ms = (time.perf_counter() - t_start) * 1000
        await self.send_event({"type": "metrics", "barge_in_stop_ms": round(stop_ms, 2)})

    async def stream_pcm_bytes(self, pcm_bytes: bytes, ai_text: str):
        self.current_ai_text = ai_text
        self.history.append({"role": "assistant", "content": ai_text})
        bytes_per_chunk = CHUNK_20MS * 2
        self.total_frames = max(1, (len(pcm_bytes) + bytes_per_chunk - 1) // bytes_per_chunk)
        self.frames_sent = 0
        await self.set_state("SPEAKING")

        try:
            for off in range(0, len(pcm_bytes), bytes_per_chunk):
                if self.closed:
                    break
                chunk = pcm_bytes[off: off + bytes_per_chunk]
                arr = np.frombuffer(chunk, dtype=np.int16).astype(np.float32) / 32768.0
                self.last_out_rms = float(np.sqrt(np.mean(arr * arr))) if len(arr) else 0.0
                self.last_out_at = time.monotonic()
                await self.ws.send(chunk)
                self.frames_sent += 1
                await asyncio.sleep(0.018)
            if not self.closed and self.state == "SPEAKING":
                self.is_ducked = False
                await self.send_event({"type": "duck", "gain": 1.0})
                await self.set_state("LISTENING")
                self.total_silence_ms = 0
                self.silence_6s_sent = False
        except asyncio.CancelledError:
            raise

    def start_speaking_pcm(self, pcm_bytes: bytes, ai_text: str):
        if self.speak_task and not self.speak_task.done():
            self.speak_task.cancel()
        self.speak_task = asyncio.create_task(self.stream_pcm_bytes(pcm_bytes, ai_text))

    async def process_user_turn(self, audio_f32: np.ndarray):
        self.turn_id += 1
        t0 = time.perf_counter()
        await self.set_state("THINKING")

        t_stt = time.perf_counter()
        segments, _ = await asyncio.to_thread(
            self.res.whisper.transcribe,
            audio_f32,
            language="hi",
            vad_filter=False,
            initial_prompt="Namaste, Starchain CRM, MLM software, pricing, demo, WhatsApp, ruko, haan.",
        )
        text = " ".join(s.text.strip() for s in segments).strip()
        stt_ms = (time.perf_counter() - t_stt) * 1000
        if not text:
            await self.set_state("LISTENING")
            return

        self.history.append({"role": "user", "content": text})
        await self.send_event({"type": "transcript", "role": "client", "text": text, "partial": False})

        t_llm = time.perf_counter()
        resp = self.llm.reply(text, self.history, self.lead)
        llm_ms = (time.perf_counter() - t_llm) * 1000

        if resp.get("action") == "WAIT_SILENT":
            await self.set_state("LISTENING")
            return

        reply_text = resp.get("text", "")
        if not reply_text:
            await self.set_state("LISTENING")
            return

        await self.send_event({"type": "transcript", "role": "ai", "text": reply_text, "partial": False})

        t_tts = time.perf_counter()
        pcm_parts = []
        tts_first_ms = None
        for phrase in split_phrases(reply_text):
            part = await asyncio.to_thread(self.res.synth_pcm, phrase)
            if tts_first_ms is None:
                tts_first_ms = (time.perf_counter() - t_tts) * 1000
            if part:
                pcm_parts.append(part)

        full_pcm = b"".join(pcm_parts)
        total_ms = (time.perf_counter() - t0) * 1000
        await self.send_event({
            "type": "metrics",
            "stt_ms": round(stt_ms, 1),
            "llm_ms": round(llm_ms, 1),
            "tts_first_audio_ms": round(tts_first_ms or 0.0, 1),
            "total_ms": round(total_ms, 1),
        })

        if full_pcm:
            self.start_speaking_pcm(full_pcm, reply_text)
        if resp.get("action") == "OPT_OUT":
            await asyncio.sleep(3.5)
            await self.send_event({"type": "end_call", "reason": "opt_out"})

    async def handle_audio(self, pcm_bytes: bytes):
        arr = np.frombuffer(pcm_bytes, dtype=np.int16).astype(np.float32) / 32768.0
        self.vad_buf = np.concatenate([self.vad_buf, arr])

        while len(self.vad_buf) >= VAD_SAMPLES:
            frame = self.vad_buf[:VAD_SAMPLES]
            self.vad_buf = self.vad_buf[VAD_SAMPLES:]

            in_rms = float(np.sqrt(np.mean(frame * frame)))
            # Echo guard: if AI spoke in last 150ms and incoming energy is below attenuated echo threshold, ignore
            is_echo = (
                self.state == "SPEAKING"
                and (time.monotonic() - self.last_out_at) < 0.15
                and self.last_out_rms > 0.02
                and in_rms < (self.last_out_rms * 0.40)
            )
            prob = 0.0 if is_echo else float(self.res.vad(torch.from_numpy(frame), SAMPLE_RATE).item())
            is_speech = prob >= 0.5

            if self.state in ("SPEAKING", "GREETING"):
                if is_speech:
                    self.speech_ms += 32
                    self.utterance_buf.append(frame)
                    if self.speech_ms >= 120 and not self.is_ducked:
                        self.is_ducked = True
                        await self.send_event({"type": "duck", "gain": 0.2})
                    if self.speech_ms >= 250:
                        await self.set_state("INTERRUPTED")
                        await self.cancel_speech_and_flush("barge_in")
                        await self.set_state("LISTENING")
                        self.silence_ms = 0
                else:
                    if self.speech_ms > 0:
                        self.speech_ms = 0
                        self.utterance_buf.clear()
                        if self.is_ducked:
                            self.is_ducked = False
                            await self.send_event({"type": "duck", "gain": 1.0})
                continue

            if self.state == "LISTENING":
                if is_speech:
                    self.speech_ms += 32
                    self.silence_ms = 0
                    self.total_silence_ms = 0
                    self.utterance_buf.append(frame)
                else:
                    if self.utterance_buf:
                        self.silence_ms += 32
                        self.utterance_buf.append(frame)
                        if self.silence_ms >= 480 and self.speech_ms >= 160:
                            audio_turn = np.concatenate(self.utterance_buf)
                            self.utterance_buf.clear()
                            self.speech_ms = 0
                            self.silence_ms = 0
                            await self.process_user_turn(audio_turn)
                        elif self.silence_ms >= 480:
                            self.utterance_buf.clear()
                            self.speech_ms = 0
                            self.silence_ms = 0
                    else:
                        self.total_silence_ms += 32
                        if self.total_silence_ms >= 6000 and not self.silence_6s_sent:
                            self.silence_6s_sent = True
                            self.start_speaking_pcm(self.res.cache["silence_6s"], "हैलो, क्या आप लाइन पर हैं?")
                        elif self.total_silence_ms >= 15000:
                            self.start_speaking_pcm(self.res.cache["silence_15s"], "लगता है अभी आप व्यस्त हैं, मैं आपका कॉलबैक शेड्यूल कर देता हूँ। धन्यवाद!")
                            await self.send_event({"type": "end_call", "reason": "silence_timeout"})

    async def handle_control(self, msg: dict):
        t = msg.get("type")
        if t == "session_start":
            self.call_id = str(msg.get("call_id") or self.call_id)
            self.lead = msg.get("lead") or {}
            await self.set_state("RINGING")
        elif t == "call_state":
            st = msg.get("state")
            if st == "connected":
                await self.set_state("GREETING")
                self.start_speaking_pcm(
                    self.res.cache["greeting"],
                    "नमस्ते, मैं स्टारचेन एआई असिस्टेंट बोल रहा हूँ। यह कॉल क्वालिटी के लिए रिकॉर्ड की जा रही है। क्या अभी बात करने का सही समय है?",
                )
            elif st == "ended":
                self.closed = True
                if self.speak_task and not self.speak_task.done():
                    self.speak_task.cancel()
                await self.set_state("ENDED")


async def main():
    res = VoiceEngineResources()
    llm = LocalHinglishLLM()

    async def handler(ws):
        session = CallSession(ws, res, llm)
        try:
            async for message in ws:
                if isinstance(message, (bytes, bytearray)):
                    await session.handle_audio(bytes(message))
                else:
                    try:
                        await session.handle_control(json.loads(message))
                    except Exception:
                        pass
        finally:
            session.closed = True
            if session.speak_task and not session.speak_task.done():
                session.speak_task.cancel()

    print(f"[voice] Listening on ws://{HOST}:{PORT}", flush=True)
    async with websockets.serve(handler, HOST, PORT, max_size=2**20, compression=None):
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())

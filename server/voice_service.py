import asyncio
import io
import json
import os
import re
import time
import urllib.request
import wave
from typing import Dict, List, Optional

import numpy as np
import torch
import websockets
from faster_whisper import WhisperModel
from piper.voice import PiperVoice
from silero_vad import load_silero_vad


def _load_dotenv(path: str = ".env"):
    if not os.path.exists(path):
        return
    try:
        with open(path, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                k = k.strip()
                v = v.strip().strip('"').strip("'")
                if k and k not in os.environ:
                    os.environ[k] = v
    except Exception:
        pass


_load_dotenv()

HOST = os.environ.get("VOICE_SERVICE_HOST", "127.0.0.1")
PORT = int(os.environ.get("VOICE_SERVICE_PORT", "8095"))
WHISPER_SIZE = os.environ.get("WHISPER_MODEL_SIZE", "tiny")
SARVAM_API_KEY = os.environ.get("SARVAM_API_KEY", "").strip()
SARVAM_MODEL = os.environ.get("SARVAM_MODEL", "sarvam-105b-conversations").strip()
GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "").strip()
VOICE_DIR = os.path.abspath(".cache-voice")
VOICE_NAME = os.environ.get("PIPER_VOICE", "hi_IN-pratham-medium")

SAMPLE_RATE = 16000
VAD_SAMPLES = 512       # 32ms @ 16kHz
CHUNK_20MS = 320        # 20ms @ 16kHz (640 bytes Int16)


LOG_DIR = os.path.abspath("data/calling-recordings")
os.makedirs(LOG_DIR, exist_ok=True)


def vlog(msg: str):
    ts = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime()) + f".{int((time.time() % 1) * 1000):03d}Z"
    line = f"[voice {ts}] {msg}"
    print(line, flush=True)
    try:
        with open(os.path.join(LOG_DIR, "voice-debug.log"), "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except Exception:
        pass


def now_ms() -> int:
    return int(time.time() * 1000)


def resample_to_16k(pcm_i16: np.ndarray, src_rate: int) -> np.ndarray:
    if src_rate == SAMPLE_RATE or len(pcm_i16) == 0:
        return pcm_i16
    f32 = pcm_i16.astype(np.float32)
    # Anti-aliasing windowed-sinc low-pass filter before downsampling to 16 kHz
    if src_rate > SAMPLE_RATE:
        cutoff = 0.45 * (SAMPLE_RATE / src_rate)
        num_taps = 31
        n = np.arange(num_taps) - (num_taps - 1) / 2.0
        h = np.sinc(2.0 * cutoff * n) * np.hamming(num_taps)
        h /= np.sum(h)
        f32 = np.convolve(f32, h, mode="same")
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
            "greeting": self.synth_pcm(
                "नमस्ते! स्टारचेन लैब्स में आपका स्वागत है। मैं एआई असिस्टेंट बोल रहा हूँ और यह कॉल रिकॉर्ड की जा रही है। "
                "हम वेबसाइट, मोबाइल ऐप, सीआरएम, ईआरपी, ब्लॉकचेन, एमएलएम सॉफ्टवेयर और डिजिटल मार्केटिंग सर्विसेज़ देते हैं। "
                "बताइए आज हम आपके किस प्रोजेक्ट में मदद कर सकते हैं?"
            ),
            "wait": self.synth_pcm("एक सेकंड, मैं चेक कर रहा हूँ।"),
            "silence_6s": self.synth_pcm("हैलो, क्या आप लाइन पर हैं?"),
            "silence_15s": self.synth_pcm("लगता है अभी आप व्यस्त हैं, मैं आपका कॉलबैक शेड्यूल कर देता हूँ। धन्यवाद!"),
            "opt_out": self.synth_pcm("जी बिल्कुल, मैं आपका नंबर डू नॉट कॉल लिस्ट में डाल रहा हूँ। माफ़ कीजिए, धन्यवाद।"),
            "fallback": self.synth_pcm("माफ़ कीजिए, आपकी आवाज़ साफ नहीं आई। कृपया दोबारा बताएं, आप किस बारे में जानकारी चाहते हैं?"),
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
    """Customer-Executive LLM responder using Sarvam AI (with Gemini backup & local fallback)."""

    def _post_json(self, url: str, payload: dict, headers: dict, timeout: float = 4.0) -> tuple[int, dict]:
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json", **headers},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))

    def build_system_prompt(self, lead: dict, playbook: Optional[dict] = None, catalog=None, recent_chats: Optional[List[dict]] = None) -> str:
        name = (lead or {}).get("name") or "जी"
        stage = (lead or {}).get("stage") or "New"
        pb_notes = ""
        if isinstance(playbook, dict):
            if playbook.get("adminInstructions"):
                pb_notes += f"\nAdmin Instructions: {playbook['adminInstructions']}"
            if playbook.get("neverSay"):
                pb_notes += f"\nNever Say: {playbook['neverSay']}"
        cat_notes = ""
        verified_links: List[str] = []
        if isinstance(playbook, dict):
            for k in ("demoUrl", "websiteUrl", "url", "link"):
                if playbook.get(k):
                    verified_links.append(str(playbook.get(k)))
            for m_url in re.findall(r"https?://\S+", str(playbook.get("adminInstructions", ""))):
                verified_links.append(m_url)
        items = catalog if isinstance(catalog, list) else ((catalog or {}).get("items") if isinstance(catalog, dict) else [])
        if items:
            for it in items[:8]:
                if isinstance(it, dict):
                    for k in ("demoUrl", "url", "link"):
                        if it.get(k):
                            verified_links.append(str(it.get(k)))
            cat_notes = "\nCompany Products/Services:\n" + "\n".join(
                f"- {it.get('name') or it.get('title', '')}: {str(it.get('description', ''))[:120]}"
                for it in items[:8] if isinstance(it, dict)
            )
        links_note = (
            f"\nVerified Demo Links (mention ONLY if client asks): {', '.join(dict.fromkeys(verified_links))}"
            if verified_links
            else "\nVerified Demo Links: NONE (koi demo link configured nahi hai — kabhi bhi 'main abhi link bhej raha hun' ya 'link bhej diya hai' mat bolein)."
        )
        chat_notes = ""
        if recent_chats:
            chat_notes = "\nPrevious WhatsApp Chats with this Client (talk according to this context):\n" + "\n".join(
                f"- {'Client' if c.get('dir') == 'in' else 'Us'}: {c.get('text', '')}"
                for c in recent_chats[-6:]
            )
        return (
            "Aap StarChain Labs (a technology development & digital marketing company) ke ek polite, smart aur confident Customer Executive hain.\n"
            "Our Expertise:\n"
            "- Website & Mobile App Development (including E-Commerce websites & apps)\n"
            "- CRM, ERP & Custom Software Development\n"
            "- Blockchain, Web3 & Smart Contract Development\n"
            "- MLM Software & Business Automation\n"
            "- Digital Marketing, Performance Marketing, Branding & Lead Generation\n\n"
            "Rules:\n"
            "1. Hamesha natural spoken Hindi/Hinglish me baat karein aur Devanagari script me likhein (taaki Hindi TTS saaf bole). English words ko Devanagari me likhein jaise ई-कॉमर्स, वेबसाइट, डेमो, सीआरएम, व्हाट्सएप, ब्लॉकचेन.\n"
            "2. Sirf 1 ya 2 chhote clear sentences bolein. Har bar zabardasti sawal mat poochhein — jab client baat khatam karne ko bole ya baad me baat karne ko bole, to turant dhanyavaad bolkar call end karein.\n"
            "3. YEH SIRF EK VOICE CALL HAI: Aap screen share nahi kar sakte aur khud se koi WhatsApp link nahi bhej sakte. Kabhi bhi 'स्क्रीन शेयर कर रहा हूँ' ya 'अभी डेमो लिंक भेज रहा हूँ' jaisa jhootha wada na karein. Agar client demo/link maange aur koi Verified Demo Link na ho, to saaf bolein ki live demo aur link hamari team call ke baad WhatsApp chat par share karegi ya aap senior team se connect kar sakte hain.\n"
            "4. Client jo poochhe (jaise ई-कॉमर्स वेबसाइट, ऐप, सीआरएम), uska seedha aur practical jawab dein aur ek hi baat ya sawal baar-baar repeat na karein.\n"
            "5. Exact price/charges khud mat banayein. Agar client pricing, charges, cost, discount ya senior se baat karne ko bole, to bolein ki exact charges requirement ke hisaab se hote hain aur aap unhe senior team se connect kar rahe hain, aur aakhir me [ACTION:OFFER_TRANSFER] lagayein.\n"
            "6. Agar client bole 'call cut kar do', 'phone rakho', 'baat khatam', 'baad me baat karunga', 'ok bye', ya aapke call end karne ke sawal par 'haan/theek hai/nahi' bole, to polite dhanyavaad ('धन्यवाद, स्टारचेन लैब्स से जुड़ने के लिए शुक्रिया। नमस्ते!') bolkar aakhir me [ACTION:END_CALL] lagayein.\n"
            "7. Agar client bole 'call mat karo' ya mana kare, to maafi maang kar dhanyavaad ke saath [ACTION:OPT_OUT] lagayein.\n"
            f"Client Name: {name}, Stage: {stage}.{pb_notes}{cat_notes}{links_note}{chat_notes}"
        )

    def _parse_action(self, raw: str) -> dict:
        m = re.search(r"\[ACTION:(OFFER_TRANSFER|OPT_OUT|WAIT_SILENT|CALLBACK|END_CALL)\]", raw, re.I)
        clean = re.sub(r"\[ACTION:[^\]]+\]", "", raw).strip()
        clean = re.sub(r"[*_`#]", "", clean).strip()
        return {"text": clean, "action": m.group(1).upper() if m else "CONTINUE"}

    def _fallback_reply(self, user_text: str, history: List[dict]) -> dict:
        low = user_text.lower()
        prev_ai = [h["content"] for h in history if h.get("role") == "assistant"]
        last_ai = prev_ai[-1] if prev_ai else ""

        def pick(candidates: List[str], action: str = "CONTINUE") -> dict:
            for c in candidates:
                if c != last_ai:
                    return {"text": c, "action": action}
            return {"text": candidates[0], "action": action}

        if any(w in low for w in ["call mat", "mat karo", "do not call", "band karo", "don't call", "मत करो", "बंद करो", "नहीं चाहिए", "nahi chahiye"]):
            return {"text": "जी बिल्कुल, मैं आपका नंबर डू नॉट कॉल में डाल रहा हूँ। धन्यवाद।", "action": "OPT_OUT"}
        if any(w in low for w in ["ruko", "ek minute", "suno", "hold", "wait", "रुको", "एक मिनट", "सुनो"]):
            return {"text": "", "action": "WAIT_SILENT"}
        if any(w in low for w in ["price", "rate", "kitna", "cost", "pricing", "discount", "quotation", "fees", "senior", "harshit", "connect", "transfer", "प्राइस", "रेट", "कितना", "फीस", "डिस्काउंट", "सीनियर"]):
            return pick([
                "प्राइसिंग और डिस्काउंट की सही जानकारी के लिए मैं आपको हमारे सीनियर एडमिन से कनेक्ट कर रहा हूँ। क्या मैं अभी कॉल ट्रांसफर कर दूँ?",
            ], "OFFER_TRANSFER")
        if any(w in low for w in ["ecommerce", "e-commerce", "e commerce", "website", "site", "store", "ई-कॉमर्स", "इ कॉमर्स", "वेबसाइट", "साइट"]):
            return pick([
                "जी बिल्कुल! हम आपके बिज़नेस के लिए कस्टम ई-कॉमर्स वेबसाइट और मोबाइल ऐप बनाते हैं, जिसमें पेमेंट गेटवे, ऑर्डर ट्रैकिंग और व्हाट्सएप ऑटोमेशन सब शामिल होता है। आप किस तरह के प्रोडक्ट्स बेचते हैं?",
                "हाँ जी, ई-कॉमर्स वेबसाइट में आपको एडमिन पैनल, इन्वेंटरी और ऑटोमैटिक व्हाट्सएप बिलिंग भी मिलती है। क्या आप इसका लाइव डेमो देखना चाहेंगे?",
            ])
        return pick([
            "जी बिल्कुल, हमारी टीम आपको पूरा लाइव डेमो दिखा सकती है। आप अपने बिज़नेस के लिए किस तरह का सॉफ्टवेयर या वेबसाइट बनवाना चाहते हैं?",
            "ज़रूर, मैं आपकी पूरी मदद कर सकता हूँ। क्या आप इसके फीचर्स जानना चाहेंगे या लाइव डेमो शेड्यूल करें?",
        ])

    def reply(self, user_text: str, history: List[dict], lead: dict, system_prompt: str = "") -> dict:
        low = user_text.lower().strip()
        if any(w in low for w in ["call mat", "mat karo", "do not call", "don't call", "मत करो", "दोबारा कॉल मत"]):
            return {"text": "जी बिल्कुल, मैं आपका नंबर डू नॉट कॉल में डाल रहा हूँ। धन्यवाद, नमस्ते!", "action": "OPT_OUT"}
        if any(w in low for w in ["ruko", "ek minute", "suno", "hold", "wait", "रुको", "एक मिनट", "सुनो"]):
            return {"text": "", "action": "WAIT_SILENT"}

        hangup_phrases = [
            "call cut", "call kaat", "cut kar", "kaat do", "phone rakh", "call band",
            "baat khatam", "disconnect", "ok bye", "bye bye", "rakhta hu", "rakho",
            "कॉल कट", "कॉल काट", "कट कर", "काट दो", "फोन रख", "कॉल बंद", "बात खत्म", "बाय",
            "बाद में बात कर", "baad me baat", "baad mein baat",
        ]
        if any(w in low for w in hangup_phrases):
            return {"text": "जी बिल्कुल, धन्यवाद! स्टारचेन लैब्स से जुड़ने के लिए शुक्रिया। आपका दिन शुभ हो, नमस्ते!", "action": "END_CALL"}

        prev_ai = [h["content"] for h in history if h.get("role") == "assistant"]
        last_ai = prev_ai[-1] if prev_ai else ""
        if any(w in last_ai for w in ["समाप्त", "संपर्क कर लूँगा", "किसी और सहायता", "किसी और जानकारी", "दोबारा कॉल करूँ"]):
            if any(w in low for w in ["नहीं", "nahi", "no", "ठीक है", "theek", "ok", "हाँ", "haan", "yes", "बस"]):
                return {"text": "जी धन्यवाद! स्टारचेन लैब्स से जुड़ने के लिए शुक्रिया। नमस्ते!", "action": "END_CALL"}

        sys_p = system_prompt or self.build_system_prompt(lead)
        msgs = [{"role": "system", "content": sys_p}] + history[-10:]

        if SARVAM_API_KEY:
            try:
                status, data = self._post_json(
                    "https://api.sarvam.ai/v2/chat/completions",
                    {"model": SARVAM_MODEL, "messages": msgs, "temperature": 0.45, "max_tokens": 110},
                    {"api-subscription-key": SARVAM_API_KEY},
                )
                if status == 200:
                    content = (data.get("choices") or [{}])[0].get("message", {}).get("content", "").strip()
                    if content:
                        return self._parse_action(content)
            except Exception as e:
                vlog(f"SARVAM_LLM_ERR: {e!r}")

        if GEMINI_API_KEY:
            try:
                conv = "\n".join(f"{m['role']}: {m['content']}" for m in history[-8:])
                status, data = self._post_json(
                    f"https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key={GEMINI_API_KEY}",
                    {
                        "systemInstruction": {"parts": [{"text": sys_p}]},
                        "contents": [{"role": "user", "parts": [{"text": conv or user_text}]}],
                        "generationConfig": {"maxOutputTokens": 110, "temperature": 0.45},
                    },
                    {},
                )
                if status == 200:
                    cands = data.get("candidates") or []
                    txt = (cands[0].get("content", {}).get("parts") or [{}])[0].get("text", "").strip() if cands else ""
                    if txt:
                        return self._parse_action(txt)
            except Exception as e:
                vlog(f"GEMINI_LLM_ERR: {e!r}")

        return self._fallback_reply(user_text, history)


class CallSession:
    def __init__(self, ws, res: VoiceEngineResources, llm: LocalHinglishLLM):
        self.ws = ws
        self.res = res
        self.llm = llm
        self.call_id = "unknown"
        self.turn_id = 0
        self.state = "RINGING"
        self.lead: dict = {}
        self.recent_chats: List[dict] = []
        self.custom_greeting: str = ""
        self.system_prompt: str = ""
        self.ending: bool = False
        self.history: List[dict] = []

        self.vad_buf = np.zeros(0, dtype=np.float32)
        self.utterance_buf: List[np.ndarray] = []
        self.speech_ms = 0
        self.silence_ms = 0
        self.total_silence_ms = 0
        self.is_ducked = False
        self.last_out_rms = 0.0
        self.last_out_at = 0.0
        self.playback_until = 0.0
        self.silence_6s_sent = False
        self.in_stat_frames = 0
        self.in_stat_rms_sum = 0.0
        self.in_stat_at = time.monotonic()

        self.speak_task: Optional[asyncio.Task] = None
        self.turn_task: Optional[asyncio.Task] = None
        self.speaking_started_at = 0.0
        self.last_audio_rx_at = time.monotonic()
        self.watchdog_task: Optional[asyncio.Task] = None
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
        vlog(f"STATE ({self.call_id}) -> {new_state}")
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

        dur_sec = len(pcm_bytes) / float(SAMPLE_RATE * 2)
        self.playback_until = time.monotonic() + dur_sec + 0.35
        self.speaking_started_at = time.monotonic()
        self.speech_ms = 0
        self.utterance_buf.clear()

        try:
            # Send in smooth 100ms (3200B) slices without sleeping 18ms so Node's 20ms pacer never underruns
            slice_bytes = bytes_per_chunk * 5
            for off in range(0, len(pcm_bytes), slice_bytes):
                if self.closed:
                    break
                chunk = pcm_bytes[off: off + slice_bytes]
                arr = np.frombuffer(chunk, dtype=np.int16).astype(np.float32) / 32768.0
                self.last_out_rms = float(np.sqrt(np.mean(arr * arr))) if len(arr) else 0.0
                self.last_out_at = time.monotonic()
                await self.ws.send(chunk)
                self.frames_sent += max(1, len(chunk) // bytes_per_chunk)
            # Wait for actual phone playback to complete (interruptible if user barges in!)
            while not self.closed and time.monotonic() < self.playback_until:
                await asyncio.sleep(0.05)
            if not self.closed and self.state == "SPEAKING":
                self.is_ducked = False
                await self.send_event({"type": "duck", "gain": 1.0})
                await self.set_state("LISTENING")
                self.total_silence_ms = 0
                self.silence_6s_sent = False
                vlog(f"PLAYBACK_DONE ({self.call_id}) -> confirmed LISTENING")
        except asyncio.CancelledError:
            raise

    def start_speaking_pcm(self, pcm_bytes: bytes, ai_text: str):
        if self.speak_task and not self.speak_task.done():
            self.speak_task.cancel()
        self.speak_task = asyncio.create_task(self.stream_pcm_bytes(pcm_bytes, ai_text))

    def transcribe_pcm(self, audio_f32: np.ndarray) -> str:
        clean_audio = audio_f32.astype(np.float32)
        if len(clean_audio):
            clean_audio = clean_audio - float(np.mean(clean_audio))
            peak = float(np.max(np.abs(clean_audio)))
            if peak > 1e-4:
                clean_audio = clean_audio * (0.85 / peak)

        if SARVAM_API_KEY and len(clean_audio) > 0:
            try:
                pcm_i16 = np.clip(clean_audio * 32767.0, -32768, 32767).astype(np.int16)
                buf = io.BytesIO()
                with wave.open(buf, "wb") as wf:
                    wf.setnchannels(1)
                    wf.setsampwidth(2)
                    wf.setframerate(SAMPLE_RATE)
                    wf.writeframes(pcm_i16.tobytes())
                wav_bytes = buf.getvalue()
                boundary = f"----VoiceBoundary{int(time.time() * 1000)}"
                body = (
                    f"--{boundary}\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\nsaarika:v2.5\r\n"
                    f"--{boundary}\r\nContent-Disposition: form-data; name=\"language_code\"\r\n\r\nhi-IN\r\n"
                    f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"turn.wav\"\r\nContent-Type: audio/wav\r\n\r\n"
                ).encode("utf-8") + wav_bytes + f"\r\n--{boundary}--\r\n".encode("utf-8")
                req = urllib.request.Request(
                    "https://api.sarvam.ai/speech-to-text",
                    data=body,
                    headers={"Content-Type": f"multipart/form-data; boundary={boundary}", "api-subscription-key": SARVAM_API_KEY},
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=4.0) as resp:
                    if resp.status == 200:
                        data = json.loads(resp.read().decode("utf-8"))
                        txt = str(data.get("transcript") or "").strip()
                        if txt:
                            return txt
            except Exception as e:
                vlog(f"SARVAM_STT_ERR: {e!r}")

        segments, _ = self.res.whisper.transcribe(
            clean_audio,
            language="hi",
            beam_size=1,
            best_of=1,
            vad_filter=False,
            no_speech_threshold=0.75,
            condition_on_previous_text=False,
        )
        return " ".join(s.text.strip() for s in segments if s.no_speech_prob < 0.75).strip()

    async def process_user_turn(self, audio_f32: np.ndarray):
        self.turn_id += 1
        t0 = time.perf_counter()
        await self.set_state("THINKING")

        try:
            t_stt = time.perf_counter()
            text = await asyncio.to_thread(self.transcribe_pcm, audio_f32)
            stt_ms = (time.perf_counter() - t_stt) * 1000
            vlog(f"STT ({self.call_id}) stt_ms={stt_ms:.1f} text={text!r}")
            if not text:
                vlog(f"STT_EMPTY ({self.call_id}) -> playing fallback line")
                self.start_speaking_pcm(
                    self.res.cache["fallback"],
                    "माफ़ कीजिए, आपकी आवाज़ साफ नहीं आई। कृपया दोबारा बताएं, आप किस बारे में जानकारी चाहते हैं?",
                )
                return

            self.history.append({"role": "user", "content": text})
            await self.send_event({"type": "transcript", "role": "client", "text": text, "partial": False})

            t_llm = time.perf_counter()
            resp = await asyncio.to_thread(self.llm.reply, text, self.history, self.lead, self.system_prompt)
            llm_ms = (time.perf_counter() - t_llm) * 1000
            vlog(f"LLM ({self.call_id}) first_token_ms={llm_ms:.1f} action={resp.get('action')} reply={resp.get('text')!r}")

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
                    vlog(f"TTS_FIRST_AUDIO ({self.call_id}) tts_first_ms={tts_first_ms:.1f}")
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
            else:
                self.start_speaking_pcm(self.res.cache["fallback"], "माफ़ कीजिए, कृपया दोबारा बोलें।")
            action = resp.get("action")
            if action in ("OPT_OUT", "END_CALL"):
                self.ending = True
                wait_sec = max(2.0, min(8.0, (len(full_pcm) / 32000.0) + 0.7)) if full_pcm else 2.5
                await asyncio.sleep(wait_sec)
                await self.send_event({"type": "end_call", "reason": "opt_out" if action == "OPT_OUT" else "client_ended"})
        except Exception as e:
            vlog(f"ERROR_PROCESS_TURN ({self.call_id}): {e!r}")
            self.start_speaking_pcm(
                self.res.cache["fallback"],
                "माफ़ कीजिए, आपकी आवाज़ साफ नहीं आई। कृपया दोबारा बताएं, आप किस बारे में जानकारी चाहते हैं?",
            )

    async def handle_audio(self, pcm_bytes: bytes):
        if self.ending:
            return
        arr = np.frombuffer(pcm_bytes, dtype=np.int16).astype(np.float32) / 32768.0
        self.vad_buf = np.concatenate([self.vad_buf, arr])

        while len(self.vad_buf) >= VAD_SAMPLES:
            frame = self.vad_buf[:VAD_SAMPLES]
            self.vad_buf = self.vad_buf[VAD_SAMPLES:]

            in_rms = float(np.sqrt(np.mean(frame * frame)))
            self.in_stat_frames += 1
            self.in_stat_rms_sum += in_rms
            now_m = time.monotonic()
            if now_m - self.in_stat_at >= 2.0:
                fps = self.in_stat_frames / (now_m - self.in_stat_at)
                avg_rms = self.in_stat_rms_sum / max(1, self.in_stat_frames)
                vlog(f"IN_AUDIO ({self.call_id}) state={self.state} fps={fps:.1f} avg_rms={avg_rms:.4f}")
                self.in_stat_frames = 0
                self.in_stat_rms_sum = 0.0
                self.in_stat_at = now_m

            # Echo guard: active for the ENTIRE playback_until window while phone is playing AI audio
            is_echo = (
                self.state in ("SPEAKING", "GREETING")
                and time.monotonic() < self.playback_until
                and in_rms < 0.06
            )
            prob = 0.0 if is_echo else float(self.res.vad(torch.from_numpy(frame), SAMPLE_RATE).item())
            is_speech = prob >= 0.55 and in_rms >= 0.015

            if self.state in ("SPEAKING", "GREETING"):
                # 250ms grace at start of SPEAKING so stale buffered frames never self-interrupt
                if (time.monotonic() - self.speaking_started_at) < 0.25:
                    continue
                if prob >= 0.65 and in_rms >= 0.035:
                    self.speech_ms += 32
                    self.utterance_buf.append(frame)
                    if self.speech_ms >= 160 and not self.is_ducked:
                        self.is_ducked = True
                        await self.send_event({"type": "duck", "gain": 0.2})
                    if self.speech_ms >= 320:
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
                self.last_audio_rx_at = time.monotonic()
                if is_speech:
                    if self.speech_ms == 0:
                        vlog(f"VAD_SPEECH_START ({self.call_id}) rms={in_rms:.4f} prob={prob:.2f}")
                    self.speech_ms += 32
                    self.silence_ms = 0
                    self.total_silence_ms = 0
                    self.utterance_buf.append(frame)
                    # Cap max single utterance at 5000ms so background noise never traps VAD
                    if self.speech_ms >= 5000:
                        vlog(f"VAD_MAX_UTTERANCE ({self.call_id}) speech_ms={self.speech_ms}")
                        audio_turn = np.concatenate(self.utterance_buf)
                        self.utterance_buf.clear()
                        self.speech_ms = 0
                        self.silence_ms = 0
                        if self.turn_task and not self.turn_task.done():
                            self.turn_task.cancel()
                        self.turn_task = asyncio.create_task(self.process_user_turn(audio_turn))
                else:
                    if self.utterance_buf:
                        self.silence_ms += 32
                        self.utterance_buf.append(frame)
                        if self.silence_ms >= 480 and self.speech_ms >= 160:
                            vlog(f"VAD_SPEECH_END ({self.call_id}) speech_ms={self.speech_ms} silence_ms={self.silence_ms}")
                            audio_turn = np.concatenate(self.utterance_buf)
                            self.utterance_buf.clear()
                            self.speech_ms = 0
                            self.silence_ms = 0
                            if self.turn_task and not self.turn_task.done():
                                self.turn_task.cancel()
                            self.turn_task = asyncio.create_task(self.process_user_turn(audio_turn))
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

    async def silence_watchdog(self):
        while not self.closed:
            await asyncio.sleep(0.2)
            if (
                self.state == "LISTENING"
                and self.utterance_buf
                and self.speech_ms >= 160
                and (time.monotonic() - self.last_audio_rx_at) >= 0.55
            ):
                vlog(f"VAD_WATCHDOG_END ({self.call_id}) speech_ms={self.speech_ms}")
                audio_turn = np.concatenate(self.utterance_buf)
                self.utterance_buf.clear()
                self.speech_ms = 0
                self.silence_ms = 0
                if self.turn_task and not self.turn_task.done():
                    self.turn_task.cancel()
                self.turn_task = asyncio.create_task(self.process_user_turn(audio_turn))

    async def handle_control(self, msg: dict):
        t = msg.get("type")
        if t == "session_start":
            self.call_id = str(msg.get("call_id") or self.call_id)
            self.lead = msg.get("lead") or {}
            self.recent_chats = msg.get("recent_chats") or []
            self.system_prompt = self.llm.build_system_prompt(self.lead, msg.get("playbook"), msg.get("catalog"), self.recent_chats)
            if self.recent_chats:
                last_in = next((c.get("text", "") for c in reversed(self.recent_chats) if c.get("dir") == "in"), "")
                name = (self.lead.get("name") or "").strip()
                who = f" {name}" if name and name.lower() != "new prospect" else ""
                if last_in:
                    self.custom_greeting = (
                        f"नमस्ते{who}! स्टारचेन लैब्स में आपका स्वागत है। मैं एआई असिस्टेंट बोल रहा हूँ और यह कॉल रिकॉर्ड की जा रही है। "
                        f"आपकी पिछली व्हाट्सएप चैट के संदर्भ में कॉल किया है। बताइए इसमें हम आपकी क्या मदद कर सकते हैं?"
                    )
            if not self.watchdog_task or self.watchdog_task.done():
                self.watchdog_task = asyncio.create_task(self.silence_watchdog())
            await self.set_state("RINGING")
        elif t == "call_state":
            st = msg.get("state")
            if st == "connected":
                await asyncio.sleep(0.4)
                await self.set_state("GREETING")
                if self.custom_greeting:
                    pcm = await asyncio.to_thread(self.res.synth_pcm, self.custom_greeting)
                    self.start_speaking_pcm(pcm or self.res.cache["greeting"], self.custom_greeting)
                else:
                    self.start_speaking_pcm(
                        self.res.cache["greeting"],
                        "नमस्ते! स्टारचेन लैब्स में आपका स्वागत है। मैं एआई असिस्टेंट बोल रहा हूँ और यह कॉल रिकॉर्ड की जा रही है। हम वेबसाइट, मोबाइल ऐप, सीआरएम, ईआरपी, ब्लॉकचेन, एमएलएम सॉफ्टवेयर और डिजिटल मार्केटिंग सर्विसेज़ देते हैं। बताइए आज हम आपके किस प्रोजेक्ट में मदद कर सकते हैं?",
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
    async with websockets.serve(handler, HOST, PORT, max_size=2**20):
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())

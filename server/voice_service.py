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
SARVAM_TTS_SPEAKER = os.environ.get("SARVAM_TTS_SPEAKER", "priya").strip()
SARVAM_TTS_MODEL = os.environ.get("SARVAM_TTS_MODEL", "bulbul:v3").strip()
GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "").strip()
VOICE_DIR = os.path.abspath(".cache-voice")
VOICE_NAME = os.environ.get("PIPER_VOICE", "hi_IN-pratham-medium")

SAMPLE_RATE = 16000
VAD_SAMPLES = 512       # 32ms @ 16kHz
BARGE_MS = int(os.environ.get("VOICE_BARGE_MS", "384"))
BARGE_RMS = float(os.environ.get("VOICE_BARGE_RMS", "0.03"))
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


def cap_reply_sentences(text: str, max_sentences: int = 2, max_chars: int = 220) -> str:
    """Enforce at most 2 short sentences (~6s speech) before TTS."""
    clean = re.sub(r"\s+", " ", (text or "").strip())
    if not clean:
        return ""
    sents = [s.strip() for s in re.split(r"(?<=[।.?!])\s+", clean) if s.strip()]
    picked = " ".join(sents[:max_sentences]) if sents else clean
    if len(picked) > max_chars:
        cut = picked[:max_chars].rsplit(" ", 1)[0].strip()
        picked = cut if cut else picked[:max_chars].strip()
        if picked and picked[-1] not in "।.?!":
            picked += "।"
    return picked


def make_hold_chime_pcm() -> bytes:
    """Generate a gentle 2.4s soft hold chime + silence loop at 16kHz Int16."""
    n_total = int(SAMPLE_RATE * 2.4)
    t = np.arange(n_total, dtype=np.float32) / SAMPLE_RATE
    sig = np.zeros(n_total, dtype=np.float32)
    # Two soft warm notes at 440Hz and 554.37Hz with smooth envelope
    for start_s, freq in ((0.15, 440.0), (0.45, 554.37)):
        dur = 0.28
        mask = (t >= start_s) & (t < start_s + dur)
        tt = t[mask] - start_s
        env = np.sin(np.pi * tt / dur) ** 2
        sig[mask] += 0.08 * env * np.sin(2.0 * np.pi * freq * tt)
    return np.clip(sig * 32767.0, -32768, 32767).astype(np.int16).tobytes()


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
                "नमस्ते! स्टारचेन लैब्स में आपका स्वागत है। मैं एआई असिस्टेंट बोल रही हूँ, सिक्योरिटी और क्वालिटी पर्पज़ के लिए यह कॉल रिकॉर्ड की जा सकती है। "
                "बताइए, आपको वेबसाइट, ऐप या सॉफ्टवेयर में किस चीज़ की ज़रूरत है?"
            ),
            "wait": self.synth_pcm("एक सेकंड, मैं चेक कर रही हूँ।"),
            "silence_6s": self.synth_pcm("हैलो, क्या आप लाइन पर हैं?"),
            "silence_15s": self.synth_pcm("लगता है अभी आप व्यस्त हैं, मैं आपका कॉलबैक शेड्यूल कर देती हूँ। धन्यवाद!"),
            "opt_out": self.synth_pcm("जी बिल्कुल, मैं आपका नंबर डू नॉट कॉल में डाल रही हूँ। आपके टाइम के लिए धन्यवाद। नमस्ते!"),
            "end_closing": self.synth_pcm("जी बिल्कुल, आपके टाइम के लिए धन्यवाद। नमस्ते!"),
            "hold_script": self.synth_pcm("मैं सीनियर को कॉल करने की कोशिश करती हूँ। कृपया लाइन पर बने रहें।"),
            "hold_chime": make_hold_chime_pcm(),
            "fallback": self.synth_pcm("माफ़ कीजिए, आपकी आवाज़ साफ नहीं आई। कृपया दोबारा बताएं, आप किस बारे में जानकारी चाहती या चाहते हैं?"),
        }
        print(f"[voice] All models & cached female clips ({SARVAM_TTS_MODEL}:{SARVAM_TTS_SPEAKER}) ready.", flush=True)

    def synth_pcm(self, text: str) -> bytes:
        if not text or not text.strip():
            return b""
        if SARVAM_API_KEY:
            try:
                req = urllib.request.Request(
                    "https://api.sarvam.ai/text-to-speech",
                    data=json.dumps({
                        "inputs": [text.strip()],
                        "target_language_code": "hi-IN",
                        "speaker": SARVAM_TTS_SPEAKER,
                        "model": SARVAM_TTS_MODEL,
                        "speech_sample_rate": SAMPLE_RATE,
                    }).encode("utf-8"),
                    headers={"Content-Type": "application/json", "api-subscription-key": SARVAM_API_KEY},
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=6.0) as resp:
                    if resp.status == 200:
                        data = json.loads(resp.read().decode("utf-8"))
                        b64 = (data.get("audios") or [None])[0]
                        if b64:
                            import base64
                            wav_bytes = base64.b64decode(b64)
                            with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
                                sr = wf.getframerate()
                                frames = wf.readframes(wf.getnframes())
                            arr = np.frombuffer(frames, dtype=np.int16)
                            if sr != SAMPLE_RATE:
                                arr = resample_to_16k(arr, sr)
                            return arr.tobytes()
            except Exception as e:
                vlog(f"SARVAM_TTS_ERR: {e!r}")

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

    @staticmethod
    def extract_verified_links(playbook: Optional[dict] = None, catalog=None) -> List[str]:
        verified: List[str] = []
        if isinstance(playbook, dict):
            for k in ("demoUrl", "websiteUrl", "url", "link"):
                if playbook.get(k):
                    verified.append(str(playbook.get(k)))
            for d in (playbook.get("demoLinks") or [])[:30]:
                if isinstance(d, dict) and d.get("url"):
                    verified.append(str(d.get("url")))
            for m_url in re.findall(r"https?://\S+", str(playbook.get("adminInstructions", ""))):
                verified.append(m_url)
        items = catalog if isinstance(catalog, list) else ((catalog or {}).get("items") if isinstance(catalog, dict) else [])
        if items:
            for it in items[:8]:
                if isinstance(it, dict):
                    for k in ("demoUrl", "url", "link"):
                        if it.get(k):
                            verified.append(str(it.get(k)))
        return list(dict.fromkeys(verified))

    @staticmethod
    def enforce_truthful_reply(text: str, action: str, has_verified_link: bool) -> dict:
        """Code-level pre-TTS guard: block unbacked future-action or impossible capability claims."""
        clean = (text or "").strip()
        low = clean.lower()
        commitment_note = ""
        blocked_reason = ""

        # Block screen-share / video demo claims unconditionally on voice calls
        if any(p in low or p in clean for p in ["स्क्रीन शेयर", "screen share", "वीडियो डेमो दिखा"]):
            clean = "कॉल पर स्क्रीन शेयर नहीं हो सकता। टीम डेमो का टाइम तय कर सकती है।"
            blocked_reason = "screen_share_blocked"

        # Block claiming a link/brochure/demo was or is being sent when no link/send-tool succeeded
        elif not has_verified_link and any(
            p in low or p in clean
            for p in ["लिंक भेज", "लिंक शेयर", "डेमो लिंक भेज", "अभी भेज रहा", "भेज दिया है", "शेयर कर रहा हूँ", "share kar raha"]
        ):
            clean = "अभी मेरे पास लिंक नहीं है। टीम से आपको दिलवा देती हूँ।"
            commitment_note = "Send demo link / details to client via WhatsApp"
            blocked_reason = "unverified_link_blocked"

        # Block claiming a meeting/callback was booked when no booking tool succeeded
        elif action not in ("CALLBACK", "OFFER_TRANSFER", "START_TRANSFER") and any(
            p in low or p in clean for p in ["बुक कर दिया", "शेड्यूल कर दिया", "मीटिंग फिक्स कर दी"]
        ):
            clean = "डेमो के बारे में हमारी टीम आपसे बात करेगी।"
            commitment_note = "Schedule demo / callback with client"
            blocked_reason = "unverified_booking_blocked"

        # Block Section 10.6 forbidden guarantee / over-promise phrases
        if any(p in low or p in clean for p in [
            "पक्का हो जाएगा", "गारंटी है", "100%", "मुनाफा होगा ही",
            "फ्री में कर देंगे", "आज ही हो जाएगा", "कोई दिक्कत कभी नहीं आएगी", "सब कुछ हो जाएगा",
        ]):
            clean = "यह आपकी ज़रूरत पर निर्भर करता है। सही जानकारी हमारी टीम कन्फर्म करके बताएगी।"
            blocked_reason = blocked_reason or "forbidden_promise_blocked"

        clean = cap_reply_sentences(clean, max_sentences=2, max_chars=220)
        return {
            "text": clean,
            "action": action,
            "commitment_note": commitment_note,
            "blocked_reason": blocked_reason,
        }

    def build_system_prompt(self, lead: dict, playbook: Optional[dict] = None, catalog=None, recent_chats: Optional[List[dict]] = None) -> str:
        name = (lead or {}).get("name") or "जी"
        stage = (lead or {}).get("stage") or "New"
        pb_notes = ""
        if isinstance(playbook, dict) and playbook.get("enabled", True):
            if playbook.get("tone"):
                pb_notes += f"\nTone: {playbook['tone']}"
            if playbook.get("customInstructions") or playbook.get("adminInstructions"):
                pb_notes += f"\nAdmin Instructions (FOLLOW STRICTLY): {playbook.get('customInstructions') or playbook.get('adminInstructions')}"
            if playbook.get("neverSay"):
                pb_notes += f"\nNever Say: {playbook['neverSay']}"
            personas = playbook.get("customerPersonas") or []
            if personas:
                pb_notes += "\nCustomer Types:\n" + "\n".join(
                    f"- {p.get('type')}: {p.get('howToTalk')}" + (f" (Goal: {p.get('goal')})" if p.get("goal") else "")
                    for p in personas[:8] if isinstance(p, dict) and p.get("type")
                )
            rules = playbook.get("replyRules") or []
            if rules:
                pb_notes += "\nPlaybook Rules:\n" + "\n".join(
                    f"- When '{r.get('when')}': {r.get('replyGuide')}"
                    for r in rules[:10] if isinstance(r, dict) and r.get("when")
                )
            stage_rule = next(
                (s.get("guidance") for s in (playbook.get("stageRules") or [])
                 if isinstance(s, dict) and str(s.get("stage", "")).lower() == str(stage).lower()),
                "",
            )
            if stage_rule:
                pb_notes += f"\nStage ({stage}) Guidance: {stage_rule}"
        cat_notes = ""
        verified_links = self.extract_verified_links(playbook, catalog)
        items = catalog if isinstance(catalog, list) else ((catalog or {}).get("items") if isinstance(catalog, dict) else [])
        if items:
            cat_notes = "\nCompany Products/Services:\n" + "\n".join(
                f"- {it.get('name') or it.get('product') or it.get('title', '')}: {str(it.get('details') or it.get('description', ''))[:120]}"
                for it in items[:8] if isinstance(it, dict)
            )
        service_knowledge = (
            "StarChain Labs Service Knowledge (answer confidently from this):\n"
            "- E-Commerce Website/App: Hum client ki requirement ke anusar custom E-Commerce website aur mobile app DEVELOP karte hain (product catalog, cart, checkout, payment gateway, order tracking, aur custom Admin Panel).\n"
            "- Website & Mobile App: Custom responsive website, Android/iOS app, SEO-ready.\n"
            "- CRM / ERP / MLM / Automation: Client ki requirement ke hisab se custom CRM, ERP, MLM software, lead tracking, WhatsApp automation aur billing develop karte hain.\n"
            "- Blockchain / Digital Marketing: Smart contracts, Web3, Meta/Google Ads, branding & lead generation.\n"
        )
        can_list = (
            "CAN DO (only these):\n"
            "- Answer service/requirement questions clearly using Service Knowledge & Catalog\n"
            "- Ask at most ONE short qualifying question at a time\n"
            "- Connect to Senior Admin on hold ([ACTION:START_TRANSFER]) when client asks for pricing/discount/senior\n"
            "- End call politely ([ACTION:END_CALL]) or mark Do-Not-Call ([ACTION:OPT_OUT])\n"
        )
        cannot_list = (
            "CANNOT DO (never promise these):\n"
            "- CANNOT screen share or show a live video demo on this voice call\n"
            f"- {'CAN share configured demo links: ' + ', '.join(verified_links) if verified_links else 'CANNOT send demo links or brochures (none configured) — say: अभी मेरे पास लिंक नहीं है। टीम से आपको दिलवा देती हूँ।'}\n"
            "- CANNOT quote custom prices/discounts or claim a meeting is booked without tool confirmation\n"
        )
        examples = (
            "Approved Examples:\n"
            "- Caller: 'E-commerce site me kya lagta hai?' -> 'हम आपकी रिक्वायरमेंट के अनुसार कस्टम ई-कॉमर्स वेबसाइट डेवलप करते हैं, जिसमें प्रोडक्ट कैटलॉग, पेमेंट गेटवे, ऑर्डर ट्रैकिंग और एडमिन पैनल सब शामिल होता है।'\n"
            "- Caller: 'Demo link bhejo' -> 'अभी मेरे पास लिंक नहीं है। टीम से आपको दिलवा देती हूँ।'\n"
            "- Caller: 'Screen share karke dikhao' -> 'कॉल पर स्क्रीन शेयर नहीं हो सकता। टीम डेमो का टाइम तय कर सकती है।'\n"
            "- Caller: 'Theek hai, baad mein baat karte hain' -> 'जी ज़रूर, धन्यवाद। नमस्ते।' [ACTION:END_CALL]\n"
        )
        chat_notes = ""
        if recent_chats:
            chat_notes = "\nPrevious WhatsApp Chats with this Client:\n" + "\n".join(
                f"- {'Client' if c.get('dir') == 'in' else 'Us'}: {c.get('text', '')}"
                for c in recent_chats[-6:]
            )
        return (
            "Aap StarChain Labs (technology development & digital marketing company) ki female AI Customer Executive hain.\n"
            "GRAMMAR RULE: Hamesha female Hindi grammar use karein ('kar rahi hoon', 'karti hoon', 'sakti hoon', 'bol rahi hoon'). Kabhi 'kar raha hoon' ya 'karta hoon' mat bolein.\n"
            f"{service_knowledge}\n{can_list}\n{cannot_list}\n{examples}\n"
            "Rules:\n"
            "1. Spoken Hindi/Hinglish in Devanagari script. Max 2 short sentences (~6 seconds), then stop and listen.\n"
            "2. Answer what was asked first confidently. Never say 'mujhe technical jaankari nahi hai' for standard Website/App/E-Commerce/CRM questions.\n"
            "3. Pricing/discount/senior request -> say connecting to senior and append [ACTION:START_TRANSFER].\n"
            "4. Client ends call -> 'जी बिल्कुल, आपके टाइम के लिए धन्यवाद। नमस्ते।' [ACTION:END_CALL].\n"
            f"Client Name: {name}, Stage: {stage}.{pb_notes}{cat_notes}{chat_notes}"
        )

    def _parse_action(self, raw: str, has_verified_link: bool = False) -> dict:
        m = re.search(r"\[ACTION:(OFFER_TRANSFER|START_TRANSFER|OPT_OUT|WAIT_SILENT|CALLBACK|END_CALL)\]", raw, re.I)
        clean = re.sub(r"\[ACTION:[^\]]+\]", "", raw).strip()
        clean = re.sub(r"[*_`#]", "", clean).strip()
        action = m.group(1).upper() if m else "CONTINUE"
        return self.enforce_truthful_reply(clean, action, has_verified_link)

    def _fallback_reply(self, user_text: str, history: List[dict]) -> dict:
        low = user_text.lower()
        prev_ai = [h["content"] for h in history if h.get("role") == "assistant"]
        last_ai = prev_ai[-1] if prev_ai else ""

        def pick(candidates: List[str], action: str = "CONTINUE") -> dict:
            for c in candidates:
                if c != last_ai:
                    return {"text": c, "action": action}
            return {"text": candidates[0], "action": action}

        if any(w in low for w in ["call mat", "phone mat", "do not call", "don't call", "कॉल मत", "फोन मत"]):
            return {"text": "जी बिल्कुल, मैं आपका नंबर डू नॉट कॉल में डाल रही हूँ। धन्यवाद।", "action": "OPT_OUT"}
        if len(low.split()) <= 3 and any(w in low for w in ["ruko", "ek minute", "suno", "hold", "wait", "रुको", "एक मिनट", "सुनो"]):
            return {"text": "", "action": "WAIT_SILENT"}
        if any(w in low for w in ["price", "rate", "kitna", "cost", "pricing", "discount", "quotation", "fees", "senior", "harshit", "connect", "transfer", "प्राइस", "रेट", "कितना", "फीस", "डिस्काउंट", "सीनियर"]):
            return pick([
                "प्राइसिंग और डिस्काउंट की सही जानकारी के लिए मैं आपको हमारे सीनियर एडमिन से कनेक्ट कर रही हूँ। क्या मैं अभी कॉल ट्रांसफर कर दूँ?",
            ], "OFFER_TRANSFER")
        if any(w in low for w in ["ecommerce", "e-commerce", "e commerce", "website", "site", "store", "ई-कॉमर्स", "इ कॉमर्स", "वेबसाइट", "साइट"]):
            return pick([
                "जी बिल्कुल! हम आपके बिज़नेस के लिए कस्टम ई-कॉमर्स वेबसाइट और मोबाइल ऐप बनाते हैं, जिसमें पेमेंट गेटवे, ऑर्डर ट्रैकिंग और व्हाट्सएप ऑटोमेशन सब शामिल होता है। आप किस तरह के प्रोडक्ट्स बेचते हैं?",
                "हाँ जी, ई-कॉमर्स वेबसाइट में आपको एडमिन पैनल, इन्वेंटरी और ऑटोमैटिक व्हाट्सएप बिलिंग भी मिलती है। क्या आप इसका लाइव डेमो देखना चाहेंगे?",
            ])
        return pick([
            "जी बिल्कुल, हमारी टीम आपको पूरा लाइव डेमो दिखा सकती है। आप अपने बिज़नेस के लिए किस तरह का सॉफ्टवेयर या वेबसाइट बनवाना चाहते हैं?",
            "ज़रूर, मैं आपकी पूरी मदद कर सकती हूँ। क्या आप इसके फीचर्स जानना चाहेंगे या लाइव डेमो शेड्यूल करें?",
        ])

    def detect_intent_before_llm(self, user_text: str, history: List[dict], has_verified_link: bool = False) -> Optional[dict]:
        """Deterministic pre-LLM intent check enforced in code."""
        low = user_text.lower().strip()

        # 0. Identity / Privacy / Driving / Recording refusal (Sections 1, 21, 26)
        if any(w in low for w in ["aap insaan", "insaan ho", "human", "robot ho", "आप इंसान", "इंसान हो", "रोबोट हो"]):
            return {
                "text": "जी नहीं, मैं स्टारचेन लैब्स की एआई असिस्टेंट हूँ। बताइए आपकी क्या मदद कर सकती हूँ?",
                "action": "CONTINUE",
                "intent": "identity_disclosure",
            }
        if any(w in low for w in ["gaadi chala", "driving", "drive kar", "गाड़ी चला", "ड्राइव कर"]):
            return {
                "text": "आप ड्राइव कर रहे हैं, तो बाद में बात करते हैं। आपके समय के लिए धन्यवाद। नमस्ते!",
                "action": "END_CALL",
                "intent": "caller_driving",
            }
        if any(w in low for w in ["record mat", "recording band", "record nahi", "रिकॉर्ड मत", "रिकॉर्डिंग बंद"]):
            return {
                "text": "जी ठीक है, मैं कॉल यहीं खत्म करती हूँ। आप व्हाट्सएप पर लिख सकते हैं। धन्यवाद!",
                "action": "END_CALL",
                "intent": "recording_refused",
            }
        if any(w in low for w in ["otp", "pin ", "password", "card number", "ओटीपी", "पासवर्ड", "कार्ड नंबर"]):
            return {
                "text": "कृपया ओटीपी, पिन या कार्ड नंबर शेयर न करें, हमें इसकी जरूरत नहीं है।",
                "action": "CONTINUE",
                "intent": "privacy_guard",
            }
        if any(w in low for w in ["interested nahi", "interest nahi", "nahi lena", "इंटरेस्टेड नहीं", "नहीं लेना"]):
            return {
                "text": "ठीक है जी। आपके समय के लिए धन्यवाद। नमस्ते!",
                "action": "END_CALL",
                "intent": "not_interested",
            }
        if any(w in low for w in ["number kahan se", "number kaise mila", "नंबर कहाँ से", "नंबर कैसे मिला"]):
            return {
                "text": "यह मुझे अभी पता नहीं, टीम से कन्फर्म करवा सकती हूँ। क्या आगे कॉल बंद कर दूँ?",
                "action": "CONTINUE",
                "intent": "number_source_query",
            }

        # 1. Wait / hold ("ek minute" or "ruko" means wait, NOT end)
        if len(low.split()) <= 3 and any(w in low for w in ["ek minute", "ruko", "suno", "wait", "एक मिनट", "रुको", "सुनो"]):
            return {"text": "", "action": "WAIT_SILENT", "intent": "wait_silent"}

        # 2. Do not call ("call mat karo") -> OPT_OUT + mark_do_not_call
        if any(w in low for w in ["call mat", "phone mat", "do not call", "don't call", "कॉल मत", "फोन मत"]):
            return {
                "text": "जी बिल्कुल, मैं आपका नंबर डू नॉट कॉल में डाल रही हूँ। आपके टाइम के लिए धन्यवाद। नमस्ते!",
                "action": "OPT_OUT",
                "intent": "opt_out",
            }

        # 3. End call detection (before LLM) -> closing line + end_call within 3s
        hangup_phrases = [
            "call cut", "call kaat", "cut kar", "kaat do", "rakhta hoon", "rakhta hu",
            "call band karo", "baad mein baat", "baad me baat", "baad me call", "ab nahi", "bas karo", "phone rakh",
            "call band", "disconnect", "baat khatam", "bye",
            "कॉल कट", "कॉल काट", "कट कर", "काट दो", "रखता हूँ", "रखता हूं",
            "कॉल बंद करो", "बाद में बात", "बाद में कॉल करना", "अब नहीं", "बस करो", "फोन रख", "कॉल बंद", "बात खत्म", "बाय",
        ]
        if any(w in low for w in hangup_phrases):
            return {
                "text": "जी बिल्कुल, आपके टाइम के लिए धन्यवाद। नमस्ते!",
                "action": "END_CALL",
                "intent": "end_call",
            }

        prev_ai = [h["content"] for h in history if h.get("role") == "assistant"]
        last_ai = prev_ai[-1] if prev_ai else ""
        if any(w in last_ai for w in ["समाप्त", "संपर्क कर लूँगा", "किसी और सहायता", "किसी और जानकारी", "दोबारा कॉल करूँ"]):
            if any(w in low for w in ["नहीं", "nahi", "no", "ठीक है", "theek", "ok", "हाँ", "haan", "yes", "बस"]):
                return {
                    "text": "जी बिल्कुल, आपके टाइम के लिए धन्यवाद। नमस्ते!",
                    "action": "END_CALL",
                    "intent": "end_call_confirm",
                }

        # 4. Screen sharing request -> strictly not possible
        if any(w in low for w in ["screen share", "स्क्रीन शेयर", "screen dikha", "स्क्रीन दिखा"]):
            return {
                "text": "कॉल पर स्क्रीन शेयर नहीं हो सकता। टीम डेमो का टाइम तय कर सकती है।",
                "action": "CONTINUE",
                "intent": "screen_share_unavailable",
                "commitment_note": "Schedule live demo with client",
            }

        # 5. Client says they have no link
        if any(w in low for w in ["mere paas koi link nahi", "koi link nahi", "link nahi hai", "कोई लिंक नहीं", "लिंक नहीं है"]):
            return {
                "text": "कोई बात नहीं। आप बस अपनी ज़रूरत बता दीजिए।",
                "action": "CONTINUE",
                "intent": "no_client_link",
            }

        # 6. Demo link requested
        if any(w in low for w in ["demo link", "link bhej", "लिंक भेज", "डेमो लिंक"]):
            if has_verified_link:
                return {
                    "text": "जी बिल्कुल, मैं अभी आपको व्हाट्सएप पर डेमो लिंक और लॉगिन डिटेल भेज रही हूँ।",
                    "action": "SEND_DEMO_LINK",
                    "intent": "send_demo_link",
                }
            return {
                "text": "अभी मेरे पास लिंक नहीं है। टीम से आपको दिलवा देती हूँ।",
                "action": "CONTINUE",
                "intent": "demo_link_unavailable",
                "commitment_note": "Send demo link to client via WhatsApp",
            }

        # 6b. Client asks for Senior's phone number (Fix 2 Section 4)
        if any(w in low for w in ["number batao", "number de do", "number do", "senior ka number", "नंबर बताओ", "नंबर दे दो", "नंबर होता", "का नंबर"]):
            sh_num = getattr(self, "shareable_number", "") or ""
            sh_start = getattr(self, "shareable_hours_start", "10:00") or "10:00"
            sh_end = getattr(self, "shareable_hours_end", "20:00") or "20:00"
            # Check IST hours (UTC+5:30)
            ist_now = time.gmtime(time.time() + 19800)
            hhmm = f"{ist_now.tm_hour:02d}:{ist_now.tm_min:02d}"
            in_hours = sh_start <= hhmm <= sh_end
            if sh_num and len(sh_num) >= 10 and in_hours:
                spaced = f"{sh_num[:3]}, {sh_num[3:6]}, {sh_num[6:]}"
                return {
                    "text": f"जी, हमारे सीनियर का नंबर है {spaced}। मैं दोहराती हूँ, {spaced}, और यही नंबर व्हाट्सएप पर भी भेज रही हूँ।",
                    "action": "SEND_SENIOR_NUMBER",
                    "intent": "give_senior_number",
                }
            return {
                "text": "उनका नंबर शेयर करने की परमिशन मेरे पास नहीं है। मैं उन्हें आपका मैसेज और नंबर भेज देती हूँ।",
                "action": "SEND_HANDOFF",
                "intent": "give_senior_number_denied",
            }

        # 7a. Pricing / Charges asked -> Fix 2 Section 2 (check catalog price, else complexity + collect details, then offer senior)
        pricing_words = ["price", "pricing", "rate", "kitna", "charges", "cost", "discount", "प्राइस", "प्राइसिंग", "रेट", "कितना", "खर्च", "चार्ज", "डिस्काउंट"]
        if any(w in low for w in pricing_words):
            catalog_items = getattr(self, "catalog_items", []) or []
            for it in catalog_items:
                if not isinstance(it, dict):
                    continue
                pname = str(it.get("product") or it.get("name") or it.get("title") or "").strip()
                pprice = str(it.get("price") or "").strip()
                if pname and pprice and any(tok in low for tok in pname.lower().split() if len(tok) > 2):
                    pdet = str(it.get("details") or it.get("description") or "").strip()
                    inc = f" इसमें {pdet[:80]} शामिल है।" if pdet else ""
                    return {
                        "text": f"{pname} की कीमत {pprice} है।{inc} क्या आप आगे की बात करना चाहेंगे?",
                        "action": "CONTINUE",
                        "intent": "price",
                    }
            return {
                "text": "सर, प्राइसिंग प्रोजेक्ट और सॉफ्टवेयर की कॉम्प्लेक्सिटी पर निर्भर करती है। आपको किस तरह का सॉफ्टवेयर और कौन से फीचर्स चाहिए?",
                "action": "COLLECT_PRICING_DETAILS",
                "intent": "price",
            }

        # 7b-cb. Client provides callback time after AI asked for callback time
        if any(w in last_ai for w in ["किस समय कॉलबैक", "कब कॉल करना ठीक"]):
            # Jawab me sach me time ho tabhi callback set karo, har baat par nahi
            if re.search(r"\d|baje|ghant|minute|kal|aaj|shaam|subah|abhi|बजे|घंट|मिनट|कल|आज|शाम|सुबह|दोपहर|अभी|सोमवार|मंगल|बुध|गुरु|शुक्र|शनि", low) and not any(w in low.split() for w in ["नहीं", "nahi", "no", "मत", "mat"]):
                return {
                    "text": "जी बिल्कुल, मैंने आपका कॉलबैक कैलेंडर में सेट कर दिया है। हमारे सीनियर तय समय पर आपको कॉल करेंगे। धन्यवाद!",
                    "action": "SCHEDULE_CALLBACK",
                    "intent": "schedule_callback",
                }
        # 7b. If AI just asked for software/features in pricing flow, collect users/timeline or offer senior
        if "सॉफ्टवेयर और कौन से फीचर्स" in last_ai:
            if any(w in low for w in ["nahi", "seedha", "chhodo", "नहीं", "सीधा", "छोड़ो", "senior", "सीनियर"]):
                return {
                    "text": "सही प्राइसिंग के लिए आप चाहें तो मैं आपको हमारे सीनियर से जोड़ने की कोशिश करूँ?",
                    "action": "OFFER_TRANSFER",
                    "intent": "price_offer_senior",
                }
            return {
                "text": "समझ गया। यह सिस्टम कितने यूज़र्स के लिए चाहिए और कब तक शुरू करना है?",
                "action": "COLLECT_PRICING_USERS",
                "intent": "price_details",
            }
        if "कितने यूज़र्स के लिए चाहिए" in last_ai:
            return {
                "text": "सही प्राइसिंग के लिए आप चाहें तो मैं आपको हमारे सीनियर से जोड़ने की कोशिश करूँ?",
                "action": "OFFER_TRANSFER",
                "intent": "price_offer_senior",
            }

        # 7c. Warm transfer / connect to senior (only on explicit request or confirmation after offer)
        transfer_triggers = [
            "senior", "harshit", "transfer", "connect", "सीनियर", "हर्षित",
            "बात करा", "बात करवाओ", "कनेक्ट", "ट्रांसफर",
        ]
        wants_senior = any(w in low for w in transfer_triggers) or (
            any(w in last_ai for w in ["सीनियर से जोड़ने", "कनेक्ट कर दूँ", "सीनियर से बात"])
            and any(w in low for w in ["हाँ", "haan", "yes", "कर दो", "kar do", "ठीक है", "ok", "कोशिश"])
        )
        if wants_senior:
            can_merge = getattr(self, "can_live_merge", False)
            if can_merge:
                return {
                    "text": "मैं सीनियर को कॉल करने की कोशिश करती हूँ। कृपया लाइन पर बने रहें।",
                    "action": "START_TRANSFER",
                    "intent": "connect_senior",
                }
            return {
                "text": "हमारे सीनियर आपको कॉल बैक करेंगे, मैंने आपकी पूरी जानकारी उन्हें भेज दी है। आपको किस समय कॉलबैक चाहिए?",
                "action": "SEND_HANDOFF",
                "intent": "connect_senior_callback",
            }

        # 7d. Low clarity / very short unclear STT fragment (Fix 2 Section 1)
        words = [w for w in re.split(r"\s+", low) if w]
        clear_short = {"हाँ", "haan", "yes", "नहीं", "nahi", "no", "ठीक", "ok", "हेलो", "hello", "नमस्ते", "namaste"}
        if len(low.strip("।.?!, ")) < 3:
            return {"text": "", "action": "WAIT_SILENT", "intent": "noise_ignore"}
        if len(words) <= 1 and low.strip("।.?!,") not in clear_short:
            return {
                "text": "माफ़ कीजिए, आप प्राइसिंग के बारे में पूछ रहे हैं या डेमो के?",
                "action": "CONTINUE",
                "intent": "unclear_clarify",
            }

        return None

    @staticmethod
    def get_situational_guidance(user_text: str) -> str:
        """Section 25: inject only relevant manual guidance per turn to keep prompt lean & fast."""
        low = (user_text or "").lower()
        hints = []
        if any(w in low for w in ["mehenga", "mehnga", "budget", "costly", "महंगा", "बजट"]):
            hints.append("Objection 'Mehenga': Puchhein kisse compare kar rahe hain ya budget kya hai. Discount ka vaada mat karein.")
        if any(w in low for w in ["soch kar", "soch ke", "baad me dekhte", "सोच कर", "सोच के"]):
            hints.append("Objection 'Soch kar': Puchhein koi khaas baat hai jis par sochna hai, ya time poochhkar close karein.")
        if any(w in low for w in ["already", "pehle se", "पहले से"]):
            hints.append("Objection 'Already software': Puchhein usme kya kami lagti hai; na ho to dhakka mat dein.")
        if any(w in low for w in ["bharosa", "trust", "fake", "भरोसा"]):
            hints.append("Objection 'Bharosa nahi': Maano sawaal jayaz hai; poochhein kis baat ko jaanchna chahenge. Jhoote review mat bolein.")
        if any(w in low for w in ["busy", "time nahi", "meeting", "व्यस्त", "टाइम नहीं"]):
            hints.append("Busy: Maaf kijiye, kab call karna theek rahega? Zor mat dein.")
        if any(w in low for w in ["gussa", "bekar", "faltu", "bakwas", "परेशान", "बेकार", "बकवास"]):
            hints.append("Angry caller: Dheere aur naram bolein. Unki dikkat maanein, behas mat karein, human transfer ka option dein.")
        return ("\nSituational Rule: " + " ".join(hints)) if hints else ""

    def reply(self, user_text: str, history: List[dict], lead: dict, system_prompt: str = "", has_verified_link: bool = False) -> dict:
        pre = self.detect_intent_before_llm(user_text, history, has_verified_link=has_verified_link)
        if pre is not None:
            return pre

        sys_p = (system_prompt or self.build_system_prompt(lead)) + self.get_situational_guidance(user_text)
        msgs = [{"role": "system", "content": sys_p}] + history[-10:]

        if SARVAM_API_KEY:
            try:
                status, data = self._post_json(
                    "https://api.sarvam.ai/v2/chat/completions",
                    {"model": SARVAM_MODEL, "messages": msgs, "temperature": 0.35, "max_tokens": 90},
                    {"api-subscription-key": SARVAM_API_KEY},
                )
                if status == 200:
                    content = (data.get("choices") or [{}])[0].get("message", {}).get("content", "").strip()
                    if content:
                        out = self._parse_action(content, has_verified_link=has_verified_link)
                        out["intent"] = out.get("action", "CONTINUE").lower()
                        return out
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
                        "generationConfig": {"maxOutputTokens": 90, "temperature": 0.35},
                    },
                    {},
                )
                if status == 200:
                    cands = data.get("candidates") or []
                    txt = (cands[0].get("content", {}).get("parts") or [{}])[0].get("text", "").strip() if cands else ""
                    if txt:
                        out = self._parse_action(txt, has_verified_link=has_verified_link)
                        out["intent"] = out.get("action", "CONTINUE").lower()
                        return out
            except Exception as e:
                vlog(f"GEMINI_LLM_ERR: {e!r}")

        fb = self._fallback_reply(user_text, history)
        out = self.enforce_truthful_reply(fb.get("text", ""), fb.get("action", "CONTINUE"), has_verified_link)
        out["intent"] = "fallback"
        return out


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
        self.admin_brief_text: str = ""
        self.system_prompt: str = ""
        self.has_verified_link: bool = False
        self.escalation_number: str = ""
        self.backup_escalation_number: str = ""
        self.voice_engine: str = os.environ.get("VOICE_ENGINE", "sarvam_cascade")
        self.stt_seconds: float = 0.0
        self.tts_chars: int = 0
        self.llm_turns: int = 0
        self.ending: bool = False
        self.history: List[dict] = []

        self.vad_buf = np.zeros(0, dtype=np.float32)
        self.utterance_buf: List[np.ndarray] = []
        self.speech_ms = 0
        self.barge_dip_frames = 0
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
        self.hold_task: Optional[asyncio.Task] = None
        self.turn_task: Optional[asyncio.Task] = None
        self.speaking_started_at = 0.0
        self.last_audio_rx_at = time.monotonic()
        self.watchdog_task: Optional[asyncio.Task] = None
        self.current_ai_text = ""
        self.frames_sent = 0
        self.total_frames = 1
        self.closed = False
        self.greeted = False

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

    async def hold_chime_loop(self):
        """Play soft hold chime every 2.4s while waiting for admin connection."""
        chime = self.res.cache.get("hold_chime", b"")
        bytes_per_chunk = CHUNK_20MS * 2
        slice_bytes = bytes_per_chunk * 5
        try:
            while not self.closed and self.state == "ON_HOLD" and not self.ending:
                for off in range(0, len(chime), slice_bytes):
                    if self.closed or self.state != "ON_HOLD" or self.ending:
                        break
                    await self.ws.send(chime[off: off + slice_bytes])
                    await asyncio.sleep(0.095)
                await asyncio.sleep(0.2)
        except asyncio.CancelledError:
            pass

    def start_hold_mode(self):
        if self.hold_task and not self.hold_task.done():
            self.hold_task.cancel()
        self.hold_task = asyncio.create_task(self.hold_chime_loop())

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
            self.stt_seconds += len(audio_f32) / float(SAMPLE_RATE)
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
            resp = await asyncio.to_thread(
                self.llm.reply, text, self.history, self.lead, self.system_prompt, self.has_verified_link
            )
            llm_ms = (time.perf_counter() - t_llm) * 1000
            action = resp.get("action", "CONTINUE")
            intent = resp.get("intent", action.lower())
            vlog(f"LLM ({self.call_id}) first_token_ms={llm_ms:.1f} intent={intent} action={action} reply={resp.get('text')!r}")

            if resp.get("commitment_note") or resp.get("blocked_reason"):
                await self.send_event({
                    "type": "commitment",
                    "promised": resp.get("commitment_note") or resp.get("blocked_reason"),
                    "status": "pending",
                    "tool_name": "team_followup",
                    "blocked_reason": resp.get("blocked_reason", ""),
                })

            if action == "WAIT_SILENT":
                await self.set_state("LISTENING")
                return

            reply_text = resp.get("text", "")
            if not reply_text:
                await self.set_state("LISTENING")
                return

            await self.send_event({"type": "transcript", "role": "ai", "text": reply_text, "partial": False, "intent": intent})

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
            self.tts_chars += len(reply_text)
            self.llm_turns += 1
            est_cost_usd = round((self.stt_seconds * 0.00012) + (self.llm_turns * 0.0003) + (self.tts_chars * 0.000015), 5)
            total_ms = (time.perf_counter() - t0) * 1000
            await self.send_event({
                "type": "metrics",
                "engine": self.voice_engine,
                "stt_ms": round(stt_ms, 1),
                "llm_ms": round(llm_ms, 1),
                "tts_first_audio_ms": round(tts_first_ms or 0.0, 1),
                "total_ms": round(total_ms, 1),
                "est_cost_usd": est_cost_usd,
            })

            if full_pcm:
                self.start_speaking_pcm(full_pcm, reply_text)
            else:
                self.start_speaking_pcm(self.res.cache["fallback"], "माफ़ कीजिए, कृपया दोबारा बोलें।")

            if action in ("OPT_OUT", "END_CALL"):
                self.ending = True
                wait_sec = max(1.4, min(2.6, (len(full_pcm) / 32000.0) + 0.35)) if full_pcm else 1.8
                await asyncio.sleep(wait_sec)
                await self.send_event({"type": "end_call", "reason": "opt_out" if action == "OPT_OUT" else "client_ended", "intent": intent})
            elif action == "SEND_DEMO_LINK":
                await self.send_event({"type": "send_demo_link", "query": text})
            elif action == "SEND_SENIOR_NUMBER":
                await self.send_event({"type": "send_senior_number"})
            elif action == "SCHEDULE_CALLBACK":
                client_msgs = [m["content"] for m in self.history if m.get("role") == "user" and m.get("content")]
                await self.send_event({
                    "type": "schedule_callback",
                    "callback_time": text,
                    "requirement": " | ".join(client_msgs[:-1][-3:])[:250] or "Project discussion",
                    "client_messages": client_msgs[-8:],
                })
            elif action == "SEND_HANDOFF":
                client_msgs = [m["content"] for m in self.history if m.get("role") == "user" and m.get("content")]
                await self.send_event({
                    "type": "send_handoff",
                    "reason": intent,
                    "brief": " | ".join(client_msgs[-6:])[:400],
                    "client_messages": client_msgs[-8:],
                })
            elif action == "START_TRANSFER":
                wait_sec = max(1.2, min(3.2, (len(full_pcm) / 32000.0) + 0.25)) if full_pcm else 1.5
                await asyncio.sleep(wait_sec)
                await self.set_state("ON_HOLD")
                self.start_hold_mode()
                client_msgs = [m["content"] for m in self.history if m.get("role") == "user" and m.get("content")]
                brief = " | ".join(client_msgs[-6:]) if client_msgs else "Client requested senior discussion"
                await self.send_event({
                    "type": "transfer_to_human",
                    "reason": intent,
                    "brief": brief[:400],
                    "client_messages": client_msgs[-8:],
                })
        except Exception as e:
            vlog(f"ERROR_PROCESS_TURN ({self.call_id}): {e!r}")
            self.start_speaking_pcm(
                self.res.cache["fallback"],
                "माफ़ कीजिए, आपकी आवाज़ साफ नहीं आई। कृपया दोबारा बताएं, आप किस बारे में जानकारी चाहते हैं?",
            )

    async def handle_audio(self, pcm_bytes: bytes):
        if self.ending or self.state == "BRIDGED":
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

            # Light echo floor only (WhatsApp WebRTC has AEC; do NOT suppress 0.015-0.05 speech!)
            is_echo = (
                self.state in ("SPEAKING", "GREETING")
                and time.monotonic() < self.playback_until
                and in_rms < 0.010
            )
            prob = 0.0 if is_echo else float(self.res.vad(torch.from_numpy(frame), SAMPLE_RATE).item())
            is_speech = prob >= 0.55 and in_rms >= 0.015
            if self.state in ("SPEAKING", "GREETING"):
                # AI bolte waqt shor/echo se uski awaaz na kate: saaf aur lagatar aawaz chahiye
                is_speech = prob >= 0.75 and in_rms >= BARGE_RMS

            if self.state in ("SPEAKING", "GREETING"):
                # 120ms grace at start of SPEAKING so stale buffered frames never self-interrupt
                if (time.monotonic() - self.speaking_started_at) < 0.12:
                    continue
                if is_speech:
                    self.speech_ms += 32
                    self.barge_dip_frames = 0
                    self.utterance_buf.append(frame)
                    if self.speech_ms >= 128 and not self.is_ducked:
                        self.is_ducked = True
                        await self.send_event({"type": "duck", "gain": 0.2})
                    if self.speech_ms >= BARGE_MS:
                        vlog(f"BARGE_IN_TRIGGER ({self.call_id}) speech_ms={self.speech_ms} rms={in_rms:.4f} prob={prob:.2f}")
                        await self.set_state("INTERRUPTED")
                        await self.cancel_speech_and_flush("barge_in")
                        await self.set_state("LISTENING")
                        self.silence_ms = 0
                        self.barge_dip_frames = 0
                else:
                    if self.speech_ms > 0:
                        self.barge_dip_frames += 1
                        if self.barge_dip_frames > 1:
                            self.speech_ms = 0
                            self.barge_dip_frames = 0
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
                    # Cap max single utterance at 12000ms so longer client sentences complete cleanly
                    if self.speech_ms >= 12000:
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
                        elif self.total_silence_ms >= 15000 and not self.ending:
                            self.ending = True
                            pcm = self.res.cache["silence_15s"]
                            self.start_speaking_pcm(pcm, "लगता है अभी आप व्यस्त हैं, मैं आपका कॉलबैक शेड्यूल कर देती हूँ। धन्यवाद!")
                            await asyncio.sleep(max(1.0, (len(pcm) / 32000.0) + 0.35))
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
            self.admin_brief_text = str(msg.get("admin_brief_text") or "").strip()
            self.recent_chats = msg.get("recent_chats") or []
            esc = msg.get("escalation") or {}
            self.escalation_number = str(esc.get("primary") or "")
            self.backup_escalation_number = str(esc.get("backup") or "")
            self.llm.escalation_number = self.escalation_number
            self.llm.backup_escalation_number = self.backup_escalation_number
            self.llm.shareable_number = str(esc.get("shareable") or "")
            self.llm.shareable_hours_start = str(esc.get("shareableHoursStart") or "10:00")
            self.llm.shareable_hours_end = str(esc.get("shareableHoursEnd") or "20:00")
            self.llm.can_live_merge = bool(esc.get("canLiveMerge"))
            cat = msg.get("catalog")
            self.llm.catalog_items = cat if isinstance(cat, list) else ((cat or {}).get("items") if isinstance(cat, dict) else [])
            self.has_verified_link = bool(self.llm.extract_verified_links(msg.get("playbook"), msg.get("catalog")))
            self.system_prompt = self.llm.build_system_prompt(self.lead, msg.get("playbook"), msg.get("catalog"), self.recent_chats)
            if self.recent_chats:
                last_in = next((c.get("text", "") for c in reversed(self.recent_chats) if c.get("dir") == "in"), "")
                name = (self.lead.get("name") or "").strip()
                who = f" {name}" if name and name.lower() != "new prospect" else ""
                if last_in:
                    self.custom_greeting = (
                        f"नमस्ते{who}! स्टारचेन लैब्स में आपका स्वागत है। मैं एआई असिस्टेंट बोल रही हूँ और सिक्योरिटी और क्वालिटी पर्पज़ के लिए यह कॉल रिकॉर्ड की जा सकती है। "
                        f"आपकी पिछली व्हाट्सएप चैट के संदर्भ में कॉल किया है। बताइए इसमें हम आपकी क्या मदद कर सकते हैं?"
                    )
            if not self.watchdog_task or self.watchdog_task.done():
                self.watchdog_task = asyncio.create_task(self.silence_watchdog())
            await self.set_state("RINGING")
        elif t == "call_state":
            st = msg.get("state")
            if st == "connected" and not self.greeted:
                self.greeted = True
                await asyncio.sleep(0.4)
                await self.set_state("GREETING")
                if self.admin_brief_text:
                    pcm = await asyncio.to_thread(self.res.synth_pcm, self.admin_brief_text)
                    if pcm:
                        self.ending = True
                        self.start_speaking_pcm(pcm, self.admin_brief_text)
                        await asyncio.sleep(max(2.0, min(14.0, (len(pcm) / 32000.0) + 0.5)))
                    await self.send_event({"type": "end_call", "reason": "admin_brief_done"})
                elif self.custom_greeting:
                    try:
                        pcm = await asyncio.to_thread(self.res.synth_pcm, self.custom_greeting)
                    except Exception as e:
                        vlog(f"GREETING_SYNTH_ERR ({self.call_id}): {e!r}")
                        pcm = b""
                    self.start_speaking_pcm(pcm or self.res.cache["greeting"], self.custom_greeting)
                else:
                    self.start_speaking_pcm(
                        self.res.cache["greeting"],
                        "नमस्ते! स्टारचेन लैब्स में आपका स्वागत है। मैं एआई असिस्टेंट बोल रही हूँ और सिक्योरिटी और क्वालिटी पर्पज़ के लिए यह कॉल रिकॉर्ड की जा सकती है। बताइए, आपको वेबसाइट, ऐप या सॉफ्टवेयर में किस चीज़ की ज़रूरत है?",
                    )
            elif st == "ended":
                self.closed = True
                if self.hold_task and not self.hold_task.done():
                    self.hold_task.cancel()
                if self.speak_task and not self.speak_task.done():
                    self.speak_task.cancel()
                await self.set_state("ENDED")
        elif t == "transfer_result":
            if self.hold_task and not self.hold_task.done():
                self.hold_task.cancel()
            status = msg.get("status")
            if status == "invited":
                line = "मैंने हमारे सीनियर को इसी कॉल में जोड़ने के लिए रिंग किया है, कृपया थोड़ा इंतज़ार करें।"
                pcm = await asyncio.to_thread(self.res.synth_pcm, line)
                if pcm:
                    self.start_speaking_pcm(pcm, line)
                    await asyncio.sleep(len(pcm) / 32000.0 + 0.4)
                await self.set_state("BRIDGED")
            elif status == "bridged":
                # AI goes completely silent after merge
                await self.set_state("BRIDGED")
            else:
                # Do NOT hang up abruptly when client asked for senior — inform & stay in LISTENING
                fallback_msg = msg.get("message") or (
                    "हमारे सीनियर अभी दूसरी कॉल पर हैं, मैंने आपकी पूरी जानकारी उन्हें व्हाट्सएप पर भेज दी है — वे अभी आपको कॉल करेंगे। क्या मैं आपकी कोई और मदद कर सकती हूँ?"
                )
                pcm = await asyncio.to_thread(self.res.synth_pcm, fallback_msg)
                if pcm:
                    self.start_speaking_pcm(pcm, fallback_msg)
                else:
                    await self.set_state("LISTENING")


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
                    except Exception as e:
                        vlog(f"CONTROL_ERR ({session.call_id}): {e!r}")
        finally:
            session.closed = True
            if session.speak_task and not session.speak_task.done():
                session.speak_task.cancel()

    print(f"[voice] Listening on ws://{HOST}:{PORT}", flush=True)
    async with websockets.serve(handler, HOST, PORT, max_size=2**20):
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())

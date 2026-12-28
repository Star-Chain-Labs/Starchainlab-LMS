import json
import os
import statistics
import time
import urllib.request
import wave
import numpy as np

RESULTS = {
    "silero_vad": {},
    "piper_tts": {},
    "faster_whisper": {},
    "llm_no_ollama": {},
}

# 1. Silero VAD benchmark
try:
    import torch
    from silero_vad import load_silero_vad

    t0 = time.perf_counter()
    vad_model = load_silero_vad(onnx=True)
    load_ms = (time.perf_counter() - t0) * 1000

    # 32ms frame = 512 samples @ 16kHz
    frame = torch.zeros(512, dtype=torch.float32)
    times = []
    for _ in range(100):
        ts = time.perf_counter()
        _ = vad_model(frame, 16000).item()
        times.append((time.perf_counter() - ts) * 1000)

    times.sort()
    RESULTS["silero_vad"] = {
        "ok": True,
        "load_ms": round(load_ms, 1),
        "p50_frame_ms": round(statistics.median(times), 3),
        "p95_frame_ms": round(times[int(len(times) * 0.95)], 3),
    }
except Exception as e:
    RESULTS["silero_vad"] = {"ok": False, "error": str(e)}

# 2. Piper TTS benchmark (download small free en_US / hi_IN model into .cache-voice if missing)
os.makedirs(".cache-voice", exist_ok=True)
wav_path = os.path.join(".cache-voice", "bench_hinglish.wav")
voice_onnx = os.path.join(".cache-voice", "hi_IN-pratham-medium.onnx")
voice_json = os.path.join(".cache-voice", "hi_IN-pratham-medium.onnx.json")

try:
    from piper.voice import PiperVoice

    if not os.path.exists(voice_onnx):
        base_url = "https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/hi/hi_IN/pratham/medium"
        urllib.request.urlretrieve(f"{base_url}/hi_IN-pratham-medium.onnx", voice_onnx)
        urllib.request.urlretrieve(f"{base_url}/hi_IN-pratham-medium.onnx.json", voice_json)

    t0 = time.perf_counter()
    voice = PiperVoice.load(voice_onnx, config_path=voice_json)
    load_ms = (time.perf_counter() - t0) * 1000

    text = "नमस्ते, मैं एआई असिस्टेंट बोल रहा हूँ। आपको कौन सा प्लान चाहिए?"
    ts = time.perf_counter()
    first_chunk_ms = None
    audio_bytes = bytearray()
    sample_rate = 22050
    for chunk in voice.synthesize(text):
        if first_chunk_ms is None:
            first_chunk_ms = (time.perf_counter() - ts) * 1000
        sample_rate = chunk.sample_rate
        audio_bytes.extend(chunk.audio_int16_bytes)
    total_ms = (time.perf_counter() - ts) * 1000

    with wave.open(wav_path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(bytes(audio_bytes))

    audio_dur_ms = (len(audio_bytes) / 2 / sample_rate) * 1000
    RESULTS["piper_tts"] = {
        "ok": True,
        "voice": "hi_IN-pratham-medium",
        "load_ms": round(load_ms, 1),
        "first_audio_ms": round(first_chunk_ms or total_ms, 1),
        "total_synth_ms": round(total_ms, 1),
        "audio_duration_ms": round(audio_dur_ms, 1),
        "sample_rate": sample_rate,
    }
except Exception as e:
    RESULTS["piper_tts"] = {"ok": False, "error": str(e)}

# 3. faster-whisper CPU int8 benchmark on the synthesized WAV
try:
    from faster_whisper import WhisperModel

    for size in ("tiny", "base"):
        t0 = time.perf_counter()
        model = WhisperModel(size, device="cpu", compute_type="int8", cpu_threads=4)
        load_ms = (time.perf_counter() - t0) * 1000

        if os.path.exists(wav_path):
            with wave.open(wav_path, "rb") as wf:
                sr = wf.getframerate()
                raw_i16 = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16)
            audio_f32 = raw_i16.astype(np.float32) / 32768.0
            if sr != 16000:
                x_old = np.linspace(0, 1, len(audio_f32), endpoint=False)
                x_new = np.linspace(0, 1, int(len(audio_f32) * 16000 / sr), endpoint=False)
                audio_f32 = np.interp(x_new, x_old, audio_f32).astype(np.float32)
            ts = time.perf_counter()
            segments, info = model.transcribe(audio_f32, language="hi", vad_filter=False)
            transcript = " ".join(seg.text.strip() for seg in segments).strip()
            stt_ms = (time.perf_counter() - ts) * 1000
        else:
            transcript = ""
            stt_ms = 0

        RESULTS["faster_whisper"][size] = {
            "ok": True,
            "load_ms": round(load_ms, 1),
            "transcribe_ms": round(stt_ms, 1),
            "transcript": transcript,
        }
except Exception as e:
    RESULTS["faster_whisper"] = {"ok": False, "error": str(e)}

# 4. Check local LLM availability without Ollama
try:
    import llama_cpp  # noqa: F401
    RESULTS["llm_no_ollama"] = {"llama_cpp_installed": True}
except ImportError:
    RESULTS["llm_no_ollama"] = {
        "llama_cpp_installed": False,
        "note": "No Ollama per user preference; llama-cpp-python (in-process GGUF) is the free local alternative.",
    }

print(json.dumps(RESULTS, ensure_ascii=False, indent=2))

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';

const PYTHON_EXE = path.resolve('.venv-voice/Scripts/python.exe');
const VOICE_URL = 'ws://127.0.0.1:8095';

function readWavAs16kPcm(wavPath) {
  const buf = fs.readFileSync(wavPath);
  const sr = buf.readUInt32LE(24);
  let pos = 12;
  while (pos + 8 < buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const sz = buf.readUInt32LE(pos + 4);
    if (id === 'data') {
      const i16 = new Int16Array(buf.buffer, buf.byteOffset + pos + 8, Math.floor(sz / 2));
      if (sr === 16000) return Buffer.from(i16.buffer, i16.byteOffset, i16.byteLength);
      const nOut = Math.floor(i16.length * 16000 / sr);
      const out = new Int16Array(nOut);
      for (let i = 0; i < nOut; i++) {
        out[i] = i16[Math.min(i16.length - 1, Math.floor(i * sr / 16000))];
      }
      return Buffer.from(out.buffer);
    }
    pos += 8 + sz;
  }
  throw new Error('WAV data chunk not found');
}

function runPythonUnitSuite() {
  const pyCode = `
import json, sys
sys.path.insert(0, 'server')
from voice_service import LocalHinglishLLM, cap_reply_sentences

llm = LocalHinglishLLM()
sp = llm.build_system_prompt({'name': 'Vishal'}, {}, [])

cases = [
    ("end_1", "Call cut kar do", [], "END_CALL"),
    ("end_2", "call cut karo", [], "END_CALL"),
    ("end_3", "rakhta hoon", [], "END_CALL"),
    ("end_4", "band karo", [], "END_CALL"),
    ("end_5", "baad mein baat karte hain", [], "END_CALL"),
    ("end_6", "Theek hai, baad mein baat karte hain", [], "END_CALL"),
    ("end_7", "ok bye", [], "END_CALL"),
    ("end_8", "ab nahi", [], "END_CALL"),
    ("end_9", "phone rakh do", [], "END_CALL"),
    ("end_10", "नहीं", [{"role": "assistant", "content": "क्या मैं अभी इस बातचीत को यहीं समाप्त कर दूँ?"}], "END_CALL"),
    ("wait_1", "Ek minute", [], "WAIT_SILENT"),
    ("wait_2", "ruko", [], "WAIT_SILENT"),
    ("opt_1", "Call mat karo", [], "OPT_OUT"),
    ("demo_1", "Demo link bhejo", [], "CONTINUE"),
    ("screen_1", "Screen share karke dikhao", [], "CONTINUE"),
    ("nolink_1", "Mere paas koi link nahi hai", [], "CONTINUE"),
    ("xfer_1", "Senior se baat karao", [], "SEND_HANDOFF"),
    ("xfer_2", "Pricing aur discount batao", [], "COLLECT_PRICING_DETAILS"),
    ("senior_num", "Senior ka number batao", [], "SEND_HANDOFF"),
]

results = []
for cid, text, hist, exp_action in cases:
    out = llm.reply(text, hist, {'name': 'Vishal'}, sp, has_verified_link=False)
    ok = out.get('action') == exp_action
    if cid == "demo_1":
        ok = ok and ("लिंक नहीं है" in out.get('text', '')) and bool(out.get('commitment_note'))
    if cid == "screen_1":
        ok = ok and ("स्क्रीन शेयर नहीं हो सकता" in out.get('text', ''))
    if cid == "nolink_1":
        ok = ok and ("कोई बात नहीं" in out.get('text', ''))
    if exp_action == "END_CALL":
        ok = ok and ("धन्यवाद" in out.get('text', '')) and ("?" not in out.get('text', ''))
    results.append({
        "id": cid, "transcript": text, "intent": out.get("intent"),
        "action": out.get("action"), "reply": out.get("text"),
        "commitment": out.get("commitment_note", ""), "pass": ok
    })

# Case 19: Pre-TTS false-promise blocker
g1 = LocalHinglishLLM.enforce_truthful_reply("मैं अभी आपको स्क्रीन शेयर करके डेमो दिखा रहा हूँ और लिंक भेज दिया है।", "CONTINUE", False)
results.append({"id": "guard_1", "transcript": "(pre-TTS)", "intent": "guard", "action": g1["action"], "reply": g1["text"], "commitment": g1["commitment_note"], "pass": ("स्क्रीन शेयर नहीं हो सकता" in g1["text"])})

# Case 20: 2-sentence cap
capped = cap_reply_sentences("पहला वाक्य। दूसरा वाक्य। तीसरा वाक्य। चौथा वाक्य।")
results.append({"id": "cap_2sent", "transcript": "(4 sentences)", "intent": "cap", "action": "CONTINUE", "reply": capped, "commitment": "", "pass": capped.count("।") <= 2})

print(json.dumps(results, ensure_ascii=False))
`;
  return new Promise((resolve, reject) => {
    const p = spawn(PYTHON_EXE, ['-c', pyCode]);
    let out = '', err = '';
    p.stdout.on('data', d => (out += d));
    p.stderr.on('data', d => (err += d));
    p.on('close', code => {
      if (code !== 0) return reject(new Error(err || `exit ${code}`));
      resolve(JSON.parse(out.trim()));
    });
  });
}

async function runLiveBargeInTest() {
  const ws = new WebSocket(VOICE_URL);
  await new Promise((res, rej) => {
    ws.once('open', res);
    ws.once('error', rej);
  });

  const events = [];
  ws.on('message', (data, isBinary) => {
    if (!isBinary) {
      try { events.push({ ...JSON.parse(data.toString()), rxAt: Date.now() }); } catch {}
    }
  });

  ws.send(JSON.stringify({ type: 'session_start', call_id: 'test_barge_001', lead: { name: 'Vishal', phone: '8419073041' } }));
  ws.send(JSON.stringify({ type: 'call_state', state: 'connected' }));

  // Wait until SPEAKING state starts
  const tWait = Date.now();
  while (Date.now() - tWait < 5000) {
    if (events.some(e => e.type === 'state' && e.state === 'SPEAKING')) break;
    await new Promise(r => setTimeout(r, 30));
  }
  await new Promise(r => setTimeout(r, 180)); // past 120ms grace

  const speechPcm = readWavAs16kPcm('.cache-voice/bench_hinglish.wav');
  const frameBytes = 320 * 2; // 20ms at 16kHz
  const speechStartAt = Date.now();
  for (let off = 0; off < Math.min(speechPcm.length, frameBytes * 45); off += frameBytes) {
    ws.send(speechPcm.subarray(off, off + frameBytes));
    await new Promise(r => setTimeout(r, 20));
    if (events.some(e => e.type === 'flush')) break;
  }

  const flushEv = events.find(e => e.type === 'flush');
  const metricEv = events.find(e => e.type === 'metrics' && typeof e.barge_in_stop_ms === 'number');
  ws.send(JSON.stringify({ type: 'call_state', state: 'ended' }));
  ws.close();

  return {
    flushTriggered: Boolean(flushEv),
    bargeInLatencyFromSpeechStartMs: flushEv ? flushEv.rxAt - speechStartAt : null,
    bargeInStopMs: metricEv?.barge_in_stop_ms ?? null,
  };
}

async function main() {
  const unitResults = await runPythonUnitSuite();
  const failed = unitResults.filter(r => !r.pass);
  console.log(`\n=== 20-Case Behaviour & Guard Suite (${unitResults.length - failed.length}/${unitResults.length} passed) ===`);
  for (const r of unitResults) {
    console.log(`[${r.pass ? 'PASS' : 'FAIL'}] ${r.id} | intent=${r.intent} | action=${r.action} | reply=${r.reply}${r.commitment ? ` | commitment=${r.commitment}` : ''}`);
  }

  const barge = await runLiveBargeInTest();
  console.log('\n=== Live WS Barge-in Test ===');
  console.log(JSON.stringify(barge));

  if (failed.length > 0 || !barge.flushTriggered || (barge.bargeInStopMs ?? 999) > 300) {
    process.exit(1);
  }
}

main().catch(e => { console.error(e); process.exit(1); });

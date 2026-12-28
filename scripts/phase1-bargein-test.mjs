import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';

const VOICE_PORT = '8095';
const VOICE_URL = `ws://127.0.0.1:${VOICE_PORT}`;
const PYTHON_EXE = path.resolve('.venv-voice/Scripts/python.exe');

function readWavAs16kPcm(wavPath) {
  const buf = fs.readFileSync(wavPath);
  const sr = buf.readUInt32LE(24);
  // Find 'data' chunk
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
        const srcIdx = Math.min(i16.length - 1, Math.floor(i * sr / 16000));
        out[i] = i16[srcIdx];
      }
      return Buffer.from(out.buffer);
    }
    pos += 8 + sz;
  }
  throw new Error('WAV data chunk not found');
}

async function waitForVoiceServer(timeoutMs = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      await new Promise((res, rej) => {
        const ws = new WebSocket(VOICE_URL);
        ws.once('open', () => { ws.close(); res(); });
        ws.once('error', rej);
      });
      return;
    } catch {
      await new Promise(r => setTimeout(r, 400));
    }
  }
  throw new Error('Voice service did not start within timeout');
}

async function main() {
  const py = spawn(PYTHON_EXE, ['server/voice_service.py'], { stdio: ['ignore', 'pipe', 'pipe'] });
  py.stdout.on('data', d => process.stdout.write(`[py] ${d}`));
  py.stderr.on('data', d => process.stderr.write(`[py-err] ${d}`));

  try {
    await waitForVoiceServer();
    const speechPcm = readWavAs16kPcm('.cache-voice/bench_hinglish.wav');

    const ws = new WebSocket(VOICE_URL);
    await new Promise(res => ws.once('open', res));

    const events = [];
    let audioBytesFromAi = 0;
    let firstGreetingAt = 0;

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        if (!firstGreetingAt) firstGreetingAt = Date.now();
        audioBytesFromAi += data.length;
        return;
      }
      const ev = JSON.parse(data.toString());
      events.push(ev);
    });

    // 1. Start session -> connected -> Greeting starts
    ws.send(JSON.stringify({ type: 'session_start', call_id: 'phase1_test_001', lead: { phone: '8419073041' } }));
    const connectAt = Date.now();
    ws.send(JSON.stringify({ type: 'call_state', state: 'connected' }));

    // Wait for AI greeting to start streaming (~400ms)
    await new Promise(r => setTimeout(r, 450));
    const greetingStartMs = firstGreetingAt ? firstGreetingAt - connectAt : -1;

    // 2. Barge-in test: send 450ms of real client speech while AI is speaking greeting!
    const chunkBytes = 640; // 20ms @ 16kHz Int16
    const bargeInStart = Date.now();
    for (let off = 0; off < Math.min(speechPcm.length, chunkBytes * 24); off += chunkBytes) {
      ws.send(speechPcm.subarray(off, off + chunkBytes));
      await new Promise(r => setTimeout(r, 15));
    }

    // 3. Send 700ms of silence so end-of-turn triggers STT -> LLM -> Piper TTS
    const silenceChunk = Buffer.alloc(chunkBytes);
    for (let i = 0; i < 35; i++) {
      ws.send(silenceChunk);
      await new Promise(r => setTimeout(r, 15));
    }

    // Wait up to 4s for STT + LLM + TTS reply
    await new Promise(r => setTimeout(r, 3500));

    ws.send(JSON.stringify({ type: 'call_state', state: 'ended' }));
    await new Promise(r => setTimeout(r, 200));
    ws.close();

    const duckEv = events.find(e => e.type === 'duck' && e.gain < 1);
    const flushEv = events.find(e => e.type === 'flush');
    const interruptedEv = events.find(e => e.type === 'state' && e.state === 'INTERRUPTED');
    const transcriptClient = events.find(e => e.type === 'transcript' && e.role === 'client');
    const transcriptAi = events.filter(e => e.type === 'transcript' && e.role === 'ai');
    const metricsEvs = events.filter(e => e.type === 'metrics');

    const report = {
      greetingStartMs,
      audioBytesFromAi,
      duckTriggered: !!duckEv,
      flushTriggered: !!flushEv,
      interruptedStateSeen: !!interruptedEv,
      heardTextTrimmed: flushEv?.heard_text || '',
      clientTranscript: transcriptClient?.text || '',
      aiRepliesCount: transcriptAi.length,
      metrics: metricsEvs,
      pass: Boolean(firstGreetingAt && duckEv && flushEv && interruptedEv && transcriptAi.length >= 1),
    };
    console.log('\n=== PHASE 1 BARGE-IN TEST REPORT ===');
    console.log(JSON.stringify(report, null, 2));
    if (!report.pass) process.exitCode = 1;
  } finally {
    py.kill('SIGTERM');
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});

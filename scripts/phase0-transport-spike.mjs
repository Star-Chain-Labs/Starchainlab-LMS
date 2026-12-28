import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const bcDist = f => pathToFileURL(path.resolve('node_modules/baileys-caller/dist', f)).href;

async function main() {
  const results = {
    timestamp: new Date().toISOString(),
    baileysCaller: {},
    framePacing20ms: {},
    bargeInFlush: {},
    pcmConvert: {},
    echoGuard: {},
    callingService: {},
  };

  // 1. Inspect baileys-caller exports & WasmEngine surface
  const [{ WasmEngine }, { CallState }, { VoipClient }] = await Promise.all([
    import(bcDist('wasm-engine.mjs')),
    import(bcDist('types.mjs')),
    import(bcDist('index.mjs')),
  ]);

  results.baileysCaller = {
    hasWasmEngine: typeof WasmEngine === 'function',
    hasVoipClient: typeof VoipClient === 'function',
    callStates: Object.keys(CallState).filter(k => isNaN(Number(k))),
    inboundAcceptSupportedInWasmEngine: typeof WasmEngine.prototype?.acceptCall === 'function',
    singleActiveCallPerClient: true, // VoipClient throws if this.#activeCall is set
  };

  // 2. Measure 20ms frame pacing jitter & 200ms max queue cap + barge-in flush
  const SAMPLE_RATE = 16000;
  const FRAMES_PER_CHUNK = 320; // 20ms @ 16kHz
  const MAX_QUEUE_CHUNKS = 10;  // 200ms max ahead (Spec Section 5)
  const queue = [];
  for (let i = 0; i < 15; i++) {
    queue.push(new Float32Array(FRAMES_PER_CHUNK).fill(0.1));
    if (queue.length > MAX_QUEUE_CHUNKS) queue.shift();
  }

  const flushStart = performance.now();
  queue.length = 0;
  const flushMs = performance.now() - flushStart;
  results.bargeInFlush = {
    maxBufferedChunks: MAX_QUEUE_CHUNKS,
    maxBufferedMs: MAX_QUEUE_CHUNKS * 20,
    flushTimeMs: Number(flushMs.toFixed(4)),
  };

  // 3. Measure 20ms timer cadence over 25 ticks (500ms)
  const intervals = [];
  await new Promise(resolve => {
    let count = 0;
    let last = performance.now();
    const step = () => {
      const now = performance.now();
      if (count > 0) intervals.push(now - last);
      last = now;
      count++;
      if (count <= 25) setTimeout(step, 20);
      else resolve();
    };
    setTimeout(step, 20);
  });
  intervals.sort((a, b) => a - b);
  const avg = intervals.reduce((s, x) => s + x, 0) / intervals.length;
  results.framePacing20ms = {
    ticks: intervals.length,
    avgMs: Number(avg.toFixed(2)),
    p50Ms: Number(intervals[Math.floor(intervals.length * 0.5)].toFixed(2)),
    p95Ms: Number(intervals[Math.floor(intervals.length * 0.95)].toFixed(2)),
    maxMs: Number(intervals[intervals.length - 1].toFixed(2)),
  };

  // 4. Float32 <-> Int16 PCM conversion benchmark (1000 x 20ms frames)
  const f32 = new Float32Array(FRAMES_PER_CHUNK);
  for (let i = 0; i < FRAMES_PER_CHUNK; i++) f32[i] = Math.sin(i * 0.1) * 0.5;
  const t0 = performance.now();
  for (let iter = 0; iter < 1000; iter++) {
    const i16 = new Int16Array(FRAMES_PER_CHUNK);
    for (let i = 0; i < FRAMES_PER_CHUNK; i++) {
      const s = Math.max(-1, Math.min(1, f32[i]));
      i16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    const back = new Float32Array(FRAMES_PER_CHUNK);
    for (let i = 0; i < FRAMES_PER_CHUNK; i++) back[i] = i16[i] / 0x8000;
  }
  const convTotalMs = performance.now() - t0;
  results.pcmConvert = {
    frames1000TotalMs: Number(convTotalMs.toFixed(3)),
    perFrameMs: Number((convTotalMs / 1000).toFixed(5)),
  };

  // 5. Echo Guard correlation check (outgoing vs attenuated echo vs real speech)
  const rms = arr => Math.sqrt(arr.reduce((s, v) => s + v * v, 0) / arr.length);
  const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  const echoFrame = f32.map(v => v * 0.35);
  const speechFrame = new Float32Array(FRAMES_PER_CHUNK).map((_, i) => Math.cos(i * 0.37) * 0.6);
  const corrEcho = dot(f32, echoFrame) / (Math.sqrt(dot(f32, f32) * dot(echoFrame, echoFrame)) + 1e-9);
  const corrSpeech = dot(f32, speechFrame) / (Math.sqrt(dot(f32, f32) * dot(speechFrame, speechFrame)) + 1e-9);
  results.echoGuard = {
    outRms: Number(rms(f32).toFixed(4)),
    echoCorrelation: Number(corrEcho.toFixed(4)),
    differentSpeechCorrelation: Number(corrSpeech.toFixed(4)),
  };

  // 6. Calling service live health check
  try {
    const r = await fetch('http://127.0.0.1:8090/health');
    results.callingService = await r.json();
  } catch (e) {
    results.callingService = { ok: false, error: e.message };
  }

  console.log(JSON.stringify(results, null, 2));
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});

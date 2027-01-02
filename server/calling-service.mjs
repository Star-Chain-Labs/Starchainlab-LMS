import 'dotenv/config';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomBytes, createHmac } from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import WebSocket, { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import pkgWavefile from 'wavefile';
import ffmpegPath from 'ffmpeg-static';
import { PrismaClient } from '@prisma/client';

const { WaveFile } = pkgWavefile;
const execFileAsync = promisify(execFile);
const prisma = new PrismaClient();

// Ensure ffmpeg-static directory is on PATH so baileys-caller's AudioFeeder also finds ffmpeg if ever used
if (ffmpegPath) {
  const ffDir = path.dirname(ffmpegPath);
  if (!String(process.env.PATH || '').includes(ffDir)) {
    process.env.PATH = `${ffDir}${path.delimiter}${process.env.PATH || ''}`;
  }
}

const env = k => String(process.env[k] || '').trim();
const PORT = Number(env('CALLING_SERVICE_PORT') || env('PORT') || 8090);
const HOST = env('CALLING_SERVICE_HOST') || (env('PORT') && !env('CALLING_SERVICE_PORT') ? '0.0.0.0' : '127.0.0.1');
// AUTH_SECRET khud kabhi browser tak nahi jata, usse alag key banti hai
const SECRET = env('CALLING_SERVICE_SECRET') || createHmac('sha256', env('AUTH_SECRET') || 'dev-calling-secret').update('calling').digest('hex');
const wsTicket = callId => createHmac('sha256', SECRET).update(String(callId)).digest('hex');
const AUTH_DIR = path.resolve(env('CALLING_AUTH_DIR') || './data/calling-auth');
const REC_DIR = path.resolve(env('CALLING_RECORDINGS_DIR') || './data/calling-recordings');
const TMP_DIR = path.join(REC_DIR, 'tmp');
const COUNTRY_CODE = env('WHATSAPP_DEFAULT_COUNTRY_CODE') || '91';
const RATE_LIMIT_PER_MIN = Math.max(1, Number(env('CALLING_RATE_LIMIT_PER_MIN') || 5));
const SAME_NUM_COOLDOWN_MS = Math.max(5000, Number(env('CALLING_SAME_NUMBER_COOLDOWN_MS') || 15000));
const MAX_CALL_MS = Math.max(30000, Number(env('CALLING_MAX_DURATION_MS') || 1800000)); // 30 min max
const CONSENT_ENABLED = env('CALLING_CONSENT_ENABLED').toLowerCase() !== 'false';
const CONSENT_TEXT = env('CALLING_CONSENT_TEXT') || 'This call may be recorded for quality purposes.';

fs.mkdirSync(AUTH_DIR, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

// Async log: sync file write (khaas kar OneDrive folder me) audio loop ko rokta hai
let logStream = null;
const log = (msg, extra) => {
  const ts = new Date().toISOString();
  const line = extra !== undefined ? `[calling ${ts}] ${msg} ${typeof extra === 'string' ? extra : JSON.stringify(extra)}` : `[calling ${ts}] ${msg}`;
  console.log(line);
  try {
    if (!logStream) {
      fs.mkdirSync(REC_DIR, { recursive: true });
      logStream = fs.createWriteStream(path.join(REC_DIR, 'call-debug.log'), { flags: 'a' });
      logStream.on('error', () => { logStream = null; });
    }
    logStream.write(line + '\n');
  } catch {}
};

const last10 = s => String(s || '').replace(/\D/g, '').slice(-10);
const toBareJid = jid => {
  if (!jid) return jid;
  const at = jid.indexOf('@');
  if (at < 0) return jid;
  const user = jid.slice(0, at).split(':')[0];
  return `${user}@${jid.slice(at + 1)}`;
};

// Dynamic imports of baileys-caller internals (bypasses package.json exports restriction cleanly)
const bcDist = f => pathToFileURL(path.resolve('node_modules/baileys-caller/dist', f)).href;
let bcModules = null;
// WhatsApp engine me group invite hai par library ne expose nahi kiya; test flag on ho to method jodo
const GROUP_INVITE = env('CALLING_GROUP_INVITE') === '1';
function patchGroupInvite() {
  const file = path.resolve('node_modules/baileys-caller/dist/wasm-engine.mjs');
  const src = fs.readFileSync(file, 'utf8');
  if (src.includes('inviteToCall = ')) return;
  const marker = 'setMute = (muted) => {';
  if (!src.includes(marker)) throw new Error('baileys-caller version badal gaya, group invite patch nahi laga');
  fs.writeFileSync(file, src.replace(marker, `inviteToCall = (pnJid, lidJid, devices) => {
        this.#ensureInitialized();
        if (typeof this.#instance.inviteToCall !== 'function') throw new Error('inviteToCall not available in engine');
        const list = this.#makeStringList(devices);
        try { return this.#instance.inviteToCall(pnJid, lidJid, list); } finally { list?.delete?.(); }
    };
    ${marker}`));
}
async function inviteToActiveCall(s, phone) {
  const pnJid = `${COUNTRY_CODE}${last10(phone)}@s.whatsapp.net`;
  const lid = await s.signaling.resolveLid(pnJid);
  if (!lid) throw new Error('Senior ka WhatsApp LID nahi mila');
  const found = await s.signaling.discoverPeerDevices(lid);
  const devices = found.length ? found : [toBareJid(lid)];
  await s.signaling.ensureSessionsForPeers(devices);
  const rc = s.engine.inviteToCall(pnJid, lid, devices);
  log(`[${s.userId}] GROUP_INVITE sent to ${maskPhone(phone)} rc=${rc}`);
  if (typeof rc === 'number' && rc !== 0) throw new Error(`invite rejected rc=${rc}`);
}

async function loadBaileysCaller() {
  if (bcModules) return bcModules;
  if (GROUP_INVITE) try { patchGroupInvite(); } catch (e) { log(`Group invite patch failed: ${e.message}`); }
  const [{ WasmEngine }, { RelayRtcTransport }, { SignalingBridge }, { CallState }, baileys] = await Promise.all([
    import(bcDist('wasm-engine.mjs')),
    import(bcDist('relay-transport.mjs')),
    import(bcDist('signaling.mjs')),
    import(bcDist('types.mjs')),
    import('@whiskeysockets/baileys'),
  ]);
  bcModules = { WasmEngine, RelayRtcTransport, SignalingBridge, CallState, baileys };
  return bcModules;
}

const SHA256_LEN = 32;
function computeHkdf(key, salt, info, length) {
  const effectiveSalt = salt && salt.length > 0 ? Buffer.from(salt) : Buffer.alloc(SHA256_LEN, 0);
  const prk = createHmac('sha256', effectiveSalt).update(key).digest();
  const blocks = Math.ceil(length / SHA256_LEN);
  const okm = Buffer.alloc(blocks * SHA256_LEN);
  let prev = Buffer.alloc(0);
  for (let i = 1; i <= blocks; i += 1) {
    prev = createHmac('sha256', prk).update(prev).update(info).update(Buffer.from([i])).digest();
    prev.copy(okm, (i - 1) * SHA256_LEN);
  }
  return new Uint8Array(okm.buffer, okm.byteOffset, length);
}
function computeHmacSha256(data, key) {
  const res = createHmac('sha256', Buffer.from(key)).update(data).digest();
  return new Uint8Array(res.buffer, res.byteOffset, res.byteLength);
}
function isCallReceiptNode(node) {
  if (node?.tag !== 'receipt') return false;
  const child = Array.isArray(node.content) ? node.content[0] : null;
  return !!(child?.attrs?.['call-id'] || child?.attrs?.call_id);
}

// ---------- Consent Announcement PCM Cache (16kHz mono Float32) ----------
let consentPcmCache = null;
async function decodeAudioTo16kFloat32(filePath) {
  if (!ffmpegPath || !fs.existsSync(filePath)) return null;
  return new Promise(resolve => {
    const proc = spawn(ffmpegPath, [
      '-hide_banner', '-loglevel', 'error',
      '-i', filePath,
      '-f', 'f32le', '-ac', '1', '-ar', '16000', 'pipe:1',
    ]);
    const chunks = [];
    proc.stdout.on('data', c => chunks.push(c));
    proc.on('close', code => {
      if (code !== 0 || !chunks.length) return resolve(null);
      const buf = Buffer.concat(chunks);
      const count = Math.floor(buf.length / 4);
      const f32 = new Float32Array(count);
      for (let i = 0; i < count; i++) f32[i] = buf.readFloatLE(i * 4);
      resolve(f32);
    });
    proc.on('error', () => resolve(null));
  });
}

async function getConsentPcm() {
  if (!CONSENT_ENABLED) return null;
  if (consentPcmCache) return consentPcmCache;
  const customPath = env('CALLING_CONSENT_AUDIO_PATH');
  if (customPath && fs.existsSync(customPath)) {
    consentPcmCache = await decodeAudioTo16kFloat32(customPath);
    if (consentPcmCache) return consentPcmCache;
  }
  const cachedWav = path.join(TMP_DIR, 'consent_prompt.wav');
  if (fs.existsSync(cachedWav)) {
    consentPcmCache = await decodeAudioTo16kFloat32(cachedWav);
    if (consentPcmCache) return consentPcmCache;
  }
  // Generate spoken consent WAV on Windows via System.Speech if available, or Sarvam TTS if configured
  const sarvamKey = env('SARVAM_API_KEY');
  if (sarvamKey) {
    try {
      const r = await fetch('https://api.sarvam.ai/text-to-speech', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'api-subscription-key': sarvamKey },
        body: JSON.stringify({
          inputs: [CONSENT_TEXT],
          target_language_code: 'en-IN',
          speaker: 'anushka',
          model: 'bulbul:v2',
          speech_sample_rate: 16000,
        }),
      });
      const j = await r.json().catch(() => null);
      const b64 = j?.audios?.[0];
      if (b64) {
        fs.writeFileSync(cachedWav, Buffer.from(b64, 'base64'));
        consentPcmCache = await decodeAudioTo16kFloat32(cachedWav);
        if (consentPcmCache) return consentPcmCache;
      }
    } catch {}
  }
  if (process.platform === 'win32') {
    try {
      const safeTxt = CONSENT_TEXT.replace(/'/g, "''");
      const ps = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('${cachedWav.replace(/'/g, "''")}'); $s.Speak('${safeTxt}'); $s.Dispose()`;
      await execFileAsync('powershell', ['-NoProfile', '-Command', ps], { timeout: 10000 });
      if (fs.existsSync(cachedWav)) {
        consentPcmCache = await decodeAudioTo16kFloat32(cachedWav);
        if (consentPcmCache) return consentPcmCache;
      }
    } catch {}
  }
  return null;
}

// ---------- Google Drive Upload (/Lead Call Recordings/YYYY-MM/) ----------
let oauthDriveTok = { v: '', exp: 0 };
const driveUploadReady = () => !!(env('GOOGLE_OAUTH_CLIENT_ID') && env('GOOGLE_OAUTH_CLIENT_SECRET'));
async function getDriveRefreshToken() {
  try {
    const rows = await prisma.setting.findMany({ where: { key: { startsWith: 'gmail:' } } });
    for (const row of rows) {
      if (!row.value) continue;
      const p = JSON.parse(row.value);
      if (p?.refresh_token) return p.refresh_token;
    }
  } catch {}
  return env('GOOGLE_OAUTH_REFRESH_TOKEN');
}
async function getDriveToken() {
  if (oauthDriveTok.v && oauthDriveTok.exp > Date.now() + 60000) return oauthDriveTok.v;
  const refreshToken = await getDriveRefreshToken();
  if (!refreshToken) throw new Error('Google Drive OAuth refresh_token missing — reconnect Google in CRM');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env('GOOGLE_OAUTH_CLIENT_ID'),
      client_secret: env('GOOGLE_OAUTH_CLIENT_SECRET'),
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error('Google OAuth failed: ' + (j.error_description || r.status));
  oauthDriveTok = { v: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return j.access_token;
}

async function ensureDriveFolder(name, parentId) {
  const token = await getDriveToken();
  const safeName = name.replace(/'/g, "\\'");
  const parentFilter = parentId ? `'${parentId.replace(/'/g, '')}' in parents and ` : `'root' in parents and `;
  const q = `${parentFilter}mimeType='application/vnd.google-apps.folder' and name='${safeName}' and trashed=false`;
  const u = new URL('https://www.googleapis.com/drive/v3/files');
  u.searchParams.set('q', q);
  u.searchParams.set('fields', 'files(id,name)');
  u.searchParams.set('supportsAllDrives', 'true');
  u.searchParams.set('includeItemsFromAllDrives', 'true');
  const r = await fetch(u, { headers: { Authorization: `Bearer ${token}` } });
  const j = await r.json().catch(() => ({}));
  if (r.ok && j.files?.[0]?.id) return j.files[0].id;

  const cr = await fetch('https://www.googleapis.com/drive/v3/files?supportsAllDrives=true', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });
  const cj = await cr.json().catch(() => ({}));
  if (!cr.ok || !cj.id) throw new Error('Drive folder create failed: ' + (cj?.error?.message || cr.status));
  return cj.id;
}

async function uploadRecordingToDrive(mp3Path, fileName, monthStr) {
  if (!driveUploadReady()) throw new Error('Google Drive OAuth credentials missing');
  const rootParent = env('GOOGLE_DRIVE_FOLDER_ID') || '';
  const baseFolderId = await ensureDriveFolder('Lead Call Recordings', rootParent);
  const monthFolderId = await ensureDriveFolder(monthStr, baseFolderId);
  const token = await getDriveToken();
  const buf = fs.readFileSync(mp3Path);
  const fd = new FormData();
  fd.append('metadata', new Blob([JSON.stringify({ name: fileName, parents: [monthFolderId] })], { type: 'application/json' }));
  fd.append('file', new Blob([buf], { type: 'audio/mpeg' }), fileName);
  const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink&supportsAllDrives=true', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) throw new Error('Drive upload failed: ' + (j?.error?.message || r.status));
  return { id: j.id, url: j.webViewLink || `https://drive.google.com/file/d/${j.id}/view` };
}

// ---------- Recording & Mixing (Timestamp-synced stereo WAV -> MP3) ----------
class CallRecorder {
  constructor({ callId, leadName, phone, startedAt }) {
    this.callId = callId;
    this.leadName = String(leadName || 'Lead').replace(/[^a-z0-9_-]+/gi, '_').slice(0, 40) || 'Lead';
    this.phone = last10(phone) || String(phone || '').replace(/\D/g, '');
    this.startedAt = startedAt || new Date();
    this.recStartMs = Date.now();
    this.agentChunks = []; // { offsetSamples, pcm: Float32Array }
    this.leadChunks = [];
    this.totalSamples = 0;
    this.finalized = false;
  }

  pushAgent(pcm) {
    if (this.finalized || !pcm?.length) return;
    const offsetSamples = Math.max(0, Math.round(((Date.now() - this.recStartMs) / 1000) * 16000));
    this.agentChunks.push({ offsetSamples, pcm: new Float32Array(pcm) });
    this.totalSamples = Math.max(this.totalSamples, offsetSamples + pcm.length);
  }

  pushLead(pcm) {
    if (this.finalized || !pcm?.length) return;
    const offsetSamples = Math.max(0, Math.round(((Date.now() - this.recStartMs) / 1000) * 16000));
    this.leadChunks.push({ offsetSamples, pcm: new Float32Array(pcm) });
    this.totalSamples = Math.max(this.totalSamples, offsetSamples + pcm.length);
  }

  #buildInt16Track(chunks, length) {
    const out = new Int16Array(length);
    for (const { offsetSamples, pcm } of chunks) {
      const end = Math.min(length, offsetSamples + pcm.length);
      for (let i = offsetSamples, j = 0; i < end; i++, j++) {
        const s = Math.max(-1, Math.min(1, pcm[j]));
        out[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
      }
    }
    return out;
  }

  async finalize() {
    if (this.finalized) return null;
    this.finalized = true;
    if (!this.agentChunks.length && !this.leadChunks.length) return null;
    const length = Math.max(16000, this.totalSamples);
    const agentWavPath = path.join(TMP_DIR, `${this.callId}_agent.wav`);
    const leadWavPath = path.join(TMP_DIR, `${this.callId}_lead.wav`);

    const ist = new Date(this.startedAt.getTime() + 19800000);
    const monthStr = ist.toISOString().slice(0, 7); // YYYY-MM
    const stamp = ist.toISOString().slice(0, 16).replace('T', '_').replace(/:/g, '-'); // YYYY-MM-DD_HH-mm
    const mp3Name = `${this.leadName}_${this.phone}_${stamp}.mp3`;
    const mp3Path = path.join(REC_DIR, mp3Name);

    const wAgent = new WaveFile();
    wAgent.fromScratch(1, 16000, '16', this.#buildInt16Track(this.agentChunks, length));
    fs.writeFileSync(agentWavPath, wAgent.toBuffer());

    const wLead = new WaveFile();
    wLead.fromScratch(1, 16000, '16', this.#buildInt16Track(this.leadChunks, length));
    fs.writeFileSync(leadWavPath, wLead.toBuffer());

    // Merge into stereo MP3: Left = Agent, Right = Lead
    await execFileAsync(ffmpegPath, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-i', agentWavPath,
      '-i', leadWavPath,
      '-filter_complex', '[0:a][1:a]amerge=inputs=2[a]',
      '-map', '[a]', '-ac', '2', '-ar', '16000', '-b:a', '64k',
      mp3Path,
    ]);

    try { fs.unlinkSync(agentWavPath); } catch {}
    try { fs.unlinkSync(leadWavPath); } catch {}
    this.agentChunks = [];
    this.leadChunks = [];
    return { mp3Path, mp3Name, monthStr };
  }
}

// ---------- Per-User Session & Active Call State ----------
const userSessions = new Map(); // userId -> UserCallingSession
const callIdToUser = new Map(); // callId -> userId
const callWsClients = new Map(); // callId -> Set<WebSocket>

const safeUserId = uid => String(uid || 'default').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'default';

function getUserSession(rawUid) {
  const userId = safeUserId(rawUid);
  let s = userSessions.get(userId);
  if (!s) {
    const authDir = path.join(AUTH_DIR, userId);
    fs.mkdirSync(authDir, { recursive: true });
    s = {
      userId,
      authDir,
      sessionState: 'not_connected',
      connectedNumber: '',
      currentQrDataUrl: '',
      lastError: '',
      sock: null,
      engine: null,
      relay: null,
      signaling: null,
      activeCall: null,
      connectInProgress: false,
      sseClients: new Set(),
      recentCallTimes: [],
      lastCallToPhone: new Map(),
      capturePtr: 0,
      captureSampleRate: 16000,
      captureChannels: 1,
      captureFramesPerChunk: 320,
      uplinkTimer: null,
      uplinkQueue: [],
      uplinkRest: new Float32Array(0),
      reconnectTimer: null,
      reconnectDelay: 2000,
    };
    userSessions.set(userId, s);
  }
  return s;
}

function broadcastSession(s) {
  const payload = `data: ${JSON.stringify({ state: s.sessionState, connectedNumber: s.connectedNumber, qr: s.currentQrDataUrl, lastError: s.lastError })}\n\n`;
  for (const res of s.sseClients) {
    try { res.write(payload); } catch { s.sseClients.delete(res); }
  }
}

function setSessionState(s, nextState, extra = {}) {
  s.sessionState = nextState;
  if ('qr' in extra) s.currentQrDataUrl = extra.qr || '';
  if ('connectedNumber' in extra) s.connectedNumber = extra.connectedNumber || '';
  if ('lastError' in extra) s.lastError = extra.lastError || '';
  log(`[${s.userId}] Session state -> ${s.sessionState}`, { connectedNumber: s.connectedNumber, hasQr: !!s.currentQrDataUrl, lastError: s.lastError });
  broadcastSession(s);
}

function enqueueUplinkPcm(s, f32) {
  if (!f32?.length) return;
  const step = s.captureFramesPerChunk * s.captureChannels;
  const all = new Float32Array(s.uplinkRest.length + f32.length);
  all.set(s.uplinkRest); all.set(f32, s.uplinkRest.length);
  let i = 0;
  for (; i + step <= all.length; i += step) {
    s.uplinkQueue.push(all.slice(i, i + step));
    const maxQ = s.maxUplinkQueueChunks || 500;
    while (s.uplinkQueue.length > maxQ) s.uplinkQueue.shift();
  }
  s.uplinkRest = all.slice(i);
}

function flushUplinkQueue(s) {
  s.uplinkQueue = [];
  s.uplinkRest = new Float32Array(0);
  s.uplinkPrimed = false;
}

function startUplinkLoop(s) {
  if (s.uplinkTimer || !s.engine || !s.capturePtr) return;
  const step = s.captureFramesPerChunk * s.captureChannels;
  const intervalMs = (s.captureFramesPerChunk / s.captureSampleRate) * 1000;
  const intervalNs = BigInt(Math.round(intervalMs * 1e6));
  let nextNs = process.hrtime.bigint();
  let lastSendNs = 0n;
  let statFrames = 0;
  let statUnderruns = 0;
  let statGapSum = 0;
  let statGapMin = 9999;
  let statGapMax = 0;
  let lastStatAt = Date.now();
  s.uplinkPrimed = false;
  s.uplinkActiveSpeech = false;

  log(`[${s.userId}] Outgoing audio loop started: sampleRate=${s.captureSampleRate}Hz, frameSamples=${step}, intervalMs=${intervalMs}`);

  const sendOneFrame = (nowNs) => {
    // Small 60ms (3-frame) jitter buffer before starting a speech burst
    if (!s.uplinkPrimed && s.uplinkQueue.length > 0 && s.uplinkQueue.length < 3) {
      if (!s.uplinkBufferWaitAt) s.uplinkBufferWaitAt = Date.now();
      if (Date.now() - s.uplinkBufferWaitAt < 60) {
        try { s.engine.sendAudioData(new Float32Array(step), s.capturePtr); } catch {}
        return;
      }
    }
    s.uplinkBufferWaitAt = 0;
    if (s.uplinkQueue.length > 0) s.uplinkPrimed = true;

    let frame = s.uplinkQueue.shift();
    if (!frame) {
      if (s.uplinkPrimed) {
        if (s.uplinkActiveSpeech) {
          statUnderruns++;
        }
        s.uplinkPrimed = false;
      }
      frame = new Float32Array(step);
    } else {
      if (!s.uplinkFirstSentAt && s.activeCall?.mode === 'ai') {
        s.uplinkFirstSentAt = Date.now();
        log(`[${s.userId}] Greeting/AI first frame sent (${s.activeCall.callId}), queueLen=${s.uplinkQueue.length}`);
      }
      s.uplinkLastSentAt = Date.now();
    }

    const gain = typeof s.uplinkGain === 'number' ? s.uplinkGain : 1;
    if (gain !== 1 && frame.length) {
      const scaled = new Float32Array(frame.length);
      for (let i = 0; i < frame.length; i++) scaled[i] = frame[i] * gain;
      frame = scaled;
    }
    try { s.engine.sendAudioData(frame, s.capturePtr); } catch {}
    s.activeCall?.recorder?.pushAgent(frame);

    if (lastSendNs > 0n) {
      const gapMs = Number(nowNs - lastSendNs) / 1e6;
      statGapSum += gapMs;
      if (gapMs < statGapMin) statGapMin = gapMs;
      if (gapMs > statGapMax) statGapMax = gapMs;
    }
    lastSendNs = nowNs;
    statFrames++;
  };

  const tick = () => {
    if (!s.engine || !s.capturePtr || !s.activeCall) { s.uplinkTimer = null; return; }
    const nowNs = process.hrtime.bigint();
    if (nowNs >= nextNs) {
      if (nowNs - nextNs > intervalNs * 4n) nextNs = nowNs;
      sendOneFrame(nowNs);
      nextNs += intervalNs;
    }
    const nowMs = Date.now();
    if (nowMs - lastStatAt >= 2000 && statFrames > 0) {
      const avgGap = (statGapSum / statFrames).toFixed(2);
      log(`[${s.userId}] Outgoing stats (${s.activeCall.callId}): sr=${s.captureSampleRate} frame=${step} avgGap=${avgGap}ms min=${statGapMin.toFixed(1)}ms max=${statGapMax.toFixed(1)}ms queue=${s.uplinkQueue.length} underruns=${statUnderruns}`);
      statFrames = 0; statUnderruns = 0; statGapSum = 0; statGapMin = 9999; statGapMax = 0;
      lastStatAt = nowMs;
    }
    const remMs = Number(nextNs - process.hrtime.bigint()) / 1e6;
    if (remMs > 20) {
      s.uplinkTimer = setTimeout(tick, Math.max(1, Math.floor(remMs - 18)));
    } else {
      s.uplinkTimer = setImmediate(tick);
    }
  };
  s.uplinkTimer = setImmediate(tick);
}

function stopUplinkLoop(s) {
  if (s.uplinkTimer) { clearTimeout(s.uplinkTimer); clearImmediate(s.uplinkTimer); s.uplinkTimer = null; }
  s.uplinkQueue = [];
  s.uplinkRest = new Float32Array(0);
  s.uplinkPrimed = false;
  s.uplinkActiveSpeech = false;
  s.uplinkFirstSentAt = 0;
  s.uplinkLastSentAt = 0;
  if (s.engine && s.capturePtr) {
    try { s.engine.free(s.capturePtr); } catch {}
    s.capturePtr = 0;
  }
}

async function persistAndUploadRecording(callCtx) {
  const { dbId, callId, leadId, phone, startedAt, answeredAt, endedAt, endReason, recorder, transcriptLines, estCostUsd } = callCtx;
  const duration = answeredAt && endedAt ? Math.max(0, Math.round((endedAt.getTime() - answeredAt.getTime()) / 1000)) : 0;
  const status = answeredAt ? 'Connected' : (endReason === 'failed' ? 'Failed' : 'Not Answered');

  let recInfo = null;
  try {
    recInfo = await recorder?.finalize();
  } catch (e) {
    log(`Recorder finalize error (${callId}): ${e.message}`);
  }
  if (!answeredAt || duration <= 0) {
    if (recInfo?.mp3Path) { try { fs.unlinkSync(recInfo.mp3Path); } catch {} }
    recInfo = null;
  }

  const localRecUrl = recInfo?.mp3Name ? `/api/calling/recording/${encodeURIComponent(recInfo.mp3Name)}` : '';
  try {
    const transcriptText = Array.isArray(transcriptLines) && transcriptLines.length ? transcriptLines.join('\n') : '';
    const costNote = typeof estCostUsd === 'number' ? `AI est cost: $${estCostUsd}` : '';
    await prisma.call.update({
      where: { id: dbId },
      data: {
        status,
        endReason: endReason || 'ended',
        answeredAt,
        endedAt,
        duration,
        ...(localRecUrl ? { recordingUrl: localRecUrl } : {}),
        ...(transcriptText ? { transcript: transcriptText, summaryStatus: 'draft' } : {}),
        ...(costNote ? { note: costNote } : {}),
        u: BigInt(Date.now()),
      },
    });
    if (leadId) {
      const durStr = `${Math.floor(duration / 60)}m ${duration % 60}s`;
      await prisma.activity.create({
        data: {
          id: `wa_call_${callId}`,
          leadId,
          type: 'call',
          text: `WhatsApp Call (${status}, ${durStr}${endReason ? ` — ${endReason}` : ''})`,
          recordingUrl: localRecUrl,
          source: 'wa_calling',
          byName: 'WhatsApp Calling',
          at: startedAt,
          u: BigInt(Date.now()),
        },
      }).catch(() => {});
    }
  } catch (e) {
    log(`DB update error (${callId}): ${e.message}`);
  }

  if (!recInfo?.mp3Path) return;

  const uploadWithRetry = async (attempt = 0) => {
    const delays = [15000, 60000, 300000, 900000];
    try {
      const res = await uploadRecordingToDrive(recInfo.mp3Path, recInfo.mp3Name, recInfo.monthStr);
      await prisma.call.update({
        where: { id: dbId },
        data: { driveFileId: res.id, recordingUrl: res.url, u: BigInt(Date.now()) },
      });
      if (leadId) {
        await prisma.activity.update({
          where: { id: `wa_call_${callId}` },
          data: { recordingUrl: res.url, u: BigInt(Date.now()) },
        }).catch(() => {});
      }
      try { fs.unlinkSync(recInfo.mp3Path); } catch {}
      log(`Drive upload succeeded (${callId}): ${res.url}`);
    } catch (e) {
      log(`Drive upload failed (attempt ${attempt + 1}) for ${callId}: ${e.message}`);
      if (attempt < delays.length) {
        setTimeout(() => uploadWithRetry(attempt + 1), delays[attempt]);
      }
    }
  };
  uploadWithRetry(0);
}

function maskPhone(p) {
  const s = String(p || '').replace(/\D/g, '');
  if (s.length < 4) return '****';
  return `${s.slice(0, 2)}${'*'.repeat(Math.max(2, s.length - 4))}${s.slice(-2)}`;
}

function buildStructuredHandoff({ lead = {}, callCtx = {}, clientMessages = [], reason = '', callbackTime = '' }) {
  const phone = last10(callCtx.phone || lead?.phone || '');
  const rawName = String(lead?.name || '').trim();
  const name = (!rawName || /^new prospect$/i.test(rawName)) ? 'Name not given' : rawName;
  const stage = String(lead?.stage || 'New').trim() || 'New';
  const clientType = lead?.id && stage.toLowerCase() !== 'new' ? 'existing' : 'new';
  const msgs = (Array.isArray(clientMessages) ? clientMessages : []).map(m => String(m || '').trim()).filter(Boolean);
  const reqMsg = msgs.find(m => /ecommerce|e-commerce|ई-कॉमर्स|website|वेबसाइट|app|ऐप|crm|सीआरएम|erp|mlm|blockchain|marketing/i.test(m)) || msgs[0] || 'Not discussed';
  const qMsg = msgs.find(m => /price|pricing|rate|kitna|cost|प्राइस|रेट|कितना|सीनियर|नंबर/i.test(m)) || msgs[msgs.length - 1] || 'Not discussed';
  const featMsg = msgs.filter(m => /panel|पैनल|payment|पेमेंट|user|यूज़र|timeline|महीने|हफ्ते|दिन/i.test(m)).join('; ') || 'Not discussed';
  const cbTime = String(callbackTime || '').trim() || 'ASAP';
  const summaryLines = msgs.length
    ? `Client (${name}) asked about: ${reqMsg.slice(0, 110)}. Latest question: ${qMsg.slice(0, 110)}.`
    : `Client requested ${reason || 'senior callback'} during AI call.`;

  if (!phone || !summaryLines) {
    return { ok: false, error: 'Missing phone or summary for handoff' };
  }
  const text = [
    `Callback required: ${/price|pricing|senior|प्राइस|सीनियर/i.test(reason + ' ' + qMsg) ? 'HIGH' : 'NORMAL'}`,
    `Client: ${name}`,
    `Number: ${phone}`,
    `Type: ${clientType}, stage ${stage}`,
    `Asked for: ${reqMsg}`,
    `Question: ${qMsg}`,
    `Features / users / timeline: ${featMsg}`,
    `Callback time: ${cbTime}`,
    `Summary: ${summaryLines}`,
  ].join('\n');
  return { ok: true, phone, text };
}

async function getMergedAiVoiceConfig() {
  const [r1, r2] = await Promise.all([
    prisma.setting.findUnique({ where: { key: 'ai_voice_config' } }).catch(() => null),
    prisma.setting.findUnique({ where: { key: 'aiVoiceConfig' } }).catch(() => null),
  ]);
  const p = (row) => (row?.value ? (typeof row.value === 'string' ? JSON.parse(row.value) : row.value) : {});
  return { ...p(r2), ...p(r1) };
}

async function loadVoicePlaybookAndCatalog(leadId = '', currentSession = null) {
  try {
    const [pbRow, catRow, cfg, msgs] = await Promise.all([
      prisma.setting.findUnique({ where: { key: 'waAiPlaybook' } }).catch(() => null),
      prisma.setting.findUnique({ where: { key: 'businessCatalog' } }).catch(() => null),
      getMergedAiVoiceConfig(),
      leadId
        ? prisma.waMessage.findMany({
            where: { leadId },
            orderBy: { at: 'desc' },
            take: 10,
            select: { dir: true, text: true, at: true },
          }).catch(() => [])
        : Promise.resolve([]),
    ]);
    const pb = pbRow?.value ? (typeof pbRow.value === 'string' ? JSON.parse(pbRow.value) : pbRow.value) : null;
    const cat = catRow?.value ? (typeof catRow.value === 'string' ? JSON.parse(catRow.value) : catRow.value) : null;
    const recentChats = (msgs || []).reverse().map(m => ({ dir: m.dir, text: String(m.text || '').slice(0, 200) })).filter(m => m.text);
    const hasLegB = GROUP_INVITE || [...userSessions.values()].some(
      u => u !== currentSession && u.sessionState === 'connected' && !u.activeCall && u.engine && u.signaling
    );
    const escalation = {
      primary: String(cfg?.escalationNumber || process.env.ESCALATION_NUMBER || '').replace(/\D/g, '').slice(-10),
      backup: String(cfg?.backupEscalationNumber || '').replace(/\D/g, '').slice(-10),
      shareable: String(cfg?.shareableNumber || '').replace(/\D/g, '').slice(-10),
      seniorName: String(cfg?.seniorName || '').trim(),
      shareableHoursStart: String(cfg?.shareableHoursStart || '10:00'),
      shareableHoursEnd: String(cfg?.shareableHoursEnd || '20:00'),
      canLiveMerge: hasLegB,
    };
    return { pb, cat, recentChats, escalation };
  } catch {
    return { pb: null, cat: null, recentChats: [], escalation: { primary: '', backup: '', shareable: '', canLiveMerge: false } };
  }
}

function attachDirectVoiceService(s, callCtx, lead) {
  const voiceUrl = env('VOICE_SERVICE_WS_URL') || 'ws://127.0.0.1:8095';
  const voiceWs = new WebSocket(voiceUrl, { perMessageDeflate: false });
  callCtx.voiceWs = voiceWs;
  callCtx.voiceReady = false;
  callCtx.pendingVoiceMsgs = [];

  const sendVoiceJson = (obj) => {
    const raw = JSON.stringify(obj);
    if (voiceWs.readyState === WebSocket.OPEN && callCtx.voiceReady) {
      try { voiceWs.send(raw); } catch {}
    } else {
      callCtx.pendingVoiceMsgs.push(raw);
    }
  };
  callCtx.sendVoiceJson = sendVoiceJson;

  voiceWs.on('open', async () => {
    const { pb, cat, recentChats, escalation } = await loadVoicePlaybookAndCatalog(lead?.id || '', s);
    callCtx.voiceReady = true;
    try {
      voiceWs.send(JSON.stringify({
        type: 'session_start',
        call_id: callCtx.callId,
        lead: { id: lead?.id || '', name: lead?.name || '', phone: callCtx.phone, stage: lead?.stage || '' },
        playbook: pb,
        catalog: cat,
        recent_chats: recentChats,
        escalation,
        admin_brief_text: callCtx.adminBriefText || '',
      }));
      const queued = callCtx.pendingVoiceMsgs;
      for (const raw of queued) voiceWs.send(raw);
      callCtx.pendingVoiceMsgs = [];
      if (callCtx.status === 'connected' && !queued.some(r => r.includes('"call_state"'))) {
        voiceWs.send(JSON.stringify({ type: 'call_state', state: 'connected' }));
      }
    } catch {}
    log(`[${s.userId}] Direct voice WS connected for ${callCtx.callId}`);
  });

  voiceWs.on('message', (data, isBinary) => {
    if (!s.activeCall || s.activeCall.callId !== callCtx.callId || callCtx.ended) return;
    if (isBinary) {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
      const samples = Math.floor(buf.length / 2);
      if (!samples) return;
      const f32 = new Float32Array(samples);
      for (let i = 0; i < samples; i++) f32[i] = buf.readInt16LE(i * 2) / 32768;
      enqueueUplinkPcm(s, f32);
      return;
    }
    try {
      const msg = JSON.parse(data.toString());
      if (msg?.type === 'duck') {
        s.uplinkGain = Math.max(0, Math.min(1, Number(msg.gain ?? 1)));
      } else if (msg?.type === 'flush') {
        flushUplinkQueue(s);
      } else if (msg?.type === 'state') {
        s.uplinkActiveSpeech = msg.state === 'SPEAKING' || msg.state === 'GREETING';
        if (msg.state === 'LISTENING' && s.uplinkFirstSentAt && !s.uplinkGreetingEndLogged) {
          s.uplinkGreetingEndLogged = true;
          log(`[${s.userId}] Greeting last frame queued/done (${callCtx.callId}), queueRemaining=${s.uplinkQueue.length}`);
        }
      } else if (msg?.type === 'commitment') {
        const promised = String(msg.promised || '').trim();
        if (promised) {
          log(`[ai-voice ${callCtx.callId}] COMMITMENT (${msg.status || 'pending'}): ${promised}`);
          prisma.$runCommandRaw({
            insert: 'commitments',
            documents: [{
              call_id: callCtx.callId,
              lead_id: lead?.id || null,
              promised,
              tool_name: String(msg.tool_name || ''),
              tool_result: String(msg.blocked_reason || ''),
              status: String(msg.status || 'pending'),
              owner: 'team',
              created_at: new Date(),
              updated_at: new Date(),
            }],
          }).catch(() => {});
          if (lead?.id) {
            prisma.activity.create({
              data: {
                id: `wa_comm_${callCtx.callId}_${Date.now()}`,
                leadId: lead.id,
                userId: s.userId,
                type: 'task',
                text: `AI Call Follow-up Task: ${promised}`,
                u: BigInt(Date.now()),
              },
            }).catch(() => {});
          }
        }
      } else if (msg?.type === 'send_demo_link') {
        void (async () => {
          try {
            const pbRow = await prisma.setting.findUnique({ where: { key: 'waAiPlaybook' } }).catch(() => null);
            const pb = pbRow?.value ? (typeof pbRow.value === 'string' ? JSON.parse(pbRow.value) : pbRow.value) : {};
            const demos = Array.isArray(pb?.demoLinks) ? pb.demoLinks.filter(d => d?.url || d?.title) : [];
            if (!demos.length || !s.sock?.sendMessage) return;
            const q = String(msg.query || '').toLowerCase();
            const matched = demos.filter(d => q && (String(d.title || '').toLowerCase().includes(q) || q.includes(String(d.title || '').toLowerCase())));
            const toSend = (matched.length ? matched : demos).slice(0, 5);
            const text = [
              '*Demo Links & Login Details:*',
              ...toSend.map((d, i) =>
                `${i + 1}. *${d.title || 'Demo'}*\nLink: ${d.url || '-'}${d.username ? `\nID: ${d.username}` : ''}${d.password ? `\nPassword: ${d.password}` : ''}${d.notes ? `\nNote: ${d.notes}` : ''}`
              ),
            ].join('\n\n');
            const p10 = last10(callCtx.phone);
            if (p10.length === 10) {
              await s.sock.sendMessage(`${COUNTRY_CODE}${p10}@s.whatsapp.net`, { text });
              log(`[ai-voice ${callCtx.callId}] SENT_DEMO_LINK (${toSend.length} items) to ${p10}`);
            }
          } catch (e) {
            log(`[ai-voice ${callCtx.callId}] send_demo_link err: ${e.message}`);
          }
        })();
      } else if (msg?.type === 'schedule_callback') {
        void (async () => {
          try {
            const appUrl = (process.env.APP_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
            const cbRes = await fetch(`${appUrl}/api/ai-voice/schedule-callback`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-internal-secret': SECRET },
              body: JSON.stringify({
                callId: callCtx.callId,
                leadId: lead?.id || '',
                phone: callCtx.phone,
                clientName: lead?.name || '',
                requirement: msg.requirement || 'Project discussion',
                callbackTimeText: msg.callback_time || '',
                userId: s.userId,
              }),
            }).then(r => r.json()).catch(() => ({}));
            log(`[ai-voice ${callCtx.callId}] SCHEDULE_CALLBACK saved=${Boolean(cbRes?.calendarSaved)} date=${cbRes?.date || ''} time=${cbRes?.time || ''}`);

            const cfg = await getMergedAiVoiceConfig();
            const escNum = String(cfg?.escalationNumber || process.env.ESCALATION_NUMBER || '').replace(/\D/g, '').slice(-10);
            const backupNum = String(cfg?.backupEscalationNumber || '').replace(/\D/g, '').slice(-10);
            const clientP10 = last10(callCtx.phone);
            const adminTarget = (escNum && escNum !== clientP10) ? escNum : ((backupNum && backupNum !== clientP10) ? backupNum : '');
            if (adminTarget) {
              const reqShort = String(msg.requirement || 'प्रोजेक्ट').slice(0, 80);
              const whenStr = cbRes?.date && cbRes?.time ? `${cbRes.date} को ${cbRes.time} बजे` : (msg.callback_time || 'जल्द');
              callCtx.pendingAdminBrief = {
                phone: adminTarget,
                text: `नमस्ते! ${lead?.name || 'एक क्लाइंट'} जी से ${reqShort} के रिगार्डिंग बात हुई है। उन्हें ${whenStr} पर कॉलबैक चाहिए। पूरी जानकारी व्हाट्सएप पर भी भेज दी गई है। धन्यवाद!`,
              };
            }
          } catch (e) {
            log(`[ai-voice ${callCtx.callId}] schedule_callback error: ${e.message}`);
          }
        })();
      } else if (msg?.type === 'send_senior_number') {
        void (async () => {
          try {
            const cfg = await getMergedAiVoiceConfig();
            const sh = String(cfg?.shareableNumber || '').replace(/\D/g, '').slice(-10);
            const p10 = last10(callCtx.phone);
            if (sh.length === 10 && p10.length === 10 && s.sock?.sendMessage) {
              const label = cfg?.seniorName ? `${cfg.seniorName}: ` : 'Senior Contact: ';
              await s.sock.sendMessage(`${COUNTRY_CODE}${p10}@s.whatsapp.net`, { text: `${label}+91 ${sh}` });
              log(`[ai-voice ${callCtx.callId}] SENT_SENIOR_NUMBER to ${maskPhone(p10)}`);
            }
          } catch (e) {
            log(`[ai-voice ${callCtx.callId}] send_senior_number err: ${e.message}`);
          }
        })();
      } else if (msg?.type === 'send_handoff' || msg?.type === 'transfer_to_human') {
        const isDialTransfer = msg?.type === 'transfer_to_human';
        void (async () => {
          try {
            const cfg = await getMergedAiVoiceConfig();
            const escNum = String(cfg?.escalationNumber || process.env.ESCALATION_NUMBER || '').replace(/\D/g, '').slice(-10);
            const backupNum = String(cfg?.backupEscalationNumber || '').replace(/\D/g, '').slice(-10);
            const handoff = buildStructuredHandoff({
              lead,
              callCtx,
              clientMessages: msg.client_messages || (msg.brief ? [msg.brief] : []),
              reason: msg.reason || '',
              callbackTime: msg.callback_time || '',
            });
            if (!handoff.ok) {
              log(`[ai-voice ${callCtx.callId}] HANDOFF_BLOCKED: ${handoff.error}`);
              return;
            }
            log(`[ai-voice ${callCtx.callId}] ${isDialTransfer ? 'TRANSFER_TO_HUMAN' : 'HANDOFF_MSG'} primary=${maskPhone(escNum)} backup=${maskPhone(backupNum)} client=${maskPhone(handoff.phone)}`);

            if (!callCtx.transferBriefSent) {
              callCtx.transferBriefSent = true;
              const clientP10 = last10(callCtx.phone);
              if (escNum && escNum !== clientP10 && s.sock?.sendMessage) {
                await s.sock.sendMessage(`91${escNum}@s.whatsapp.net`, { text: handoff.text }).catch(() => {});
              }
              if (backupNum && backupNum !== escNum && backupNum !== clientP10 && s.sock?.sendMessage) {
                await s.sock.sendMessage(`91${backupNum}@s.whatsapp.net`, { text: handoff.text }).catch(() => {});
              }
            }

            if (lead?.id) {
              await prisma.lead.update({
                where: { id: lead.id },
                data: { transferredTo: escNum || backupNum || 'senior', aiCallStatus: 'transferred', u: BigInt(Date.now()) },
              }).catch(() => {});
            }
            await prisma.call.updateMany({
              where: { callyzerId: `wac_${callCtx.callId}` },
              data: { transferAgreed: true, transferredTo: escNum || backupNum || 'senior', u: BigInt(Date.now()) },
            }).catch(() => {});

            if (!isDialTransfer) return;

            // Same call me senior ko add karo (WhatsApp group call); fail ho to neeche wala tareeka
            if (GROUP_INVITE && !callCtx.ended) {
              for (const target of [...new Set([escNum, backupNum])].filter(n => n && n !== last10(callCtx.phone))) {
                try {
                  await inviteToActiveCall(s, target);
                  callCtx.sendVoiceJson({ type: 'transfer_result', status: 'invited', escalationNumber: target });
                  return;
                } catch (e) { log(`[ai-voice ${callCtx.callId}] GROUP_INVITE failed: ${e.message}`); }
              }
            }

            // Try placing Leg B call via another connected WhatsApp session (primary -> backup)
            const legBSession = [...userSessions.values()].find(
              u => u !== s && u.sessionState === 'connected' && !u.activeCall && u.engine && u.signaling
            );
            const tryDialLegB = async (targetPhone) => {
              if (!legBSession || !targetPhone || callCtx.ended) return false;
              try {
                const legB = await placeCall({ userId: legBSession.userId, phone: targetPhone, mode: 'manual' });
                log(`[ai-voice ${callCtx.callId}] Leg B dialing ${maskPhone(targetPhone)} (callId=${legB.callId})`);
                const started = Date.now();
                while (!callCtx.ended && Date.now() - started < 25000) {
                  const act = legBSession.activeCall;
                  if (!act || act.ended) return false;
                  if (act.status === 'connected') {
                    try {
                      const sarvamKey = env('SARVAM_API_KEY');
                      const briefSpeech = `नमस्ते! लाइन पर क्लाइंट ${lead?.name || 'कस्टमर'} हैं। मैं कॉल मर्ज कर रही हूँ।`;
                      if (sarvamKey) {
                        const r = await fetch('https://api.sarvam.ai/text-to-speech', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json', 'api-subscription-key': sarvamKey },
                          body: JSON.stringify({ inputs: [briefSpeech], target_language_code: 'hi-IN', speaker: env('SARVAM_TTS_SPEAKER') || 'priya', model: env('SARVAM_TTS_MODEL') || 'bulbul:v3' }),
                        });
                        if (r.ok) {
                          const j = await r.json();
                          const b64 = j?.audios?.[0];
                          if (b64) {
                            const wavPath = path.join(TMP_DIR, `brief_${callCtx.callId}.wav`);
                            fs.writeFileSync(wavPath, Buffer.from(b64, 'base64'));
                            const f32 = await decodeAudioTo16kFloat32(wavPath);
                            if (f32?.length) {
                              enqueueUplinkPcm(legBSession, f32);
                              await new Promise(res => setTimeout(res, Math.min(6000, Math.round((f32.length / 16000) * 1000) + 400)));
                            }
                          }
                        }
                      }
                    } catch {}
                    flushUplinkQueue(s);
                    callCtx.bridgedTo = legBSession;
                    legBSession.activeCall.bridgedTo = s;
                    log(`[ai-voice ${callCtx.callId}] BRIDGED Leg A (${maskPhone(callCtx.phone)}) <-> Leg B (${maskPhone(targetPhone)})`);
                    return true;
                  }
                  await new Promise(r => setTimeout(r, 250));
                }
                if (legBSession.activeCall) finalizeActiveCall(legBSession, 'transfer_ring_timeout');
                return false;
              } catch (e) {
                log(`[ai-voice ${callCtx.callId}] Leg B dial failed for ${maskPhone(targetPhone)}: ${e.message}`);
                return false;
              }
            };

            let bridged = false;
            let connectedTarget = '';
            if (legBSession) {
              if (escNum && await tryDialLegB(escNum)) {
                bridged = true;
                connectedTarget = escNum;
              } else if (backupNum && backupNum !== escNum && await tryDialLegB(backupNum)) {
                bridged = true;
                connectedTarget = backupNum;
              }
            }

            if (bridged && !callCtx.ended && callCtx.voiceWs?.readyState === WebSocket.OPEN) {
              callCtx.sendVoiceJson({ type: 'transfer_result', status: 'bridged', escalationNumber: connectedTarget });
            } else if (!callCtx.ended && callCtx.voiceWs?.readyState === WebSocket.OPEN) {
              callCtx.sendVoiceJson({
                type: 'transfer_result',
                status: 'fallback_whatsapp',
                message: 'अभी उनसे कनेक्ट नहीं हो पाया। आपको किस समय कॉलबैक चाहिए?',
              });
            }
          } catch (e) {
            log(`[ai-voice ${callCtx.callId}] transfer error: ${e.message}`);
          }
        })();
      } else if (msg?.type === 'end_call') {
        if (msg.reason === 'opt_out' && lead?.id) {
          prisma.lead.update({
            where: { id: lead.id },
            data: { doNotCall: true, u: BigInt(Date.now()) },
          }).catch(() => {});
        }
        log(`[ai-voice ${callCtx.callId}] END_CALL reason=${msg.reason || 'ai_ended'} intent=${msg.intent || ''}`);
        finalizeActiveCall(s, msg.reason || 'ai_ended');
      } else if (msg?.type === 'metrics') {
        if (typeof msg.est_cost_usd === 'number') {
          callCtx.estCostUsd = msg.est_cost_usd;
          log(`[ai-voice ${callCtx.callId}] METRICS engine=${msg.engine || 'sarvam_cascade'} stt_ms=${msg.stt_ms} llm_ms=${msg.llm_ms} tts_ms=${msg.tts_first_audio_ms} cost=$${msg.est_cost_usd}`);
        }
      } else if (msg?.type === 'transcript') {
        if (!Array.isArray(callCtx.transcriptLines)) callCtx.transcriptLines = [];
        callCtx.transcriptLines.push(`${msg.role === 'client' ? 'Client' : 'AI'}: ${msg.text}`);
        log(`[ai-voice ${callCtx.callId}] ${msg.role}: ${msg.text}${msg.intent ? ` [intent=${msg.intent}]` : ''}`);
      }
    } catch {}
  });

  voiceWs.on('error', (err) => {
    log(`[${s.userId}] Direct voice WS error (${callCtx.callId}): ${err.message}`);
    if (err.code === 'ECONNREFUSED') log('AI CHUP RAHEGA: voice service band hai. Chalayein: python server/voice_service.py');
    if (s.activeCall?.callId === callCtx.callId && !callCtx.ended) {
      finalizeActiveCall(s, 'voice_service_error');
    }
  });

  voiceWs.on('close', () => {
    if (s.activeCall?.callId === callCtx.callId && !callCtx.ended) {
      log(`[${s.userId}] Direct voice WS closed unexpectedly (${callCtx.callId}) — ending call`);
      finalizeActiveCall(s, 'voice_service_closed');
    }
  });
}

function checkVoiceServiceAlive(timeoutMs = 1500) {
  const voiceUrl = env('VOICE_SERVICE_WS_URL') || 'ws://127.0.0.1:8095';
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    try {
      const ws = new WebSocket(voiceUrl, { perMessageDeflate: false });
      const timer = setTimeout(() => { try { ws.terminate(); } catch {} done(false); }, timeoutMs);
      ws.once('open', () => { clearTimeout(timer); try { ws.close(); } catch {} done(true); });
      ws.once('error', () => { clearTimeout(timer); done(false); });
    } catch {
      done(false);
    }
  });
}

function releaseAiCallLock(phone) {
  const p10 = last10(phone);
  const url = env('UPSTASH_REDIS_REST_URL');
  const tok = env('UPSTASH_REDIS_REST_TOKEN');
  if (!p10 || !url || !tok) return;
  void fetch(`${url.replace(/\/+$/, '')}/del/ai_call:active:${p10}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
  }).catch(() => {});
}

function finalizeActiveCall(s, reason = 'ended') {
  if (!s?.activeCall || s.activeCall.ended) return;
  const ctx = s.activeCall;
  ctx.ended = true;
  ctx.endedAt = new Date();
  ctx.endReason = reason;
  releaseAiCallLock(ctx.phone);
  if (ctx.maxTimer) clearTimeout(ctx.maxTimer);
  if (ctx.voiceWs) {
    try { ctx.voiceWs.send(JSON.stringify({ type: 'call_state', state: 'ended' })); } catch {}
    try { ctx.voiceWs.close(); } catch {}
    ctx.voiceWs = null;
  }
  stopUplinkLoop(s);
  try { s.engine?.endCall(0, true); } catch {}
  try { s.relay?.closeAll?.(); } catch {}
  callIdToUser.delete(ctx.callId);
  s.activeCall = null;
  log(`[${s.userId}] Call ended (${ctx.callId}): ${reason}`);
  // Merge wali call: ek taraf kate to doosri bhi band karo
  if (ctx.bridgedTo?.activeCall?.bridgedTo === s) finalizeActiveCall(ctx.bridgedTo, 'bridge_partner_ended');

  const wsSet = callWsClients.get(ctx.callId);
  if (wsSet) {
    for (const ws of wsSet) {
      try { ws.send(JSON.stringify({ type: 'call_state', state: 'ended', reason })); ws.close(); } catch {}
    }
    callWsClients.delete(ctx.callId);
  }
  void persistAndUploadRecording(ctx);

  // If a callback was scheduled for a client and Senior/Admin needs a voice briefing call, dial Admin once line is free
  if (ctx.pendingAdminBrief?.phone && ctx.pendingAdminBrief?.text) {
    const briefTarget = ctx.pendingAdminBrief;
    setTimeout(() => {
      if (s.sessionState === 'connected' && !s.activeCall) {
        log(`[${s.userId}] Placing post-call Admin briefing call to ${maskPhone(briefTarget.phone)}`);
        void placeCall({
          userId: s.userId,
          phone: briefTarget.phone,
          mode: 'ai',
          adminBriefText: briefTarget.text,
        }).catch((e) => log(`[${s.userId}] Admin briefing call failed: ${e.message}`));
      }
    }, 2500);
  }
}

function teardownVoip(s) {
  try { s.relay?.closeAll?.(); } catch {}
  try { s.engine?.destroy?.(); } catch {}
  s.engine = null; s.relay = null; s.signaling = null; s.capturePtr = 0;
}

function scheduleReconnect(s) {
  if (s.reconnectTimer) return;
  log(`[${s.userId}] Reconnecting in ${s.reconnectDelay / 1000}s`);
  s.reconnectTimer = setTimeout(() => { s.reconnectTimer = null; void startCallingSession(s.userId); }, s.reconnectDelay);
  s.reconnectDelay = Math.min(s.reconnectDelay * 2, 120000);
}

const clearAuth = s => {
  try { fs.rmSync(s.authDir, { recursive: true, force: true }); } catch {}
  fs.mkdirSync(s.authDir, { recursive: true });
};
const savedLogin = authDir => {
  try { return !!JSON.parse(fs.readFileSync(path.join(authDir, 'creds.json'), 'utf8')).me?.id; } catch { return false; }
};

async function startCallingSession(rawUid) {
  const s = getUserSession(rawUid);
  if (s.sessionState === 'connected' || s.connectInProgress) return;
  teardownVoip(s);
  s.connectInProgress = true;
  setSessionState(s, 'waiting_qr', { qr: '', lastError: '' });

  try {
    const { WasmEngine, RelayRtcTransport, SignalingBridge, CallState, baileys } = await loadBaileysCaller();
    const { useMultiFileAuthState, default: makeWASocket, DisconnectReason } = baileys;
    const makeSocket = makeWASocket ?? baileys.makeWASocket ?? baileys;
    const { state, saveCreds } = await useMultiFileAuthState(s.authDir);

    const silentLogger = {
      level: 'silent',
      child: () => silentLogger,
      trace: () => {}, debug: () => {}, info: () => {}, warn: () => {}, error: () => {}, fatal: () => {},
    };

    let opened = false;
    let retries = 0;

    const connectSocket = () => {
      s.sock = makeSocket({ auth: state, emitOwnEvents: true, logger: silentLogger });
      s.sock.ev.on('creds.update', saveCreds);

      s.sock.ev.on('connection.update', async (update) => {
        if (update.qr) {
          try {
            const qrDataUrl = await QRCode.toDataURL(update.qr, { width: 280, margin: 1 });
            setSessionState(s, 'waiting_qr', { qr: qrDataUrl, lastError: '' });
          } catch (e) {
            log(`[${s.userId}] QR encode error:`, e.message);
          }
        }
        if (update.connection === 'open') {
          opened = true;
          s.connectInProgress = false;
          s.reconnectDelay = 2000;
          const num = last10(toBareJid(s.sock.authState.creds.me?.id || '').split('@')[0] || '');
          try {
            s.signaling = new SignalingBridge({ sock: s.sock });
            await s.signaling.init();
            s.relay = new RelayRtcTransport({
              onTransportMessage: (data, ip, port) => s.engine?.handleOnTransportMessage(data, ip, port),
              onIceRtt: (rttMs, ip, port) => s.engine?.updateIceRtt(rttMs, ip, port),
            });
            s.engine = new WasmEngine({
              callbacks: {
                onSignalingXmpp: (peerJid, callId, xmlPayload) => s.signaling.sendSignaling(peerJid, callId, xmlPayload),
                onCallEvent: (eventType, eventData) => {
                  if (eventType === 16 && eventData) {
                    try {
                      const parsed = JSON.parse(eventData);
                      const info = parsed.call_info ?? parsed.callInfo ?? {};
                      const st = Number(info.call_state ?? info.callState ?? 0);
                      const evCid = String(info.call_id ?? info.callId ?? '');
                      if (evCid && s.activeCall && evCid !== s.activeCall.callId) return;
                      if (st === CallState.PreacceptReceived && s.activeCall) {
                        s.activeCall.status = 'ringing';
                        log(`[${s.userId}] STATE: ringing (${s.activeCall.callId})`);
                        const wsSet = callWsClients.get(s.activeCall.callId);
                        if (wsSet) for (const ws of wsSet) try { ws.send(JSON.stringify({ type: 'call_state', state: 'ringing' })); } catch {}
                      } else if (st === CallState.Active && s.activeCall) {
                        s.activeCall.status = 'connected';
                        if (!s.activeCall.answeredAt) s.activeCall.answeredAt = new Date();
                        log(`[${s.userId}] STATE: accepted / CallState.Active (${s.activeCall.callId})`);
                        if (!s.uplinkTimer && s.engine) {
                          if (!s.capturePtr) s.capturePtr = s.engine.malloc(s.captureFramesPerChunk * s.captureChannels * Float32Array.BYTES_PER_ELEMENT);
                          startUplinkLoop(s);
                        }
                        const wsSet = callWsClients.get(s.activeCall.callId);
                        if (wsSet) for (const ws of wsSet) try { ws.send(JSON.stringify({ type: 'call_state', state: 'connected' })); } catch {}
                        if (s.activeCall.mode === 'ai') {
                          if ((s.activeCall.captureStarted || s.activeCall.inFramesTotal > 0) && !s.activeCall.mediaConnectedSent) {
                            s.activeCall.mediaConnectedSent = true;
                            log(`[${s.userId}] STATE: media_connected (${s.activeCall.callId})`);
                            s.activeCall.sendVoiceJson?.({ type: 'call_state', state: 'connected' });
                          }
                        } else {
                          void getConsentPcm().then(pcm => { if (pcm && s.activeCall) enqueueUplinkPcm(s, pcm); });
                        }
                      } else if (st === CallState.Ending && s.activeCall) {
                        finalizeActiveCall(s, 'ended');
                      } else if (st === CallState.Idle && s.activeCall && (s.activeCall.status !== 'calling' || Date.now() - s.activeCall.startedAt.getTime() > 2500)) {
                        finalizeActiveCall(s, 'ended');
                      }
                    } catch {}
                  } else if (eventType === 156 && eventData) {
                    try { s.relay?.updateRelayList(JSON.parse(eventData)); } catch {}
                  } else if (eventType === 2 && s.activeCall) {
                    log(`[${s.userId}] Call eventType=2 (remote_end) for ${s.activeCall.callId}`, eventData ? String(eventData).slice(0, 180) : '');
                    finalizeActiveCall(s, 'remote_end');
                  }
                },
                sendDataToRelay: (data, ip, port) => s.relay?.send(data, ip, port),
                onAudioCaptureInit: (cfg) => {
                  if (!s.engine) return;
                  s.captureSampleRate = cfg.sampleRate || 16000;
                  s.captureChannels = cfg.channels || 1;
                  s.captureFramesPerChunk = cfg.framesPerChunk || 320;
                  if (s.capturePtr) { try { s.engine.free(s.capturePtr); } catch {} s.capturePtr = 0; }
                  s.capturePtr = s.engine.malloc(s.captureFramesPerChunk * s.captureChannels * Float32Array.BYTES_PER_ELEMENT);
                  if (s.activeCall && !s.uplinkTimer) startUplinkLoop(s);
                },
                onAudioCaptureStart: () => {
                  if (s.engine && !s.capturePtr) {
                    s.capturePtr = s.engine.malloc(s.captureFramesPerChunk * s.captureChannels * Float32Array.BYTES_PER_ELEMENT);
                  }
                  if (s.activeCall) {
                    s.activeCall.captureStarted = true;
                    log(`[${s.userId}] AudioCaptureStart (${s.activeCall.callId}) sr=${s.captureSampleRate}`);
                    if (s.activeCall.mode === 'ai' && s.activeCall.status === 'connected' && !s.activeCall.mediaConnectedSent) {
                      s.activeCall.mediaConnectedSent = true;
                      log(`[${s.userId}] STATE: media_connected (${s.activeCall.callId})`);
                      s.activeCall.sendVoiceJson?.({ type: 'call_state', state: 'connected' });
                    }
                  }
                  startUplinkLoop(s);
                },
                onAudioCaptureStop: () => stopUplinkLoop(s),
                onAudioPlaybackData: (pcm) => {
                  if (!s.activeCall || !pcm?.length) return;
                  s.activeCall.recorder?.pushLead(pcm);
                  if (s.activeCall.bridgedTo?.activeCall && !s.activeCall.bridgedTo.activeCall.ended) {
                    enqueueUplinkPcm(s.activeCall.bridgedTo, pcm);
                  }
                  s.activeCall.inFramesTotal = (s.activeCall.inFramesTotal || 0) + 1;
                  if (s.activeCall.mode === 'ai' && s.activeCall.status === 'connected' && !s.activeCall.mediaConnectedSent) {
                    s.activeCall.mediaConnectedSent = true;
                    log(`[${s.userId}] STATE: media_connected via first playback (${s.activeCall.callId})`);
                    s.activeCall.sendVoiceJson?.({ type: 'call_state', state: 'connected' });
                  }
                  let sq = 0;
                  for (let i = 0; i < pcm.length; i++) sq += pcm[i] * pcm[i];
                  const rms = Math.sqrt(sq / pcm.length);
                  s.activeCall.inStatsFrames = (s.activeCall.inStatsFrames || 0) + 1;
                  s.activeCall.inStatsRmsSum = (s.activeCall.inStatsRmsSum || 0) + rms;
                  const nowIn = Date.now();
                  if (!s.activeCall.inStatsAt) s.activeCall.inStatsAt = nowIn;
                  if (nowIn - s.activeCall.inStatsAt >= 2000) {
                    const sec = (nowIn - s.activeCall.inStatsAt) / 1000;
                    const fps = (s.activeCall.inStatsFrames / sec).toFixed(1);
                    const avgRms = (s.activeCall.inStatsRmsSum / s.activeCall.inStatsFrames).toFixed(4);
                    log(`[${s.userId}] Incoming stats (${s.activeCall.callId}): fps=${fps} frameSamples=${pcm.length} avgRMS=${avgRms}`);
                    s.activeCall.inStatsFrames = 0;
                    s.activeCall.inStatsRmsSum = 0;
                    s.activeCall.inStatsAt = nowIn;
                  }
                  const wsSet = callWsClients.get(s.activeCall.callId);
                  const vWs = s.activeCall.mode === 'ai' && s.activeCall.voiceWs?.readyState === WebSocket.OPEN ? s.activeCall.voiceWs : null;
                  if (!wsSet?.size && !vWs) return;
                  const i16 = new Int16Array(pcm.length);
                  for (let i = 0; i < pcm.length; i++) {
                    const smp = Math.max(-1, Math.min(1, pcm[i]));
                    i16[i] = smp < 0 ? Math.round(smp * 32768) : Math.round(smp * 32767);
                  }
                  const buf = Buffer.from(i16.buffer);
                  if (vWs) { try { vWs.send(buf); } catch {} }
                  if (wsSet) {
                    for (const ws of wsSet) {
                      if (ws.readyState === WebSocket.OPEN) try { ws.send(buf); } catch {}
                    }
                  }
                },
                cryptoHkdf: computeHkdf,
                hmacSha256: computeHmacSha256,
              },
            });
            await s.engine.initialize();
            s.signaling.attachEngine(s.engine);
            const selfPnJid = s.sock.authState.creds.me?.id;
            const selfLidJid = s.sock.authState.creds.me?.lid;
            s.engine.initVoipStack(selfPnJid, toBareJid(selfPnJid), selfLidJid);
            await s.engine.waitForVoipStackReady();
            try { s.engine.updateNetworkMedium(2, 0); } catch {}
            const callLidPnMap = new Map();
            s.sock.ev.on('call', async calls => {
              for (const c of calls || []) {
                const cid = String(c?.id || '').trim();
                const rawFrom = String(c?.from || c?.chatId || '').trim();
                let resolvedJid = rawFrom;
                if (rawFrom.endsWith('@lid')) {
                  resolvedJid = callLidPnMap.get(cid) || callLidPnMap.get(toBareJid(rawFrom)) || rawFrom;
                  if (resolvedJid.endsWith('@lid')) {
                    try {
                      const pn = await s.sock.signalRepository?.lidMapping?.getPNForLID?.(toBareJid(rawFrom));
                      if (pn) resolvedJid = pn;
                    } catch {}
                  }
                }
                const p10 = last10(toBareJid(resolvedJid).split('@')[0]);
                if (!cid || p10.length !== 10) continue;
                try {
                  const e164 = p10.length === 10 ? `+91${p10}` : '';
                  log(`[${s.userId}] Incoming call event: callId=${cid} status=${c.status} from=${maskPhone(p10)} e164=${e164 ? `+91${maskPhone(p10)}` : 'invalid'}`);
                  if (c.status === 'offer') {
                    const lead = await prisma.lead.findUnique({ where: { phone: p10 }, select: { id: true, name: true, ownerId: true } }).catch(() => null);
                    const nowDt = new Date();
                    await prisma.call.upsert({
                      where: { callyzerId: `wac_${cid}` },
                      update: { status: 'Ringing', u: BigInt(Date.now()) },
                      create: {
                        callyzerId: `wac_${cid}`,
                        leadId: lead?.id || null,
                        empNumber: s.connectedNumber || num,
                        clientNumber: p10,
                        direction: 'Inbound',
                        duration: 0,
                        at: nowDt,
                        startedAt: nowDt,
                        source: 'wa_calling',
                        status: 'Ringing',
                        u: BigInt(Date.now()),
                      },
                    });
                    const targetUser = lead?.ownerId ? { id: lead.ownerId } : { id: s.userId };
                    if (targetUser?.id) {
                      await prisma.notification.create({
                        data: {
                          key: `wa_incall:${cid}`,
                          userId: targetUser.id,
                          kind: 'wa_call',
                          leadId: lead?.id || null,
                          text: `Incoming WhatsApp Call from ${lead?.name || p10}`,
                        },
                      }).catch(() => {});
                    }
                    log(`[${s.userId}] Incoming WhatsApp call (${cid}) from ${p10}`);
                  } else if (c.status === 'terminate' || c.status === 'timeout' || c.status === 'reject') {
                    await prisma.call.updateMany({
                      where: { callyzerId: `wac_${cid}`, direction: 'Inbound' },
                      data: { status: 'Missed', endedAt: new Date(), u: BigInt(Date.now()) },
                    }).catch(() => {});
                    const appUrl = (process.env.APP_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
                    if (p10.length === 10) {
                      const trig = await fetch(`${appUrl}/api/ai-voice/trigger`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'x-internal-secret': SECRET },
                        body: JSON.stringify({ trigger: 'missed_call', phone: e164 || p10, userId: s.userId }),
                      }).then(r => r.json()).catch(e => ({ ok: false, reason: e.message }));
                      log(`[${s.userId}] Missed-call trigger result (${cid}, ${maskPhone(p10)}): ${JSON.stringify(trig)}`);
                    }
                  }
                } catch (e) {
                  log(`[${s.userId}] Incoming call log error (${cid}): ${e.message}`);
                }
              }
            });
            s.sock.ws.on('CB:call', node => {
              try {
                const ch = Array.isArray(node?.content) ? node.content[0] : null;
                const cid = String(ch?.attrs?.['call-id'] || '').trim();
                const cpn = String(ch?.attrs?.['caller_pn'] || ch?.attrs?.['call-creator'] || '').trim();
                const fromAttr = String(node?.attrs?.from || '').trim();
                if (cid && cpn && !cpn.endsWith('@lid')) {
                  callLidPnMap.set(cid, cpn);
                  if (fromAttr) callLidPnMap.set(toBareJid(fromAttr), cpn);
                }
              } catch {}
              s.signaling?.processIncomingCall(node, s.engine, s.activeCall?.callId ?? '');
              const childTag = Array.isArray(node?.content) ? node.content[0]?.tag : '';
              const callIdAttr = Array.isArray(node?.content) ? node.content[0]?.attrs?.['call-id'] : '';
              const termReason = Array.isArray(node?.content) ? node.content[0]?.attrs?.reason || '' : '';
              if (s.activeCall && (childTag === 'terminate' || childTag === 'reject') && (!callIdAttr || callIdAttr === s.activeCall.callId)) {
                log(`[${s.userId}] CB:call ${childTag} (${termReason || 'no_reason'}) for ${s.activeCall.callId}`);
                finalizeActiveCall(s, childTag === 'reject' ? 'rejected' : 'remote_end');
              }
            });
            s.sock.ws.on('CB:receipt', node => {
              if (isCallReceiptNode(node)) s.signaling?.processIncomingReceipt(node, s.engine, s.activeCall?.callId ?? '');
            });
            setSessionState(s, 'connected', { connectedNumber: num, qr: '', lastError: '' });
          } catch (e) {
            setSessionState(s, 'disconnected', { lastError: e.message || 'VoIP stack init failed' });
          }
          return;
        }
        if (update.connection === 'close') {
          const statusCode = update.lastDisconnect?.error?.output?.statusCode;
          const loggedOut = statusCode === DisconnectReason?.loggedOut;
          const shouldReconnect = !loggedOut && (statusCode === 515 || statusCode === DisconnectReason?.restartRequired);
          if (!opened && shouldReconnect && retries < 5) {
            retries += 1;
            setTimeout(connectSocket, 1000);
          } else {
            s.connectInProgress = false;
            if (s.activeCall) finalizeActiveCall(s, 'disconnect');
            teardownVoip(s);
            if (loggedOut) clearAuth(s);
            const replaced = statusCode === DisconnectReason?.connectionReplaced;
            setSessionState(s, loggedOut ? 'not_connected' : 'disconnected', {
              qr: '',
              connectedNumber: '',
              lastError: loggedOut ? 'Logged out from WhatsApp. Dobara Connect karke QR scan karein.' : replaced ? 'Yahi calling session kahin aur chal raha hai (doosra server band karein)' : (update.lastDisconnect?.error?.message || 'Connection closed'),
            });
            if (!loggedOut && !replaced && savedLogin(s.authDir)) scheduleReconnect(s);
          }
        }
      });
    };

    connectSocket();
  } catch (e) {
    s.connectInProgress = false;
    setSessionState(s, 'disconnected', { lastError: e.message || 'Failed to start calling session' });
  }
}

async function logoutCallingSession(rawUid) {
  const s = getUserSession(rawUid);
  if (s.activeCall) finalizeActiveCall(s, 'logout');
  try { await s.sock?.logout?.(); } catch {}
  try { s.sock?.end?.(); } catch {}
  clearTimeout(s.reconnectTimer); s.reconnectTimer = null;
  teardownVoip(s);
  s.sock = null; s.connectInProgress = false;
  clearAuth(s);
  setSessionState(s, 'not_connected', { connectedNumber: '', qr: '', lastError: '' });
}

async function placeCall({ userId, leadId = '', phone, mode = 'manual', adminBriefText = '' }) {
  const s = getUserSession(userId);
  if (s.sessionState !== 'connected' || !s.engine || !s.signaling) {
    throw Object.assign(new Error('Calling session is not connected'), { status: 400 });
  }
  if (s.activeCall) {
    throw Object.assign(new Error('A call is already active'), { status: 409 });
  }
  const p10 = last10(phone);
  if (p10.length !== 10) {
    throw Object.assign(new Error('Valid 10-digit phone number is required'), { status: 400 });
  }
  if (mode === 'ai') {
    const voiceAlive = await checkVoiceServiceAlive();
    if (!voiceAlive) {
      throw Object.assign(new Error('AI Voice Service is offline (port 8095 not reachable). Start voice_service.py first.'), { status: 503 });
    }
  }
  const tNow = Date.now();
  while (s.recentCallTimes.length && tNow - s.recentCallTimes[0] > 60000) s.recentCallTimes.shift();
  if (s.recentCallTimes.length >= RATE_LIMIT_PER_MIN) {
    throw Object.assign(new Error(`Rate limit: max ${RATE_LIMIT_PER_MIN} calls per minute`), { status: 429 });
  }
  const prevToNum = s.lastCallToPhone.get(p10) || 0;
  if (tNow - prevToNum < SAME_NUM_COOLDOWN_MS) {
    const waitSec = Math.ceil((SAME_NUM_COOLDOWN_MS - (tNow - prevToNum)) / 1000);
    throw Object.assign(new Error(`Please wait ${waitSec}s before calling ${p10} again`), { status: 429 });
  }

  s.recentCallTimes.push(tNow);
  s.lastCallToPhone.set(p10, tNow);

  const lead = leadId
    ? await prisma.lead.findUnique({ where: { id: String(leadId) }, select: { id: true, name: true, phone: true } }).catch(() => null)
    : await prisma.lead.findUnique({ where: { phone: p10 }, select: { id: true, name: true, phone: true } }).catch(() => null);

  const targetPnJid = `${COUNTRY_CODE}${p10}@s.whatsapp.net`;
  const peerLid = await s.signaling.resolveLid(targetPnJid);
  if (!peerLid) throw Object.assign(new Error(`Could not resolve WhatsApp LID for ${p10}`), { status: 404 });

  for (const jid of [targetPnJid, peerLid]) {
    try { await s.sock.presenceSubscribe(jid); } catch {}
  }
  await new Promise(r => setTimeout(r, 600));
  const peerDevices = await s.signaling.discoverPeerDevices(peerLid);
  const deviceList = peerDevices.length ? peerDevices : [toBareJid(peerLid)];
  await s.signaling.ensureSessionsForPeers(deviceList);
  await new Promise(r => setTimeout(r, 400));
  await s.signaling.issueTcToken(peerLid);
  const tcToken = await s.signaling.ensureTcToken(peerLid, targetPnJid);

  const callId = ('00' + randomBytes(16).toString('hex').slice(2)).toUpperCase();
  const startedAt = new Date();
  const dbRow = await prisma.call.create({
    data: {
      callyzerId: `wac_${callId}`,
      leadId: lead?.id || null,
      empNumber: s.connectedNumber,
      clientNumber: p10,
      direction: 'Outgoing',
      duration: 0,
      at: startedAt,
      startedAt,
      source: 'wa_calling',
      status: 'calling',
      u: BigInt(Date.now()),
    },
  });

  const recorder = new CallRecorder({ callId, leadName: lead?.name || p10, phone: p10, startedAt });
  s.maxUplinkQueueChunks = mode === 'ai' ? 1500 : 500;
  s.uplinkGain = 1;
  s.activeCall = {
    callId,
    dbId: dbRow.id,
    leadId: lead?.id || null,
    phone: p10,
    mode,
    adminBriefText,
    startedAt,
    answeredAt: null,
    endedAt: null,
    status: 'calling',
    endReason: '',
    ended: false,
    recorder,
    maxTimer: setTimeout(() => finalizeActiveCall(s, 'timeout'), MAX_CALL_MS),
  };
  callIdToUser.set(callId, s.userId);
  if (mode === 'ai') {
    attachDirectVoiceService(s, s.activeCall, lead);
  }

  log(`[${s.userId}] Placing WhatsApp call ${callId} -> ${p10}`);
  try { s.engine.updateNetworkMedium(2, 0); } catch {}
  s.engine.startCall({
    peerJid: peerLid,
    peerPn: targetPnJid,
    peerList: deviceList,
    callId,
    isVideo: false,
    isLidCall: true,
    isFromDialer: false,
    extraData: tcToken,
  });

  return {
    callId,
    dbId: dbRow.id,
    status: 'calling',
    mode,
    wsPath: `/ws/calling?callId=${encodeURIComponent(callId)}&token=${encodeURIComponent(wsTicket(callId))}&userId=${encodeURIComponent(s.userId)}`,
  };
}

// ---------- HTTP + WebSocket Server ----------
const readBody = req => new Promise(resolve => {
  const chunks = [];
  req.on('data', c => chunks.push(c));
  req.on('end', () => {
    try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { resolve({}); }
  });
});

const json = (res, code, data) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
};

const isAuthorized = (req, url) => {
  const hdr = String(req.headers['x-calling-secret'] || '');
  return hdr === SECRET;
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const reqUid = String(req.headers['x-calling-user'] || url.searchParams.get('userId') || 'default');
  if (url.pathname === '/health') return json(res, 200, { ok: true, sessions: userSessions.size });
  if (!isAuthorized(req, url)) return json(res, 401, { error: 'Unauthorized' });

  try {
    const s = getUserSession(reqUid);
    if (req.method === 'POST' && url.pathname === '/calling/session/start') {
      void startCallingSession(s.userId);
      return json(res, 200, { ok: true, state: s.sessionState });
    }
    if (req.method === 'GET' && url.pathname === '/calling/session/status') {
      return json(res, 200, {
        state: s.sessionState,
        connectedNumber: s.connectedNumber,
        qr: s.currentQrDataUrl,
        lastError: s.lastError,
        activeCall: s.activeCall ? { callId: s.activeCall.callId, phone: s.activeCall.phone, status: s.activeCall.status } : null,
      });
    }
    if (req.method === 'GET' && url.pathname === '/calling/session/qr/stream') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      s.sseClients.add(res);
      res.write(`data: ${JSON.stringify({ state: s.sessionState, connectedNumber: s.connectedNumber, qr: s.currentQrDataUrl, lastError: s.lastError })}\n\n`);
      req.on('close', () => s.sseClients.delete(res));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/calling/session/logout') {
      await logoutCallingSession(s.userId);
      return json(res, 200, { ok: true, state: s.sessionState });
    }
    if (req.method === 'POST' && url.pathname === '/calling/call') {
      const body = await readBody(req);
      const out = await placeCall({ userId: s.userId, leadId: body.leadId, phone: body.phone, mode: body.mode === 'ai' ? 'ai' : 'manual' });
      return json(res, 200, out);
    }
    if (req.method === 'POST' && url.pathname === '/calling/hangup') {
      const body = await readBody(req);
      if (s.activeCall && (!body.callId || body.callId === s.activeCall.callId)) {
        finalizeActiveCall(s, 'hangup');
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: 'No matching active call' });
    }
    if (req.method === 'GET' && url.pathname.startsWith('/calling/recording/')) {
      const rawName = decodeURIComponent(url.pathname.slice('/calling/recording/'.length));
      const safeName = path.basename(rawName);
      if (!safeName || !safeName.endsWith('.mp3')) return json(res, 400, { error: 'Invalid recording file' });
      const fp = path.join(REC_DIR, safeName);
      if (!fs.existsSync(fp)) return json(res, 404, { error: 'Recording not found' });
      const stat = fs.statSync(fp);
      res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': stat.size, 'Cache-Control': 'private, max-age=3600' });
      fs.createReadStream(fp).pipe(res);
      return;
    }
    if (req.method === 'POST' && url.pathname === '/calling/note') {
      const body = await readBody(req);
      const callId = String(body.callId || '').trim();
      const note = String(body.note || '').trim();
      if (!callId || !note) return json(res, 400, { error: 'callId and note required' });
      const callRow = await prisma.call.findFirst({ where: { callyzerId: `wac_${callId}` } });
      if (!callRow) return json(res, 404, { error: 'Call not found' });
      await prisma.call.update({
        where: { id: callRow.id },
        data: { note, summary: note, u: BigInt(Date.now()) },
      });
      await prisma.activity.update({
        where: { id: `wa_call_${callId}` },
        data: { text: `WhatsApp Call: ${note}`, u: BigInt(Date.now()) },
      }).catch(() => {});
      return json(res, 200, { ok: true, id: callRow.id });
    }
    if (req.method === 'GET' && url.pathname === '/calling/calls') {
      const leadId = String(url.searchParams.get('leadId') || '').trim();
      const rows = await prisma.call.findMany({
        where: { source: 'wa_calling', ...(leadId ? { leadId } : {}) },
        orderBy: { at: 'desc' },
        take: 100,
        include: { lead: { select: { name: true } } },
      });
      return json(res, 200, {
        calls: rows.map(c => ({
          id: c.id,
          callId: c.callyzerId.replace(/^wac_/, ''),
          leadId: c.leadId || '',
          leadName: c.lead?.name || '',
          phone: c.clientNumber,
          direction: c.direction,
          startedAt: (c.startedAt || c.at).toISOString(),
          answeredAt: c.answeredAt ? c.answeredAt.toISOString() : null,
          endedAt: c.endedAt ? c.endedAt.toISOString() : null,
          duration: c.duration,
          status: c.status,
          endReason: c.endReason,
          recordingDriveFileId: c.driveFileId,
          recordingUrl: c.recordingUrl,
        })),
      });
    }
    return json(res, 404, { error: 'Not found' });
  } catch (e) {
    return json(res, e.status || 500, { error: e.message || 'Internal error' });
  }
});

const wss = new WebSocketServer({ server, path: '/ws/calling' });
wss.on('connection', (ws, req) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const callId = String(url.searchParams.get('callId') || '');
  const token = String(url.searchParams.get('token') || '');
  const reqUid = String(url.searchParams.get('userId') || callIdToUser.get(callId) || '');
  const s = reqUid ? userSessions.get(safeUserId(reqUid)) : null;
  if (token !== wsTicket(callId) || !callId || !s?.activeCall || s.activeCall.callId !== callId) {
    ws.close(1008, 'Unauthorized or invalid callId');
    return;
  }
  if (!callWsClients.has(callId)) callWsClients.set(callId, new Set());
  callWsClients.get(callId).add(ws);
  ws.send(JSON.stringify({ type: 'call_state', state: s.activeCall.status }));
  const pingIv = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) try { ws.ping(); } catch {}
  }, 15000);

  ws.on('message', (data, isBinary) => {
    if (!s.activeCall || s.activeCall.callId !== callId) return;
    if (!isBinary) {
      try {
        const msg = JSON.parse(data.toString());
        if (msg?.type === 'flush_uplink') {
          flushUplinkQueue(s);
          ws.send(JSON.stringify({ type: 'flushed', ts: Date.now() }));
        } else if (msg?.type === 'set_uplink_gain') {
          s.uplinkGain = Math.max(0, Math.min(1, Number(msg.gain ?? 1)));
        } else if (msg?.type === 'set_max_queue_chunks') {
          s.maxUplinkQueueChunks = Math.max(1, Math.min(500, Number(msg.chunks ?? 10)));
        } else if (msg?.type === 'end_call') {
          finalizeActiveCall(s, msg.reason || 'ai_ended');
        }
      } catch {}
      return;
    }
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const samples = Math.floor(buf.length / 2);
    if (!samples) return;
    const f32 = new Float32Array(samples);
    for (let i = 0; i < samples; i++) f32[i] = buf.readInt16LE(i * 2) / 32768;
    enqueueUplinkPcm(s, f32);
  });

  ws.on('close', () => {
    clearInterval(pingIv);
    callWsClients.get(callId)?.delete(ws);
  });
});

// Graceful shutdown: flush any in-progress recording before exit
const shutdown = async () => {
  for (const s of userSessions.values()) {
    if (s.activeCall) finalizeActiveCall(s, 'server_shutdown');
  }
  await new Promise(r => setTimeout(r, 800));
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('uncaughtException', err => {
  const code = err?.output?.statusCode ?? err?.data?.attrs?.code;
  if (code === 515 || code === '515') {
    log('Baileys 515 stream restart handled');
    return;
  }
  log('Uncaught exception in calling-service:', err?.message || err);
  // Purani call ka band ho chuka relay connection: isme chalu call mat kaato
  if (/RTCPeerConnection|signalingState is 'closed'/.test(String(err?.message))) return;
  for (const s of userSessions.values()) {
    if (s.activeCall) finalizeActiveCall(s, 'process_error');
  }
});

server.on('error', e => { log(e.code === 'EADDRINUSE' ? `Port ${PORT} busy hai: purana calling process band karein` : e.message); process.exit(1); });
server.listen(PORT, HOST, () => {
  try {
    for (const ent of fs.readdirSync(AUTH_DIR, { withFileTypes: true })) {
      if (ent.isDirectory() && savedLogin(path.join(AUTH_DIR, ent.name))) {
        void startCallingSession(ent.name);
      }
    }
  } catch {}
  log(`Calling service listening on http://${HOST}:${PORT} (authDir: ${AUTH_DIR})`);
});

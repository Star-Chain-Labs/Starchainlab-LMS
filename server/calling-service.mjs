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
const SAME_NUM_COOLDOWN_MS = Math.max(5000, Number(env('CALLING_SAME_NUMBER_COOLDOWN_MS') || 60000));
const MAX_CALL_MS = Math.max(30000, Number(env('CALLING_MAX_DURATION_MS') || 1800000)); // 30 min max
const CONSENT_ENABLED = env('CALLING_CONSENT_ENABLED').toLowerCase() !== 'false';
const CONSENT_TEXT = env('CALLING_CONSENT_TEXT') || 'This call may be recorded for quality purposes.';

fs.mkdirSync(AUTH_DIR, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

const log = (msg, extra) => {
  const ts = new Date().toISOString();
  if (extra !== undefined) console.log(`[calling ${ts}] ${msg}`, extra);
  else console.log(`[calling ${ts}] ${msg}`);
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
async function loadBaileysCaller() {
  if (bcModules) return bcModules;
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

// ---------- Session & Active Call State ----------
let sessionState = 'not_connected'; // not_connected | waiting_qr | connected | disconnected
let connectedNumber = '';
let currentQrDataUrl = '';
let lastError = '';
let sock = null;
let engine = null;
let relay = null;
let signaling = null;
let activeCall = null;
let connectInProgress = false;

const sseClients = new Set();
const callWsClients = new Map(); // callId -> Set<WebSocket>
const recentCallTimes = []; // rate limit timestamps
const lastCallToPhone = new Map(); // phone -> timestamp

function broadcastSession() {
  const payload = `data: ${JSON.stringify({ state: sessionState, connectedNumber, qr: currentQrDataUrl, lastError })}\n\n`;
  for (const res of sseClients) {
    try { res.write(payload); } catch { sseClients.delete(res); }
  }
}

function setSessionState(nextState, extra = {}) {
  sessionState = nextState;
  if ('qr' in extra) currentQrDataUrl = extra.qr || '';
  if ('connectedNumber' in extra) connectedNumber = extra.connectedNumber || '';
  if ('lastError' in extra) lastError = extra.lastError || '';
  log(`Session state -> ${sessionState}`, { connectedNumber, hasQr: !!currentQrDataUrl, lastError });
  broadcastSession();
}

// Uplink audio state for active call
let capturePtr = 0;
let captureSampleRate = 16000;
let captureChannels = 1;
let captureFramesPerChunk = 320;
let uplinkTimer = null;
let uplinkQueue = []; // Float32Array chunks of length 320
let uplinkRest = new Float32Array(0); // adhoora frame agle chunk ke saath judta hai

function enqueueUplinkPcm(f32) {
  if (!f32?.length) return;
  const step = captureFramesPerChunk * captureChannels;
  // Browser 512 samples bhejta hai, engine 320 leta hai: zero padding se awaaz katti thi
  const all = new Float32Array(uplinkRest.length + f32.length);
  all.set(uplinkRest); all.set(f32, uplinkRest.length);
  let i = 0;
  for (; i + step <= all.length; i += step) {
    uplinkQueue.push(all.slice(i, i + step));
    if (uplinkQueue.length > 500) uplinkQueue.shift();
  }
  uplinkRest = all.slice(i);
}

function startUplinkLoop() {
  if (uplinkTimer || !engine || !capturePtr) return;
  const step = captureFramesPerChunk * captureChannels;
  const intervalMs = (captureFramesPerChunk / captureSampleRate) * 1000;
  let nextAt = Date.now();
  const tick = () => {
    if (!engine || !capturePtr || !activeCall) { uplinkTimer = null; return; }
    const nowMs = Date.now();
    if (nextAt < nowMs - 100) nextAt = nowMs;
    const frame = uplinkQueue.shift() || new Float32Array(step);
    try { engine.sendAudioData(frame, capturePtr); } catch {}
    activeCall.recorder?.pushAgent(frame);
    nextAt += intervalMs;
    uplinkTimer = setTimeout(tick, Math.max(1, nextAt - nowMs));
  };
  uplinkTimer = setTimeout(tick, 0);
}

function stopUplinkLoop() {
  if (uplinkTimer) { clearTimeout(uplinkTimer); uplinkTimer = null; }
  uplinkQueue = [];
  uplinkRest = new Float32Array(0);
  if (engine && capturePtr) {
    try { engine.free(capturePtr); } catch {}
    capturePtr = 0;
  }
}

async function persistAndUploadRecording(callCtx) {
  const { dbId, callId, leadId, phone, startedAt, answeredAt, endedAt, endReason, recorder } = callCtx;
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
    await prisma.call.update({
      where: { id: dbId },
      data: { status, endReason: endReason || 'ended', answeredAt, endedAt, duration, ...(localRecUrl ? { recordingUrl: localRecUrl } : {}), u: BigInt(Date.now()) },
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

function finalizeActiveCall(reason = 'ended') {
  if (!activeCall || activeCall.ended) return;
  const ctx = activeCall;
  ctx.ended = true;
  ctx.endedAt = new Date();
  ctx.endReason = reason;
  if (ctx.maxTimer) clearTimeout(ctx.maxTimer);
  stopUplinkLoop();
  try { engine?.endCall(0, true); } catch {}
  try { relay?.closeAll?.(); } catch {}
  activeCall = null;
  log(`Call ended (${ctx.callId}): ${reason}`);

  const wsSet = callWsClients.get(ctx.callId);
  if (wsSet) {
    for (const ws of wsSet) {
      try { ws.send(JSON.stringify({ type: 'call_state', state: 'ended', reason })); ws.close(); } catch {}
    }
    callWsClients.delete(ctx.callId);
  }
  void persistAndUploadRecording(ctx);
}

function teardownVoip() {
  try { relay?.closeAll?.(); } catch {}
  try { engine?.destroy?.(); } catch {}
  engine = null; relay = null; signaling = null; capturePtr = 0;
}

let reconnectTimer = null;
let reconnectDelay = 2000;
function scheduleReconnect() {
  if (reconnectTimer) return;
  log(`Reconnecting in ${reconnectDelay / 1000}s`);
  reconnectTimer = setTimeout(() => { reconnectTimer = null; void startCallingSession(); }, reconnectDelay);
  reconnectDelay = Math.min(reconnectDelay * 2, 120000);
}

const clearAuth = () => {
  try { fs.rmSync(AUTH_DIR, { recursive: true, force: true }); } catch {}
  fs.mkdirSync(AUTH_DIR, { recursive: true });
};
const savedLogin = () => {
  try { return !!JSON.parse(fs.readFileSync(path.join(AUTH_DIR, 'creds.json'), 'utf8')).me?.id; } catch { return false; }
};

async function startCallingSession() {
  if (sessionState === 'connected' || connectInProgress) return;
  teardownVoip();
  connectInProgress = true;
  setSessionState('waiting_qr', { qr: '', lastError: '' });

  try {
    const { WasmEngine, RelayRtcTransport, SignalingBridge, CallState, baileys } = await loadBaileysCaller();
    const { useMultiFileAuthState, default: makeWASocket, DisconnectReason } = baileys;
    const makeSocket = makeWASocket ?? baileys.makeWASocket ?? baileys;
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);

    const silentLogger = {
      level: 'silent',
      child: () => silentLogger,
      trace: () => {}, debug: () => {}, info: () => {}, warn: () => {}, error: () => {}, fatal: () => {},
    };

    let opened = false;
    let retries = 0;

    const connectSocket = () => {
      sock = makeSocket({ auth: state, emitOwnEvents: true, logger: silentLogger });
      sock.ev.on('creds.update', saveCreds);

      sock.ev.on('connection.update', async (update) => {
        if (update.qr) {
          try {
            const qrDataUrl = await QRCode.toDataURL(update.qr, { width: 280, margin: 1 });
            setSessionState('waiting_qr', { qr: qrDataUrl, lastError: '' });
          } catch (e) {
            log('QR encode error:', e.message);
          }
        }
        if (update.connection === 'open') {
          opened = true;
          connectInProgress = false;
          reconnectDelay = 2000;
          const num = last10(toBareJid(sock.authState.creds.me?.id || '').split('@')[0] || '');
          try {
            signaling = new SignalingBridge({ sock });
            await signaling.init();
            relay = new RelayRtcTransport({
              onTransportMessage: (data, ip, port) => engine?.handleOnTransportMessage(data, ip, port),
              onIceRtt: (rttMs, ip, port) => engine?.updateIceRtt(rttMs, ip, port),
            });
            engine = new WasmEngine({
              callbacks: {
                onSignalingXmpp: (peerJid, callId, xmlPayload) => signaling.sendSignaling(peerJid, callId, xmlPayload),
                onCallEvent: (eventType, eventData) => {
                  if (eventType === 16 && eventData) {
                    try {
                      const parsed = JSON.parse(eventData);
                      const info = parsed.call_info ?? parsed.callInfo ?? {};
                      const st = Number(info.call_state ?? info.callState ?? 0);
                      const evCid = String(info.call_id ?? info.callId ?? '');
                      if (evCid && activeCall && evCid !== activeCall.callId) return;
                      if (st === CallState.PreacceptReceived && activeCall) {
                        activeCall.status = 'ringing';
                        log(`Call ringing (${activeCall.callId})`);
                        const wsSet = callWsClients.get(activeCall.callId);
                        if (wsSet) for (const ws of wsSet) try { ws.send(JSON.stringify({ type: 'call_state', state: 'ringing' })); } catch {}
                      } else if (st === CallState.Active && activeCall) {
                        activeCall.status = 'connected';
                        if (!activeCall.answeredAt) activeCall.answeredAt = new Date();
                        log(`Call connected (${activeCall.callId})`);
                        if (!uplinkTimer && engine) {
                          if (!capturePtr) capturePtr = engine.malloc(captureFramesPerChunk * captureChannels * Float32Array.BYTES_PER_ELEMENT);
                          startUplinkLoop();
                        }
                        const wsSet = callWsClients.get(activeCall.callId);
                        if (wsSet) for (const ws of wsSet) try { ws.send(JSON.stringify({ type: 'call_state', state: 'connected' })); } catch {}
                        void getConsentPcm().then(pcm => { if (pcm && activeCall) enqueueUplinkPcm(pcm); });
                      } else if (st === CallState.Ending && activeCall) {
                        finalizeActiveCall('ended');
                      } else if (st === CallState.Idle && activeCall && (activeCall.status !== 'calling' || Date.now() - activeCall.startedAt.getTime() > 2500)) {
                        finalizeActiveCall('ended');
                      }
                    } catch {}
                  } else if (eventType === 156 && eventData) {
                    try { relay?.updateRelayList(JSON.parse(eventData)); } catch {}
                  } else if (eventType === 2 && activeCall) {
                    log(`Call eventType=2 (remote_end) for ${activeCall.callId}`, eventData ? String(eventData).slice(0, 180) : '');
                    finalizeActiveCall('remote_end');
                  }
                },
                sendDataToRelay: (data, ip, port) => relay?.send(data, ip, port),
                onAudioCaptureInit: (cfg) => {
                  if (!engine) return;
                  captureSampleRate = cfg.sampleRate || 16000;
                  captureChannels = cfg.channels || 1;
                  captureFramesPerChunk = cfg.framesPerChunk || 320;
                  if (capturePtr) { try { engine.free(capturePtr); } catch {} capturePtr = 0; }
                  capturePtr = engine.malloc(captureFramesPerChunk * captureChannels * Float32Array.BYTES_PER_ELEMENT);
                  if (activeCall && !uplinkTimer) startUplinkLoop();
                },
                onAudioCaptureStart: () => {
                  if (engine && !capturePtr) {
                    capturePtr = engine.malloc(captureFramesPerChunk * captureChannels * Float32Array.BYTES_PER_ELEMENT);
                  }
                  startUplinkLoop();
                },
                onAudioCaptureStop: () => stopUplinkLoop(),
                onAudioPlaybackData: (pcm) => {
                  if (!activeCall || !pcm?.length) return;
                  activeCall.recorder?.pushLead(pcm);
                  const wsSet = callWsClients.get(activeCall.callId);
                  if (!wsSet?.size) return;
                  const i16 = new Int16Array(pcm.length);
                  for (let i = 0; i < pcm.length; i++) {
                    const s = Math.max(-1, Math.min(1, pcm[i]));
                    i16[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
                  }
                  const buf = Buffer.from(i16.buffer);
                  for (const ws of wsSet) {
                    if (ws.readyState === WebSocket.OPEN) try { ws.send(buf); } catch {}
                  }
                },
                cryptoHkdf: computeHkdf,
                hmacSha256: computeHmacSha256,
              },
            });
            await engine.initialize();
            signaling.attachEngine(engine);
            const selfPnJid = sock.authState.creds.me?.id;
            const selfLidJid = sock.authState.creds.me?.lid;
            engine.initVoipStack(selfPnJid, toBareJid(selfPnJid), selfLidJid);
            await engine.waitForVoipStackReady();
            try { engine.updateNetworkMedium(2, 0); } catch {}
            const callLidPnMap = new Map();
            sock.ev.on('call', async calls => {
              for (const c of calls || []) {
                const cid = String(c?.id || '').trim();
                const rawFrom = String(c?.from || c?.chatId || '').trim();
                let resolvedJid = rawFrom;
                if (rawFrom.endsWith('@lid')) {
                  resolvedJid = callLidPnMap.get(cid) || callLidPnMap.get(toBareJid(rawFrom)) || rawFrom;
                  if (resolvedJid.endsWith('@lid')) {
                    try {
                      const pn = await sock.signalRepository?.lidMapping?.getPNForLID?.(toBareJid(rawFrom));
                      if (pn) resolvedJid = pn;
                    } catch {}
                  }
                }
                const p10 = last10(toBareJid(resolvedJid).split('@')[0]);
                if (!cid || p10.length !== 10) continue;
                try {
                  if (c.status === 'offer') {
                    const lead = await prisma.lead.findUnique({ where: { phone: p10 }, select: { id: true, name: true, ownerId: true } }).catch(() => null);
                    const nowDt = new Date();
                    await prisma.call.upsert({
                      where: { callyzerId: `wac_${cid}` },
                      update: { status: 'Ringing', u: BigInt(Date.now()) },
                      create: {
                        callyzerId: `wac_${cid}`,
                        leadId: lead?.id || null,
                        empNumber: connectedNumber,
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
                    const targetUser = lead?.ownerId
                      ? { id: lead.ownerId }
                      : await prisma.user.findFirst({ where: { role: 'admin', active: true }, select: { id: true } }).catch(() => null);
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
                    log(`Incoming WhatsApp call (${cid}) from ${p10}`);
                  } else if (c.status === 'terminate' || c.status === 'timeout' || c.status === 'reject') {
                    await prisma.call.updateMany({
                      where: { callyzerId: `wac_${cid}`, direction: 'Inbound' },
                      data: { status: 'Missed', endedAt: new Date(), u: BigInt(Date.now()) },
                    }).catch(() => {});
                  }
                } catch (e) {
                  log(`Incoming call log error (${cid}): ${e.message}`);
                }
              }
            });
            sock.ws.on('CB:call', node => {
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
              signaling?.processIncomingCall(node, engine, activeCall?.callId ?? '');
              const childTag = Array.isArray(node?.content) ? node.content[0]?.tag : '';
              const callIdAttr = Array.isArray(node?.content) ? node.content[0]?.attrs?.['call-id'] : '';
              const termReason = Array.isArray(node?.content) ? node.content[0]?.attrs?.reason || '' : '';
              if (activeCall && (childTag === 'terminate' || childTag === 'reject') && (!callIdAttr || callIdAttr === activeCall.callId)) {
                log(`CB:call ${childTag} (${termReason || 'no_reason'}) for ${activeCall.callId}`);
                finalizeActiveCall(childTag === 'reject' ? 'rejected' : 'remote_end');
              }
            });
            sock.ws.on('CB:receipt', node => {
              if (isCallReceiptNode(node)) signaling?.processIncomingReceipt(node, engine, activeCall?.callId ?? '');
            });
            setSessionState('connected', { connectedNumber: num, qr: '', lastError: '' });
          } catch (e) {
            setSessionState('disconnected', { lastError: e.message || 'VoIP stack init failed' });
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
            connectInProgress = false;
            if (activeCall) finalizeActiveCall('disconnect');
            teardownVoip();
            if (loggedOut) clearAuth(); // purani creds rahin to naya QR kabhi nahi aata
            const replaced = statusCode === DisconnectReason?.connectionReplaced;
            setSessionState(loggedOut ? 'not_connected' : 'disconnected', {
              qr: '',
              connectedNumber: '',
              lastError: loggedOut ? 'Logged out from WhatsApp. Dobara Connect karke QR scan karein.' : replaced ? 'Yahi calling session kahin aur chal raha hai (doosra server band karein)' : (update.lastDisconnect?.error?.message || 'Connection closed'),
            });
            if (!loggedOut && !replaced && savedLogin()) scheduleReconnect();
          }
        }
      });
    };

    connectSocket();
  } catch (e) {
    connectInProgress = false;
    setSessionState('disconnected', { lastError: e.message || 'Failed to start calling session' });
  }
}

async function logoutCallingSession() {
  if (activeCall) finalizeActiveCall('logout');
  try { await sock?.logout?.(); } catch {}
  try { sock?.end?.(); } catch {}
  clearTimeout(reconnectTimer); reconnectTimer = null;
  teardownVoip();
  sock = null; connectInProgress = false;
  clearAuth();
  setSessionState('not_connected', { connectedNumber: '', qr: '', lastError: '' });
}

async function placeCall({ leadId = '', phone }) {
  if (sessionState !== 'connected' || !engine || !signaling) {
    throw Object.assign(new Error('Calling session is not connected'), { status: 400 });
  }
  if (activeCall) {
    throw Object.assign(new Error('A call is already active'), { status: 409 });
  }
  const p10 = last10(phone);
  if (p10.length !== 10) {
    throw Object.assign(new Error('Valid 10-digit phone number is required'), { status: 400 });
  }
  const tNow = Date.now();
  while (recentCallTimes.length && tNow - recentCallTimes[0] > 60000) recentCallTimes.shift();
  if (recentCallTimes.length >= RATE_LIMIT_PER_MIN) {
    throw Object.assign(new Error(`Rate limit: max ${RATE_LIMIT_PER_MIN} calls per minute`), { status: 429 });
  }
  const prevToNum = lastCallToPhone.get(p10) || 0;
  if (tNow - prevToNum < SAME_NUM_COOLDOWN_MS) {
    const waitSec = Math.ceil((SAME_NUM_COOLDOWN_MS - (tNow - prevToNum)) / 1000);
    throw Object.assign(new Error(`Please wait ${waitSec}s before calling ${p10} again`), { status: 429 });
  }

  recentCallTimes.push(tNow);
  lastCallToPhone.set(p10, tNow);

  const lead = leadId
    ? await prisma.lead.findUnique({ where: { id: String(leadId) }, select: { id: true, name: true, phone: true } }).catch(() => null)
    : await prisma.lead.findUnique({ where: { phone: p10 }, select: { id: true, name: true, phone: true } }).catch(() => null);

  const targetPnJid = `${COUNTRY_CODE}${p10}@s.whatsapp.net`;
  const peerLid = await signaling.resolveLid(targetPnJid);
  if (!peerLid) throw Object.assign(new Error(`Could not resolve WhatsApp LID for ${p10}`), { status: 404 });

  for (const jid of [targetPnJid, peerLid]) {
    try { await sock.presenceSubscribe(jid); } catch {}
  }
  await new Promise(r => setTimeout(r, 600));
  const peerDevices = await signaling.discoverPeerDevices(peerLid);
  const deviceList = peerDevices.length ? peerDevices : [toBareJid(peerLid)];
  await signaling.ensureSessionsForPeers(deviceList);
  await new Promise(r => setTimeout(r, 400));
  await signaling.issueTcToken(peerLid);
  const tcToken = await signaling.ensureTcToken(peerLid, targetPnJid);

  const callId = ('00' + randomBytes(16).toString('hex').slice(2)).toUpperCase();
  const startedAt = new Date();
  const dbRow = await prisma.call.create({
    data: {
      callyzerId: `wac_${callId}`,
      leadId: lead?.id || null,
      empNumber: connectedNumber,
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
  activeCall = {
    callId,
    dbId: dbRow.id,
    leadId: lead?.id || null,
    phone: p10,
    startedAt,
    answeredAt: null,
    endedAt: null,
    status: 'calling',
    endReason: '',
    ended: false,
    recorder,
    maxTimer: setTimeout(() => finalizeActiveCall('timeout'), MAX_CALL_MS),
  };

  log(`Placing WhatsApp call ${callId} -> ${p10}`);
  try { engine.updateNetworkMedium(2, 0); } catch {}
  engine.startCall({
    peerJid: peerLid,
    peerPn: targetPnJid,
    peerList: deviceList,
    callId,
    isVideo: false,
    isLidCall: true,
    isFromDialer: false,
    extraData: tcToken,
  });

  return { callId, dbId: dbRow.id, status: 'calling' };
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
  if (url.pathname === '/health') return json(res, 200, { ok: true, state: sessionState });
  if (!isAuthorized(req, url)) return json(res, 401, { error: 'Unauthorized' });

  try {
    if (req.method === 'POST' && url.pathname === '/calling/session/start') {
      void startCallingSession();
      return json(res, 200, { ok: true, state: sessionState });
    }
    if (req.method === 'GET' && url.pathname === '/calling/session/status') {
      return json(res, 200, {
        state: sessionState,
        connectedNumber,
        qr: currentQrDataUrl,
        lastError,
        activeCall: activeCall ? { callId: activeCall.callId, phone: activeCall.phone, status: activeCall.status } : null,
      });
    }
    if (req.method === 'GET' && url.pathname === '/calling/session/qr/stream') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      sseClients.add(res);
      res.write(`data: ${JSON.stringify({ state: sessionState, connectedNumber, qr: currentQrDataUrl, lastError })}\n\n`);
      req.on('close', () => sseClients.delete(res));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/calling/session/logout') {
      await logoutCallingSession();
      return json(res, 200, { ok: true, state: sessionState });
    }
    if (req.method === 'POST' && url.pathname === '/calling/call') {
      const body = await readBody(req);
      const out = await placeCall({ leadId: body.leadId, phone: body.phone });
      return json(res, 200, out);
    }
    if (req.method === 'POST' && url.pathname === '/calling/hangup') {
      const body = await readBody(req);
      if (activeCall && (!body.callId || body.callId === activeCall.callId)) {
        finalizeActiveCall('hangup');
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
  if (token !== wsTicket(callId) || !callId || !activeCall || activeCall.callId !== callId) {
    ws.close(1008, 'Unauthorized or invalid callId');
    return;
  }
  if (!callWsClients.has(callId)) callWsClients.set(callId, new Set());
  callWsClients.get(callId).add(ws);
  ws.send(JSON.stringify({ type: 'call_state', state: activeCall.status }));
  const pingIv = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) try { ws.ping(); } catch {}
  }, 15000);

  ws.on('message', (data, isBinary) => {
    if (!isBinary || !activeCall || activeCall.callId !== callId) return;
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const samples = Math.floor(buf.length / 2);
    if (!samples) return;
    const f32 = new Float32Array(samples);
    for (let i = 0; i < samples; i++) f32[i] = buf.readInt16LE(i * 2) / 32768;
    enqueueUplinkPcm(f32);
  });

  ws.on('close', () => {
    clearInterval(pingIv);
    callWsClients.get(callId)?.delete(ws);
  });
});

// Graceful shutdown: flush any in-progress recording before exit
const shutdown = async () => {
  if (activeCall) finalizeActiveCall('server_shutdown');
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
  if (activeCall) finalizeActiveCall('process_error');
});

server.on('error', e => { log(e.code === 'EADDRINUSE' ? `Port ${PORT} busy hai: purana calling process band karein` : e.message); process.exit(1); });
server.listen(PORT, HOST, () => {
  if (savedLogin()) void startCallingSession(); // restart ke baad QR dobara nahi
  log(`Calling service listening on http://${HOST}:${PORT} (authDir: ${AUTH_DIR})`);
});

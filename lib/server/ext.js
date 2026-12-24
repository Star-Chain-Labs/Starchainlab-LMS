import crypto from 'crypto';
import { db } from './db';
import { ApiError } from './util';
import { mapCallRow, rowsOf, buildJwt } from './cz-parse';
const env = k => (process.env[k] || '').trim();
const sleep = ms => new Promise(r => setTimeout(r, ms));
export { env, sleep };
async function tfetch(url, opts = {}, ms = 30000) { const c = new AbortController(), t = setTimeout(() => c.abort(), ms); try { return await fetch(url, { ...opts, signal: c.signal, cache: 'no-store' }); } finally { clearTimeout(t); } }

// ---------- Callyzer (docs: developers.callyzer.co v2.2; Bearer token; 1 request / 2 sec) ----------
const CZ = (baseUrl) => (String(baseUrl || '').trim() || env('CALLYZER_BASE_URL') || 'https://api1.callyzer.co/api/v2.2').replace(/\/+$/, '');
export const isSandbox = (baseUrl) => /sandbox\./i.test(CZ(baseUrl));
const istDayStart = () => Math.floor(new Date(new Date(Date.now() + 19800000).toISOString().slice(0, 10) + 'T00:00:00+05:30').getTime() / 1000);
let lastCz = 0;
export async function cz(path, body, cfg = {}) {
  const key = String(cfg.apiKey || '').trim() || env('CALLYZER_API_KEY');
  if (!key) throw new ApiError(503, 'Not connected: CALLYZER_API_KEY is missing');
  const base = CZ(cfg.baseUrl);
  for (let i = 0; i < 3; i++) {
    const gap = 2100 - (Date.now() - lastCz); if (gap > 0) await sleep(gap); lastCz = Date.now();
    let r; try { r = await tfetch(base + path, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); } catch { throw new ApiError(502, 'Unable to connect to Callyzer'); }
    if (r.status === 429) { await sleep((Number(r.headers.get('retry-after')) || 3) * 1000); continue; }
    const j = await r.json().catch(() => null);
    if (r.status === 401) throw new ApiError(502, 'Callyzer: Invalid API key');
    if (r.status === 403) throw new ApiError(502, 'Callyzer: ' + (j?.message || 'Subscription or access denied'));
    if (!r.ok) throw new ApiError(502, 'Callyzer: ' + (j?.message || r.status));
    return j;
  }
  throw new ApiError(502, 'Callyzer: Rate limit (429), please try again later');
}
export async function testCallyzer(cfg = {}) {
  const dbNum = !cfg.apiKey && !env('CALLYZER_API_KEY') ? await db.waNumber.findFirst({ where: { active: true, NOT: { callyzerApiKey: '' } }, orderBy: { idx: 'asc' } }) : null;
  const c = dbNum ? { apiKey: dbNum.callyzerApiKey, baseUrl: dbNum.callyzerBaseUrl } : cfg;
  if (!String(c.apiKey || '').trim() && !env('CALLYZER_API_KEY')) return { ok: false, error: 'Not connected: Add Callyzer API key in Team & Numbers or .env' };
  try { const to = Math.floor(Date.now() / 1000), from = isSandbox(c.baseUrl) ? Math.max(to - 86400, istDayStart()) : to - 86400; const j = await cz('/call-log/summary', { call_from: from, call_to: to, call_method: 'PhoneCall', call_mode: 'Voice' }, c); return { ok: true, detail: `Last 24 hours: ${j?.result?.total_calls ?? '?'} calls` }; } catch (e) { return { ok: false, error: e.message }; }
}
// Naye/changed call logs (synced_from..synced_to) page-by-page. Duplicate = callyzerId unique.
export async function pullCallRows(from, to, cfg = {}) {
  const out = []; let skipped = 0;
  for (let page = 1; page <= 50; page++) {
    const j = await cz('/call-log/history', { synced_from: from, synced_to: to, call_method: 'PhoneCall', call_mode: 'Voice', page_no: page, page_size: 100 }, cfg);
    const rows = rowsOf(j); for (const r of rows) { const m = mapCallRow(r); m ? out.push(m) : skipped++; }
    if (rows.length < 100) break;
  }
  return { rows: out, skipped };
}

// ---------- Google Drive (service account, drive.readonly) ----------
const toks = {};
function saJson() { let s = env('GOOGLE_SERVICE_ACCOUNT_JSON'); if (!s) return null; try { if (!s.startsWith('{')) s = Buffer.from(s, 'base64').toString(); const j = JSON.parse(s); return j.client_email && j.private_key ? j : null; } catch { return null; } }
export const driveReady = () => !!saJson() && !!env('GOOGLE_DRIVE_FOLDER_ID');
export const saEmail = () => saJson()?.client_email || '';
export async function googleToken(scope) {
  const t0 = toks[scope]; if (t0 && t0.exp > Date.now() + 60000) return t0.v;
  const sa = saJson(); if (!sa) throw new ApiError(503, 'Not connected: GOOGLE_SERVICE_ACCOUNT_JSON is missing or invalid');
  const r = await tfetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: buildJwt(sa, scope) }) });
  const j = await r.json().catch(() => ({})); if (!r.ok || !j.access_token) throw new ApiError(502, 'Google auth failed: ' + (j.error_description || r.status));
  toks[scope] = { v: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 }; return j.access_token;
}
const driveToken = () => googleToken('https://www.googleapis.com/auth/drive.readonly');
export async function driveList(max = 300) {
  if (!env('GOOGLE_DRIVE_FOLDER_ID')) throw new ApiError(503, 'Not connected: GOOGLE_DRIVE_FOLDER_ID is missing');
  const t = await driveToken(), files = []; let pageToken = '';
  do {
    const u = new URL('https://www.googleapis.com/drive/v3/files'); u.searchParams.set('q', `'${env('GOOGLE_DRIVE_FOLDER_ID').replace(/'/g, '')}' in parents and trashed=false`); u.searchParams.set('fields', 'nextPageToken,files(id,name,createdTime,mimeType,size)'); u.searchParams.set('orderBy', 'createdTime desc'); u.searchParams.set('pageSize', '100'); u.searchParams.set('supportsAllDrives', 'true'); u.searchParams.set('includeItemsFromAllDrives', 'true'); if (pageToken) u.searchParams.set('pageToken', pageToken);
    const r = await tfetch(u, { headers: { Authorization: 'Bearer ' + t } }); const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new ApiError(502, 'Drive error: ' + (j?.error?.message || r.status)); files.push(...(j.files || [])); pageToken = j.nextPageToken || '';
  } while (pageToken && files.length < max);
  return files;
}
export async function driveDownload(id) {
  const r = await tfetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`, { headers: { Authorization: 'Bearer ' + (await driveToken()) } }, 120000);
  if (!r.ok) throw new ApiError(502, 'Drive file download failed (' + r.status + ')'); return Buffer.from(await r.arrayBuffer());
}
export async function testDrive() { if (!driveReady()) return { ok: false, error: 'Not connected: GOOGLE_SERVICE_ACCOUNT_JSON / GOOGLE_DRIVE_FOLDER_ID is missing or invalid' }; try { const f = await driveList(1); return { ok: true, detail: `Folder readable (${f.length ? 'files found' : 'folder empty'})` }; } catch (e) { return { ok: false, error: e.message }; } }
export async function downloadUrl(u) { const r = await tfetch(u, {}, 120000); if (!r.ok) throw new ApiError(502, 'Recording download failed (' + r.status + ')'); return Buffer.from(await r.arrayBuffer()); }
export const driveUploadReady = () => !!(env('GOOGLE_DRIVE_FOLDER_ID') && env('GOOGLE_OAUTH_CLIENT_ID') && env('GOOGLE_OAUTH_CLIENT_SECRET') && env('GOOGLE_OAUTH_REFRESH_TOKEN'));
async function oauthDriveToken() {
  const t0 = toks.oauth_drive; if (t0 && t0.exp > Date.now() + 60000) return t0.v;
  const r = await tfetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: env('GOOGLE_OAUTH_CLIENT_ID'), client_secret: env('GOOGLE_OAUTH_CLIENT_SECRET'), refresh_token: env('GOOGLE_OAUTH_REFRESH_TOKEN'), grant_type: 'refresh_token' }) });
  const j = await r.json().catch(() => ({})); if (!r.ok || !j.access_token) throw new ApiError(502, 'Google OAuth failed: ' + (j.error_description || r.status));
  toks.oauth_drive = { v: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 }; return j.access_token;
}
export async function driveUpload(buf, name, mime = 'audio/mpeg') {
  if (!driveUploadReady()) throw new ApiError(503, 'Not connected: Google Drive OAuth credentials are missing');
  const fd = new FormData();
  fd.append('metadata', new Blob([JSON.stringify({ name, parents: [env('GOOGLE_DRIVE_FOLDER_ID')] })], { type: 'application/json' }));
  fd.append('file', new Blob([buf], { type: mime }), name);
  const r = await tfetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name&supportsAllDrives=true', { method: 'POST', headers: { Authorization: 'Bearer ' + (await oauthDriveToken()) }, body: fd }, 120000);
  const j = await r.json().catch(() => ({})); if (!r.ok || !j.id) throw new ApiError(502, 'Drive upload failed: ' + (j?.error?.message || r.status));
  return j;
}

const PAYMENT_DRIVE_PARENT = '1Xez7l_pEdaOA5r1_993BP-pVeF2ShCTL';
const folderCache = new Map();
async function driveWriteToken() {
  if (env('GOOGLE_OAUTH_CLIENT_ID') && env('GOOGLE_OAUTH_CLIENT_SECRET') && env('GOOGLE_OAUTH_REFRESH_TOKEN')) {
    try { return await oauthDriveToken(); } catch {}
  }
  // Fallback 1: any connected user's Gmail OAuth token that includes Drive scope
  try {
    const rows = await db.setting.findMany({ where: { key: { startsWith: 'gmail:' } } });
    for (const r of rows) {
      let t; try { t = JSON.parse(r.value); } catch { continue; }
      if (!t?.refresh_token && !t?.access_token) continue;
      if (t.scope && !String(t.scope).includes('drive')) continue;
      if (t.access_token && (!t.expiry_date || t.expiry_date > Date.now() + 60000)) return t.access_token;
      if (t.refresh_token && env('GOOGLE_OAUTH_CLIENT_ID') && env('GOOGLE_OAUTH_CLIENT_SECRET')) {
        const rr = await tfetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ client_id: env('GOOGLE_OAUTH_CLIENT_ID'), client_secret: env('GOOGLE_OAUTH_CLIENT_SECRET'), refresh_token: t.refresh_token, grant_type: 'refresh_token' }),
        });
        const rj = await rr.json().catch(() => ({}));
        if (rr.ok && rj.access_token) return rj.access_token;
      }
    }
  } catch {}
  // Fallback 2: Google Service Account
  return googleToken('https://www.googleapis.com/auth/drive');
}
export async function driveDownloadAny(id) {
  let token = '';
  try { token = await driveWriteToken(); } catch { token = await driveToken(); }
  const r = await tfetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`, { headers: { Authorization: 'Bearer ' + token } }, 120000);
  if (!r.ok) throw new ApiError(502, 'Drive file download failed (' + r.status + ')');
  return Buffer.from(await r.arrayBuffer());
}
async function ensureDriveSubfolder(token, parentId, folderName) {
  const key = `${parentId}:${folderName}`;
  if (folderCache.has(key)) return folderCache.get(key);
  const q = encodeURIComponent(`name='${folderName}' and mimeType='application/vnd.google-apps.folder' and '${parentId}' in parents and trashed=false`);
  const listRes = await tfetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&supportsAllDrives=true&includeItemsFromAllDrives=true`, { headers: { Authorization: 'Bearer ' + token } });
  const listJson = await listRes.json().catch(() => ({}));
  if (listJson?.files?.[0]?.id) { folderCache.set(key, listJson.files[0].id); return listJson.files[0].id; }
  const mkRes = await tfetch('https://www.googleapis.com/drive/v3/files?fields=id&supportsAllDrives=true', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: folderName, mimeType: 'application/vnd.google-apps.folder', parents: [parentId] }),
  });
  const mkJson = await mkRes.json().catch(() => ({}));
  if (!mkRes.ok || !mkJson.id) throw new ApiError(502, `Could not create Drive ${folderName} folder`);
  folderCache.set(key, mkJson.id);
  return mkJson.id;
}
export async function uploadFileToDriveSubfolder(buf, name, mime, folderName = 'payment') {
  const parentId = env('GOOGLE_DRIVE_PAYMENT_PARENT_ID') || PAYMENT_DRIVE_PARENT;
  const token = await driveWriteToken();
  const folderId = await ensureDriveSubfolder(token, parentId, folderName);
  const fd = new FormData();
  fd.append('metadata', new Blob([JSON.stringify({ name, parents: [folderId] })], { type: 'application/json' }));
  fd.append('file', new Blob([buf], { type: mime }), name);
  const r = await tfetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink&supportsAllDrives=true', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token },
    body: fd,
  }, 60000);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) throw new ApiError(502, 'Drive upload failed: ' + (j?.error?.message || r.status));
  await tfetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(j.id)}/permissions?supportsAllDrives=true`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'reader', type: 'anyone' }),
  }, 8000).catch(() => {});
  return { id: j.id, name: j.name || name, webViewLink: j.webViewLink || `https://drive.google.com/file/d/${j.id}/view` };
}
export const uploadPaymentScreenshotToDrive = (buf, name, mime = 'image/png') =>
  uploadFileToDriveSubfolder(buf, name, mime, 'payment');

// ---------- Whisper (self-hosted). Sends multipart "file", expects JSON {text} (works with OpenAI-compatible /v1/audio/transcriptions and whisper.cpp /inference) ----------
export async function whisper(buf, name = 'call.mp3') {
  if (!env('WHISPER_URL')) throw new ApiError(503, 'Not connected: WHISPER_URL is missing');
  const fd = new FormData(); fd.append('file', new Blob([buf]), name); fd.append('model', env('WHISPER_MODEL') || 'whisper-1'); fd.append('response_format', 'json'); if (env('WHISPER_LANGUAGE')) fd.append('language', env('WHISPER_LANGUAGE'));
  let r; try { r = await tfetch(env('WHISPER_URL'), { method: 'POST', body: fd, headers: env('WHISPER_TOKEN') ? { Authorization: 'Bearer ' + env('WHISPER_TOKEN') } : {} }, 280000); } catch { throw new ApiError(502, 'Unable to connect to Whisper server'); }
  const j = await r.json().catch(() => null); if (!r.ok || typeof j?.text !== 'string') throw new ApiError(502, 'Whisper error: ' + (j?.error?.message || j?.error || r.status));
  return j.text.trim();
}
export async function testWhisper() { if (!env('WHISPER_URL')) return { ok: false, error: 'Not connected: WHISPER_URL is missing' }; try { const r = await tfetch(env('WHISPER_URL'), { method: 'GET' }, 8000); return { ok: true, detail: 'Server responded (HTTP ' + r.status + ')' }; } catch { return { ok: false, error: 'Unable to reach server' }; } }

// ---------- Gemini Flash (free tier) summary ----------
export async function gemini(prompt) {
  if (!env('GEMINI_API_KEY')) throw new ApiError(503, 'Not connected: GEMINI_API_KEY is missing');
  const model = env('GEMINI_MODEL') || 'gemini-flash-latest';
  for (let i = 0; i < 3; i++) {
    let r; try { r = await tfetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env('GEMINI_API_KEY') }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2 } }) }, 60000); } catch { throw new ApiError(502, 'Unable to connect to Gemini'); }
    if (r.status === 429 || r.status === 503) { await sleep(5000 * (i + 1)); continue; } // free tier limit
    const j = await r.json().catch(() => null); if (!r.ok) throw new ApiError(502, 'Gemini error: ' + (j?.error?.message || r.status));
    const t = (j?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim(); if (!t) throw new ApiError(502, 'Gemini returned an empty response'); return t;
  }
  throw new ApiError(429, 'Gemini rate limit reached (429). Will retry shortly.');
}
export async function testGemini() { if (!env('GEMINI_API_KEY')) return { ok: false, error: 'Not connected: GEMINI_API_KEY is missing' }; try { await gemini('Reply with: ok'); return { ok: true, detail: 'Model: ' + (env('GEMINI_MODEL') || 'gemini-flash-latest') }; } catch (e) { return { ok: false, error: e.message }; } }

// ---------- Google Sheets (service account; Apps Script / "Anyone" link ki zarurat nahi). Sheet ko service account email ke saath Editor share karo ----------
export const sheetsReady = () => !!saJson() && !!env('GOOGLE_SHEET_ID');
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets/';
async function sh(path, { method = 'GET', body } = {}) {
  const id = encodeURIComponent(env('GOOGLE_SHEET_ID'));
  const r = await tfetch(SHEETS + id + path, { method, headers: { Authorization: 'Bearer ' + (await googleToken('https://www.googleapis.com/auth/spreadsheets')), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }, 60000);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(502, r.status === 403 || r.status === 404 ? `Unable to open Google Sheet (${r.status}). Share the sheet with ${saEmail() || 'the service account email'} as Editor and check GOOGLE_SHEET_ID` : 'Sheets error: ' + (j?.error?.message || r.status));
  return j;
}
export async function sheetRead(tabs) {
  const meta = await sh('?fields=sheets.properties.title'), have = new Set((meta.sheets || []).map(s => s.properties.title));
  const add = tabs.filter(t => !have.has(t)); if (add.length) await sh(':batchUpdate', { method: 'POST', body: { requests: add.map(title => ({ addSheet: { properties: { title } } })) } });
  const q = tabs.map(t => 'ranges=' + encodeURIComponent(t)).join('&'), j = await sh(`/values:batchGet?${q}&majorDimension=ROWS`);
  return Object.fromEntries(tabs.map((t, i) => [t, j.valueRanges?.[i]?.values || []]));
}
export async function sheetWrite(data) { // data: {tab: values2D}. RAW => "=..." wali text formula nahi banti
  const tabs = Object.keys(data);
  await sh('/values:batchClear', { method: 'POST', body: { ranges: tabs } });
  await sh('/values:batchUpdate', { method: 'POST', body: { valueInputOption: 'RAW', data: tabs.map(t => ({ range: `${t}!A1`, values: data[t] })) } });
}
export async function testSheet() {
  if (!sheetsReady()) return { ok: false, error: 'Not connected: GOOGLE_SERVICE_ACCOUNT_JSON / GOOGLE_SHEET_ID is missing or invalid' };
  try { const j = await sh('?fields=properties.title'); return { ok: true, detail: 'Sheet: ' + (j.properties?.title || '') + ' (service account: ' + saEmail() + ')' }; } catch (e) { return { ok: false, error: e.message }; }
}

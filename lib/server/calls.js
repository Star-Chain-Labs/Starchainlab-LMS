import crypto from 'crypto';
import { db } from './db';
import { ApiError, bad, now, istDay, text, last10, clientId } from './util';
import { scope, getSetting, setSetting } from './services';
import { pullCallRows, driveList, driveDownload, driveUpload, driveUploadReady, downloadUrl, whisper, gemini, driveReady, env, isSandbox } from './ext';
import { sarvamReady, sarvamTranscribe, sarvamSummary } from './sarvam';
import { matchRecording, summaryPrompt } from './cz-parse';
import { syncMeta, metaMissing } from './meta';
import { autoSheet, syncSheet } from './sheet';
import { syncExotelCalls } from './exotel';
import { evaluateTextForStage, expireStaleLeads, backfillPipelineStages } from './pipeline-auto';

const hid = s => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 20);
const dirLabel = { Incoming: 'Incoming', Outgoing: 'Outgoing', Missed: 'Missed', Rejected: 'Rejected' };
const mmss = s => `${Math.floor(s / 60)}m ${s % 60}s`;
export const serCall = c => ({ id: c.id, actId: 'cz' + hid(c.callyzerId), leadId: c.leadId || '', lead: c.lead?.name || '', owner: c.lead?.owner?.name || '', clientNumber: c.clientNumber, direction: c.direction, duration: c.duration, at: c.at.toISOString(), rec: c.recordingUrl, hasAudio: !!(c.recordingUrl || c.driveFileId), transcript: c.transcript, summary: c.summaryStatus === 'final' ? c.summaryFinal : c.summaryDraft, status: c.summaryStatus, callNote: c.note || '', outcome: c.outcome || '', transferredTo: c.transferredTo || '', error: c.aiError });

export async function syncCallyzer() {
  const dbNums = await db.waNumber.findMany({ where: { active: true, NOT: { callyzerApiKey: '' } }, orderBy: { idx: 'asc' } });
  const cfgs = dbNums.map(n => ({ keyName: 'callyzerSyncedTo_' + n.id, apiKey: n.callyzerApiKey, baseUrl: n.callyzerBaseUrl }));
  const envKey = env('CALLYZER_API_KEY');
  if (envKey && !dbNums.some(n => n.callyzerApiKey === envKey)) cfgs.push({ keyName: 'callyzerSyncedTo', apiKey: envKey, baseUrl: env('CALLYZER_BASE_URL') });
  if (!cfgs.length) throw new ApiError(503, 'Not connected: Add Callyzer API key in Team & Numbers or .env');
  const to = Math.floor(Date.now() / 1000), dayStart = Math.floor(new Date(istDay() + 'T00:00:00+05:30').getTime() / 1000);
  let fetched = 0, added = 0, queued = 0, ignored = 0, skipped = 0;
  for (const cfg of cfgs) {
    const last = Number(await getSetting(cfg.keyName, '0')) || 0, rawFrom = last ? Math.max(last - 3600, to - 170 * 86400) : to - 2 * 86400, from = isSandbox(cfg.baseUrl) ? Math.max(rawFrom, dayStart) : rawFrom;
    const res = await pullCallRows(from, to, cfg);
    fetched += res.rows.length; skipped += res.skipped;
    for (const m of res.rows) {
      // Sirf CRM ki leads (Meta/WhatsApp ya LMS se bani) ki calls aayengi. Personal number ki call na save hoti hai, na uska transcript banta hai.
      const lead = await db.lead.findUnique({ where: { phone: m.clientNumber } });
      if (!lead) { ignored++; continue; }
      const ex = await db.call.findUnique({ where: { callyzerId: m.callyzerId } });
      const data = { empNumber: m.empNumber, direction: m.direction, duration: m.duration, at: m.at, recordingUrl: m.recordingUrl || ex?.recordingUrl || '', note: m.note, leadId: lead?.id || ex?.leadId || null, u: BigInt(now()) };
      const c = ex ? await db.call.update({ where: { id: ex.id }, data }) : await db.call.create({ data: { callyzerId: m.callyzerId, clientNumber: m.clientNumber, ...data } });
      if (!ex) added++;
      const actText = `${dirLabel[m.direction] || m.direction} call, ${mmss(m.duration)}${m.note ? ' — ' + m.note : ''}`;
      if (c.leadId) {
        const aid = 'cz' + hid(m.callyzerId);
        const exAct = await db.activity.findUnique({ where: { id: aid } });
        if (!exAct) await db.activity.create({ data: { id: aid, leadId: c.leadId, type: 'call', text: actText, recordingUrl: c.recordingUrl, source: 'callyzer', byName: 'Callyzer', at: m.at, u: BigInt(now()) } });
        else if (exAct.text !== actText || exAct.recordingUrl !== c.recordingUrl) await db.activity.update({ where: { id: aid }, data: { text: actText, recordingUrl: c.recordingUrl, u: BigInt(now()) } });
      }
      if (!ex && m.duration >= 15 && ['Incoming', 'Outgoing'].includes(m.direction)) { try { await db.job.create({ data: { type: 'call_ai', refId: c.id } }); await db.call.update({ where: { id: c.id }, data: { summaryStatus: 'pending' } }); queued++; } catch (e) { if (e?.code !== 'P2002') throw e; } }
      else if (m.recordingUrl && !ex?.recordingUrl) { await db.job.updateMany({ where: { refId: c.id, type: 'call_ai', status: 'queued' }, data: { runAfter: new Date() } }); }
    }
    await setSetting(cfg.keyName, String(to));
  }
  return { ok: true, fetched, added, queued, ignored, skipped };
}
let jobAutoAt = 0, jobAutoBusy = false;
export async function autoRunJobs(cooldownMs = 5000) {
  const canTranscribe = sarvamReady() || !!env('WHISPER_URL');
  const canSummarize = sarvamReady() || !!env('GEMINI_API_KEY');
  if (!canTranscribe || !canSummarize || jobAutoBusy || Date.now() - jobAutoAt < cooldownMs) return false;
  jobAutoBusy = true;
  try { await runJobs(3, 25000); return true; } catch { return false; } finally { jobAutoAt = Date.now(); jobAutoBusy = false; }
}
let czAutoAt = 0, czAutoBusy = false;
export async function autoSyncCallyzer(cooldownMs = 15000) {
  if (czAutoBusy || Date.now() - czAutoAt < cooldownMs) return false;
  czAutoBusy = true;
  try {
    await Promise.allSettled([syncCallyzer(), syncExotelCalls()]);
    autoRunJobs(5000).catch(() => {});
    return true;
  } catch { return false; } finally { czAutoAt = Date.now(); czAutoBusy = false; }
}

// ---------- AI queue ----------
const driveRecName = c => { const ist = new Date(c.at.getTime() + 19800000).toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-'); return `${c.clientNumber}_${ist}.mp3`; };
async function backupToDrive(c, buf) {
  if (c.driveFileId || !driveUploadReady() || !buf?.length) return '';
  try { const f = await driveUpload(buf, driveRecName(c)); await db.call.update({ where: { id: c.id }, data: { driveFileId: f.id } }); return f.id; } catch (e) { console.error('Drive backup error:', e.message); return ''; }
}
async function transcribeAudioBuffer(buf, name, duration = 0) {
  if (sarvamReady()) {
    try {
      const res = await sarvamTranscribe(buf, name, { duration });
      if (res?.transcript) return res.transcript;
    } catch (e) {
      if (!env('WHISPER_URL')) throw e;
    }
  }
  return whisper(buf, name);
}
async function summarizeTranscript({ leadName, direction, duration, transcript }) {
  const prompt = summaryPrompt({ leadName, direction, duration, transcript });
  if (sarvamReady()) {
    try {
      return await sarvamSummary(prompt);
    } catch (e) {
      if (!env('GEMINI_API_KEY')) throw e;
    }
  }
  return gemini(prompt);
}
async function fetchCallAudio(c) {
  let buf = null, name = 'call.mp3';
  if (c.recordingUrl) { buf = await downloadUrl(c.recordingUrl); await backupToDrive(c, buf); return { buf, name }; }
  let fid = c.driveFileId;
  if (!fid && driveReady()) { const files = await driveList(300); const used = new Set((await db.call.findMany({ where: { NOT: { driveFileId: '' } }, select: { driveFileId: true } })).map(x => x.driveFileId)); const m = matchRecording(c, files, used); if (m) { fid = m.id; name = m.name; await db.call.update({ where: { id: c.id }, data: { driveFileId: fid } }); } }
  if (!fid) return null;
  buf = await driveDownload(fid);
  return { buf, name };
}
async function processCall(callId) {
  let c = await db.call.findUnique({ where: { id: callId }, include: { lead: true } }); if (!c) return 'gone';
  if (!c.transcript) {
    const audio = await fetchCallAudio(c);
    if (!audio) return 'wait'; // recording abhi upload nahi hui
    const t = await transcribeAudioBuffer(audio.buf, audio.name, c.duration); if (!t) throw new ApiError(502, 'Transcript khaali aaya');
    c = await db.call.update({ where: { id: c.id }, data: { transcript: t }, include: { lead: true } });
  }
  if (!c.summaryDraft) { const s = await summarizeTranscript({ leadName: c.lead?.name, direction: c.direction, duration: c.duration, transcript: c.transcript }); await db.call.update({ where: { id: c.id }, data: { summaryDraft: s, summaryStatus: 'draft', aiError: '' } }); c.summaryDraft = s; }
  if (c.leadId) {
    await evaluateTextForStage(db, {
      leadId: c.leadId,
      text: `${c.transcript || ''}\n${c.summaryDraft || ''}`,
      isCall: true,
      callConnected: (Number(c.duration) || 0) > 0 || !!c.transcript,
    }).catch(() => {});
  }
  return 'done';
}
export async function runJobs(max = 5, budgetMs = 240000) {
  const t0 = Date.now(), r = { done: 0, waiting: 0, failed: 0, retry: 0 };
  await db.job.updateMany({ where: { status: 'running', startedAt: { lt: new Date(Date.now() - 15 * 60000) } }, data: { status: 'queued' } }); // atka hua job wapas
  for (let i = 0; i < max && Date.now() - t0 < budgetMs; i++) {
    const j = await db.job.findFirst({ where: { status: 'queued', runAfter: { lte: new Date() } }, orderBy: { runAfter: 'asc' } }); if (!j) break;
    const claim = await db.job.updateMany({ where: { id: j.id, status: 'queued' }, data: { status: 'running', startedAt: new Date(), attempts: { increment: 1 } } }); if (claim.count !== 1) continue; // dusre worker ne le liya
    try {
      if (j.type === 'ai_call' || j.type === 'ai_call_if_no_reply') {
        const { triggerAiOutboundCall } = await import('./exotel');
        if (j.type === 'ai_call_if_no_reply') {
          const replied = await db.waMessage.findFirst({ where: { leadId: j.refId, direction: 'in' }, select: { id: true } });
          if (!replied) await triggerAiOutboundCall({ leadId: j.refId, bypassEnabled: true, retryAttempt: j.attempts });
        } else {
          await triggerAiOutboundCall({ leadId: j.refId, bypassEnabled: true, retryAttempt: j.attempts });
        }
        await db.job.update({ where: { id: j.id }, data: { status: 'done', error: '' } });
        r.done++;
        continue;
      }
      const res = await processCall(j.refId);
      if (res === 'wait') { const age = Date.now() - (await db.call.findUnique({ where: { id: j.refId } })).at.getTime(); if (age > 24 * 3600e3) { await fail(j, 'Recording 24 ghante me nahi mili'); r.failed++; } else { await db.job.update({ where: { id: j.id }, data: { status: 'queued', runAfter: new Date(Date.now() + 60000), attempts: { decrement: 1 } } }); r.waiting++; } }
      else { await db.job.update({ where: { id: j.id }, data: { status: 'done', error: '' } }); r.done++; }
    } catch (e) {
      const msg = String(e.message || e).slice(0, 300);
      if (j.attempts + 1 >= 5 || (e.status === 503 && /Not connected/.test(msg))) { await fail(j, msg); r.failed++; } else { await db.job.update({ where: { id: j.id }, data: { status: 'queued', error: msg, runAfter: new Date(Date.now() + 5 * 60000 * (j.attempts + 1)) } }); r.retry++; }
    }
  }
  return r;
}
async function fail(j, msg) { await db.job.update({ where: { id: j.id }, data: { status: 'failed', error: msg } }); await db.call.updateMany({ where: { id: j.refId, summaryStatus: { not: 'final' } }, data: { summaryStatus: 'failed', aiError: msg } }); }

// ---------- API services ----------
export async function listCalls(user, q = {}) {
  autoRunJobs(5000).catch(() => {});
  const w = { ...(user.role === 'admin' ? {} : { lead: scope(user) }), ...(q.status ? { summaryStatus: String(q.status) } : {}), ...(q.leadId ? { leadId: String(q.leadId) } : {}) };
  return { calls: (await db.call.findMany({ where: w, include: { lead: { include: { owner: { select: { name: true } } } } }, orderBy: { at: 'desc' }, take: 300 })).map(serCall) };
}
// Salesperson edit karke confirm kare tabhi summary final + lead history me
export async function confirmSummary(user, id, b) {
  const c = await db.call.findFirst({ where: { id: String(id), ...(user.role === 'admin' ? {} : { lead: scope(user) }) } });
  if (!c) throw new ApiError(404, 'Call nahi mili (ya aapki lead ki nahi hai)');
  if (c.summaryStatus === 'final') throw bad('Summary pehle hi confirm ho chuka hai');
  if (!c.summaryDraft) throw bad('Abhi summary taiyar nahi hai');
  if (!c.leadId) throw bad('Is call ki lead nahi mili, pehle lead banao');
  const sum = text(b.summary ?? c.summaryDraft, 'Summary', { max: 4000 });
  await db.$transaction(async tx => {
    await tx.call.update({ where: { id: c.id }, data: { summaryFinal: sum, summaryStatus: 'final', confirmedById: user.id, confirmedAt: new Date(), u: BigInt(now()) } });
    await tx.activity.create({ data: { id: 'sm' + hid(c.id), leadId: c.leadId, type: 'note', text: 'Call summary (confirmed): ' + sum, source: 'callyzer', byId: user.id, byName: user.name, at: new Date(), u: BigInt(now()) } });
  });
  return { ok: true };
}
export async function transcribeCall(user, id, { force = false, mode = 'transcribe', languageCode = 'unknown' } = {}) {
  let c = await db.call.findFirst({ where: { id: String(id), ...(user.role === 'admin' ? {} : { lead: scope(user) }) }, include: { lead: { include: { owner: { select: { name: true } } } } } });
  if (!c) throw new ApiError(404, 'Call not found');
  if (!c.transcript || force) {
    const audio = await fetchCallAudio(c);
    if (!audio) throw bad('Call recording is not available yet');
    const res = sarvamReady()
      ? await sarvamTranscribe(audio.buf, audio.name, { mode, languageCode, duration: c.duration })
      : { transcript: await whisper(audio.buf, audio.name) };
    if (!res?.transcript) throw new ApiError(502, 'Transcript came back empty');
    c = await db.call.update({ where: { id: c.id }, data: { transcript: res.transcript, aiError: '', u: BigInt(now()) }, include: { lead: { include: { owner: { select: { name: true } } } } } });
  }
  if (!c.summaryDraft || force) {
    const s = await summarizeTranscript({ leadName: c.lead?.name, direction: c.direction, duration: c.duration, transcript: c.transcript });
    c = await db.call.update({
      where: { id: c.id },
      data: { summaryDraft: s, summaryStatus: c.summaryStatus === 'final' ? 'final' : 'draft', aiError: '', u: BigInt(now()) },
      include: { lead: { include: { owner: { select: { name: true } } } } },
    });
  }
  if (c.leadId) {
    await evaluateTextForStage(db, {
      leadId: c.leadId,
      text: `${c.transcript || ''}\n${c.summaryDraft || ''}`,
      isCall: true,
      callConnected: (Number(c.duration) || 0) > 0 || !!c.transcript,
      userId: user.id,
      byName: user.name || 'Auto Pipeline',
    }).catch(() => {});
  }
  return { ok: true, call: serCall(c) };
}
export async function transcribeUpload(user, { buf, name, leadId = '', mode = 'transcribe', languageCode = 'unknown', saveCall = false, duration = 0, mime = 'audio/webm' }) {
  if (!buf?.length) throw bad('Audio file is required');
  let lead = null;
  if (leadId) {
    lead = await db.lead.findFirst({ where: { id: String(leadId), ...scope(user) } });
    if (!lead) throw new ApiError(404, 'Lead not found');
  }
  let driveFileId = '';
  if (saveCall && driveUploadReady()) {
    try {
      const ist = new Date(Date.now() + 19800000).toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-');
      const recName = `${last10(lead?.phone) || 'whatsapp'}_${ist}.webm`;
      const f = await driveUpload(buf, recName, mime);
      driveFileId = f?.id || '';
    } catch (e) { console.error('Call Drive upload error:', e.message); }
  }
  let transcript = '', detectedLang = languageCode, summary = '';
  try {
    const t = await sarvamTranscribe(buf, name, { mode, languageCode });
    transcript = t.transcript || '';
    detectedLang = t.languageCode || languageCode;
    if (transcript) summary = await summarizeTranscript({ leadName: lead?.name, direction: 'Recorded', duration: Number(duration) || 0, transcript }).catch(() => '');
  } catch (e) {
    if (!saveCall) throw e;
  }
  let callId = '';
  if (saveCall) {
    const cRec = await db.call.create({
      data: {
        id: clientId('', 'c'),
        callyzerId: `wa_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        leadId: lead?.id || null,
        clientNumber: last10(lead?.phone || ''),
        direction: 'OUT',
        duration: Number(duration) || 0,
        at: new Date(),
        driveFileId,
        transcript,
        summaryDraft: summary,
        summaryStatus: summary ? 'draft' : 'pending',
        note: 'WhatsApp Call Recording',
        u: BigInt(now()),
      },
    }).catch(() => null);
    callId = cRec?.id || '';
  }
  if (lead && transcript) {
    const note = summary
      ? `Call Transcript Summary:\n${summary}\n\nTranscript:\n${transcript.slice(0, 2500)}`
      : `Call Transcript:\n${transcript.slice(0, 3000)}`;
    await db.activity.create({ data: { id: 'tr' + hid(`${lead.id}:${Date.now()}:${name}`), leadId: lead.id, type: 'call', text: note, source: 'sarvam', byId: user.id, byName: user.name, at: new Date(), u: BigInt(now()) } });
  }
  return { ok: true, driveFileId, callId, transcript, summary, languageCode: detectedLang || languageCode };
}

// ---------- Drive: match existing Drive files & back up Callyzer recordings ----------
export async function matchDrive() {
  let files = [], matched = 0, uploaded = 0;
  if (driveReady()) {
    files = await driveList(300);
    const used = new Set((await db.call.findMany({ where: { NOT: { driveFileId: '' } }, select: { driveFileId: true } })).map(x => x.driveFileId));
    for (const c of await db.call.findMany({ where: { driveFileId: '', recordingUrl: '' }, orderBy: { at: 'desc' }, take: 200 })) { const m = matchRecording(c, files, used); if (m) { used.add(m.id); await db.call.update({ where: { id: c.id }, data: { driveFileId: m.id } }); await db.job.updateMany({ where: { refId: c.id, type: 'call_ai', status: 'queued' }, data: { runAfter: new Date() } }); matched++; } }
  }
  if (driveUploadReady()) {
    for (const c of await db.call.findMany({ where: { driveFileId: '', NOT: { recordingUrl: '' } }, orderBy: { at: 'desc' }, take: 20 })) {
      try { const buf = await downloadUrl(c.recordingUrl); if (await backupToDrive(c, buf)) uploaded++; } catch {}
    }
  }
  if (!driveReady() && !driveUploadReady()) throw new ApiError(503, 'Not connected: Google Drive credentials are missing');
  return { ok: true, files: files.length, matched, uploaded };
}

// ---------- Reminders ----------
export async function runReminders() {
  const t = istDay(), due = await db.lead.findMany({ where: { stage: { notIn: ['Won', 'Lost'] }, follow: { lte: t, not: '' } }, include: { owner: { select: { name: true, active: true } } } });
  const admins = await db.user.findMany({ where: { role: 'admin', active: true }, select: { id: true } });
  let owner = 0, odCount = 0; const by = new Map();
  for (const l of due) {
    if (!l.owner?.active) continue;
    const isOd = l.follow < t;
    if (isOd) { odCount++; by.set(l.owner.name, (by.get(l.owner.name) || 0) + 1); }
    try { await db.notification.create({ data: { key: `ow:${l.id}:${t}:${isOd ? 'od' : 'td'}`, userId: l.ownerId, kind: isOd ? 'overdue' : 'today', leadId: l.id, text: `${isOd ? 'Follow-up overdue' : 'Follow-up today'}: ${l.name} (${l.follow})` } }); owner++; } catch (e) { if (e?.code !== 'P2002') throw e; }
    for (const a of admins) {
      if (a.id === l.ownerId) continue;
      try { await db.notification.create({ data: { key: `adm:${a.id}:${l.id}:${t}:${isOd ? 'od' : 'td'}`, userId: a.id, kind: isOd ? 'overdue' : 'today', leadId: l.id, text: `${isOd ? 'Follow-up overdue' : 'Follow-up today'}: ${l.name} · ${l.owner.name} (${l.follow})` } }); } catch (e) { if (e?.code !== 'P2002') throw e; }
    }
  }
  let admin = 0;
  if (odCount) for (const a of admins) { try { await db.notification.create({ data: { key: `ad:${a.id}:${t}:${odCount}`, userId: a.id, kind: 'admin_digest', text: `${odCount} follow-up overdue: ` + [...by].map(([n, c]) => `${n} ${c}`).join(', ') } }); admin++; } catch (e) { if (e?.code !== 'P2002') throw e; } }
  return { ok: true, overdue: odCount, due: due.length, ownerAlerts: owner, adminAlerts: admin };
}
let remAt = 0, remBusy = false;
async function autoReminders(cooldownMs = 15000) {
  if (remBusy || Date.now() - remAt < cooldownMs) return;
  remBusy = true;
  try { await runReminders(); } catch {} finally { remAt = Date.now(); remBusy = false; }
}
const NOTIF_RETENTION_CHOICES = new Set([1, 3, 7, 14, 30]);
const notifPurgeByUser = new Map();

export async function getNotifRetentionDays(userId) {
  const row = await db.setting.findUnique({ where: { key: `notif:retention:${userId}` } }).catch(() => null);
  const d = Number(row?.value);
  return NOTIF_RETENTION_CHOICES.has(d) ? d : 30;
}

export async function purgeOldNotifications(userId, retentionDays = 30, force = false) {
  const nowMs = Date.now();
  const prev = notifPurgeByUser.get(userId) || 0;
  if (!force && nowMs - prev < 3600_000) return 0;
  notifPurgeByUser.set(userId, nowMs);
  const days = NOTIF_RETENTION_CHOICES.has(Number(retentionDays)) ? Number(retentionDays) : 30;
  const cutoff = new Date(nowMs - days * 24 * 60 * 60 * 1000);
  const res = await db.notification.deleteMany({ where: { userId, at: { lt: cutoff } } });
  return res.count || 0;
}

export async function setNotifRetentionDays(userId, days) {
  const d = NOTIF_RETENTION_CHOICES.has(Number(days)) ? Number(days) : 30;
  await db.setting.upsert({
    where: { key: `notif:retention:${userId}` },
    update: { value: String(d) },
    create: { key: `notif:retention:${userId}`, value: String(d) },
  });
  const purged = await purgeOldNotifications(userId, d, true).catch(() => 0);
  return { ok: true, retentionDays: d, purged };
}

export async function deleteNotificationsPermanent(user, { ids = null, all = false } = {}) {
  if (all) {
    const res = await db.notification.deleteMany({ where: { userId: user.id } });
    return { ok: true, deleted: res.count || 0 };
  }
  const cleanIds = Array.isArray(ids) ? ids.map(x => String(x || '').trim()).filter(Boolean) : [];
  if (!cleanIds.length) return { ok: true, deleted: 0 };
  const res = await db.notification.deleteMany({ where: { userId: user.id, id: { in: cleanIds } } });
  return { ok: true, deleted: res.count || 0 };
}

export async function listNotifications(user, { all = false } = {}) {
  const retentionDays = await getNotifRetentionDays(user.id);
  await Promise.all([autoReminders(15000), purgeOldNotifications(user.id, retentionDays).catch(() => 0)]);
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
  const n = await db.notification.findMany({
    where: {
      userId: user.id,
      at: { gte: cutoff },
      ...(all ? {} : { kind: { not: 'dismissed' } }),
    },
    orderBy: { at: 'desc' },
    take: all ? 500 : 50,
  });
  return {
    unread: n.filter(x => !x.read).length,
    retentionDays,
    items: n.map(x => ({ id: x.id, kind: x.kind, leadId: x.leadId || '', text: x.text, read: x.read, at: x.at.toISOString() })),
  };
}
export async function markRead(user, arg = '') {
  const opts = arg && typeof arg === 'object' ? arg : { id: arg };
  const targetRead = !opts.unread;
  const cleanIds = Array.isArray(opts.ids) ? opts.ids.map(x => String(x || '').trim()).filter(Boolean) : [];
  const where = {
    userId: user.id,
    read: !targetRead,
    ...(cleanIds.length ? { id: { in: cleanIds } } : opts.id ? { id: String(opts.id) } : {}),
  };
  await db.notification.updateMany({ where, data: { read: targetRead } });
  return { ok: true };
}
export async function dismissNotifications(user, id) { await db.notification.updateMany({ where: { userId: user.id, ...(id ? { id: String(id) } : {}), kind: { not: 'dismissed' } }, data: { kind: 'dismissed', read: true } }); return { ok: true }; }

// ---------- ek hi jagah se sab chalao ----------
export async function runAll(task = 'all') {
  const out = {}, run = async (k, fn) => { if (task !== 'all' && task !== k) return; try { out[k] = await fn(); } catch (e) { out[k] = { ok: false, error: e.message }; } };
  await run('callyzer', syncCallyzer); await run('exotel', syncExotelCalls); await run('drive', matchDrive); await run('jobs', () => runJobs()); await run('reminders', runReminders);
  await run('meta', async () => { if (metaMissing().length) throw new ApiError(503, 'Not connected: ' + metaMissing().join(', ') + ' khaali hai'); if (task === 'all') { const last = Date.parse(await getSetting('metaSyncedAt')) || 0; if (Date.now() - last < 30 * 60000) return { ok: true, skipped: 'abhi 30 min nahi hue' }; } return syncMeta(); }); // Meta rate limit ke liye auto me 30 min me ek baar
  await run('sheet', () => (task === 'sheet' ? syncSheet() : autoSheet()));
  await run('pipeline_sync', () => backfillPipelineStages());
  await run('stale_leads', () => expireStaleLeads(90));
  await run('upi', async () => {
    const { recheckPendingUpiAttempts } = await import('./upipay');
    return recheckPendingUpiAttempts();
  });
  await run('pipeline_forecast', async () => {
    const { runPipelineJobs } = await import('./pipeline-queries');
    return runPipelineJobs();
  });
  return out;
}
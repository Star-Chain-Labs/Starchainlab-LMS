import crypto from 'crypto';
import { db } from './db';
import { ApiError, bad, last10, now, clientId } from './util';
import { scope, getSetting, getSalesNumbers } from './services';

const env = k => (process.env[k] || '').trim();
const hid = s => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 20);
const mmss = s => `${Math.floor(s / 60)}m ${s % 60}s`;

export const exotelMissing = () =>
  ['EXOTEL_SID', 'EXOTEL_API_KEY', 'EXOTEL_API_TOKEN', 'EXOTEL_EXOPHONE'].filter(k => !env(k));

export const exotelReady = () => exotelMissing().length === 0;

function authHeader() {
  return 'Basic ' + Buffer.from(`${env('EXOTEL_API_KEY')}:${env('EXOTEL_API_TOKEN')}`).toString('base64');
}

function baseUrl() {
  const sub = env('EXOTEL_SUBDOMAIN') || 'api.exotel.com';
  const sid = env('EXOTEL_SID');
  return `https://${sub}/v1/Accounts/${encodeURIComponent(sid)}`;
}

const toMin = (hhmm, def) => {
  const m = String(hhmm || def).match(/^(\d{2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : Number(def.slice(0, 2)) * 60;
};

export async function getCallWindow() {
  const [s, e] = await Promise.all([getSetting('callWindowStart', '10:00'), getSetting('callWindowEnd', '19:00')]);
  return { start: s || '10:00', end: e || '19:00' };
}

export function isWithinCallWindowIST(d = new Date(), start = '10:00', end = '19:00') {
  const ist = new Date(d.getTime() + 19800000);
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const s = toMin(start, '10:00'), e = toMin(end, '19:00');
  if (s <= e) return mins >= s && mins < e;
  return mins >= s || mins < e;
}

export function nextWindowStartIST(d = new Date(), start = '10:00', end = '19:00') {
  if (isWithinCallWindowIST(d, start, end)) return d;
  const ist = new Date(d.getTime() + 19800000);
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const s = toMin(start, '10:00');
  const sh = Math.floor(s / 60), sm = s % 60;
  const addDay = mins >= s ? 1 : 0;
  const targetIst = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + addDay, sh, sm, 0));
  return new Date(targetIst.getTime() - 19800000);
}

export const next10AmIST = nextWindowStartIST;

async function sendOutsideHoursWhatsApp(lead) {
  if ((await getSetting('afterHoursWaEnabled', '1')) === '0') return false;
  const tok = env('META_ACCESS_TOKEN');
  if (!tok) return false;
  const num = await db.waNumber.findFirst({ where: { idx: lead.waNumberIndex || 0, NOT: { phoneNumberId: '' } }, select: { phoneNumberId: true } });
  const pid = num?.phoneNumberId || env('WHATSAPP_PHONE_NUMBER_IDS').split(',').map(s => s.trim()).filter(Boolean)[0];
  if (!pid) return false;

  const to = (env('WHATSAPP_DEFAULT_COUNTRY_CODE') || '91') + last10(lead.phone);
  const lastIn = await db.waMessage.findFirst({ where: { leadId: lead.id, direction: 'in' }, orderBy: { at: 'desc' }, select: { at: true } }).catch(() => null);
  const windowOpen = !!lastIn && Date.now() - new Date(lastIn.at).getTime() < 864e5;
  const comp = env('COMPANY_NAME') || 'StarChain Labs';
  const greetingText = `Namaste ${lead.name || 'ji'}! Main ${comp} se bol raha hoon. Aap kis type ka software banwana chahte hain — E-commerce, MLM, Algo Bot, CRM, ERP, Smart Contract Development, Application Development, Gaming, ya kuch aur?`;

  const tplName = (await getSetting('afterHoursWaTemplate', 'hello_world')) || 'hello_world';
  const tplLang = (await getSetting('afterHoursWaLang', 'en')) || 'en';
  const payload = windowOpen
    ? { messaging_product: 'whatsapp', to, type: 'text', text: { body: greetingText } }
    : { messaging_product: 'whatsapp', to, type: 'template', template: { name: tplName, language: { code: tplLang } } };

  try {
    const r = await fetch(`https://graph.facebook.com/${env('META_GRAPH_VERSION') || 'v25.0'}/${pid}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok) return false;
    const wmid = j?.messages?.[0]?.id || clientId('', 'w');
    const body = windowOpen ? greetingText : `[Template: ${tplName}]`;
    await db.waMessage.create({
      data: { waMessageId: wmid, leadId: lead.id, numberIdx: lead.waNumberIndex || 0, phoneNumberId: pid, customerWa: to, direction: 'out', echo: false, kind: windowOpen ? 'text' : 'template', body, status: 'sent', at: new Date(), u: BigInt(now()) },
    }).catch(() => {});
    await db.activity.create({
      data: { id: clientId('', 'a'), leadId: lead.id, type: 'chat', text: windowOpen ? `WhatsApp AI: ${greetingText}` : `After-hours WhatsApp template (${tplName}) sent`, source: 'whatsapp', byName: 'WhatsApp AI', at: new Date(), u: BigInt(now()) },
    }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export async function testExotel() {
  const miss = ['EXOTEL_SID', 'EXOTEL_API_KEY', 'EXOTEL_API_TOKEN'].filter(k => !env(k));
  if (miss.length) return { ok: false, error: 'Not connected: Missing ' + miss.join(', ') };
  try {
    const r = await fetch(`${baseUrl()}/Calls.json?PageSize=1`, {
      headers: { Authorization: authHeader() },
      cache: 'no-store',
    });
    const j = await r.json().catch(() => null);
    if (!r.ok) {
      const msg = j?.RestException?.[0]?.Message || j?.RestException?.Message || `HTTP ${r.status}`;
      return { ok: false, error: `Exotel auth/API error: ${msg}` };
    }
    const exo = env('EXOTEL_EXOPHONE');
    return {
      ok: true,
      detail: exo ? `SID: ${env('EXOTEL_SID')} · ExoPhone: ${exo} · App: ${env('EXOTEL_APP_ID') || '1423364'}` : `SID: ${env('EXOTEL_SID')} (add EXOTEL_EXOPHONE to place calls)`,
    };
  } catch {
    return { ok: false, error: 'Unable to reach Exotel API' };
  }
}

async function placeFlowCall({ toPhone, customField }) {
  const sid = env('EXOTEL_SID');
  const appId = env('EXOTEL_APP_ID') || '1423364';
  const callerId = env('EXOTEL_EXOPHONE') || '08047288103';
  const appUrl = env('APP_URL').replace(/\/$/, '');
  const cbUrl = appUrl && /^https:\/\//i.test(appUrl) ? `${appUrl}/api/webhooks/exotel` : '';

  const body = new URLSearchParams({
    From: '0' + last10(toPhone),
    CallerId: callerId,
    Url: `https://my.exotel.com/${sid}/exoml/start_voice/${appId}`,
    Record: 'true',
    CustomField: String(customField || ''),
    ...(cbUrl ? { StatusCallback: cbUrl } : {}),
  });

  const r = await fetch(`${baseUrl()}/Calls/connect.json`, {
    method: 'POST',
    headers: { Authorization: authHeader(), 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    cache: 'no-store',
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.Call?.Sid) {
    const msg = j?.RestException?.[0]?.Message || j?.RestException?.Message || j?.message || `Exotel error (${r.status})`;
    throw new ApiError(502, msg);
  }
  return String(j.Call.Sid);
}

// Flow 1: Trigger AI outbound call via Exotel App Bazaar (1423364) with full guardrails
export async function triggerAiOutboundCall({ leadId, bypassEnabled = false, retryAttempt = 0 }) {
  if (!exotelReady()) return { ok: false, skipped: 'exotel_not_configured' };
  if (!bypassEnabled && (await getSetting('autoAiCallEnabled')) !== '1') return { ok: false, skipped: 'auto_ai_disabled' };

  const lead = await db.lead.findUnique({ where: { id: String(leadId || '') } });
  if (!lead) return { ok: false, skipped: 'lead_not_found' };
  if (lead.optedOut) return { ok: false, skipped: 'opted_out' };
  const to = last10(lead.phone);
  if (to.length !== 10) return { ok: false, skipped: 'invalid_phone' };
  if (retryAttempt > 2) return { ok: false, skipped: 'max_retries_reached' };

  // No duplicate calls guard (active call in last 5 min or already completed/agreed)
  const fiveMinAgo = new Date(Date.now() - 5 * 60000);
  const dup = await db.call.findFirst({
    where: {
      leadId: lead.id,
      OR: [{ at: { gte: fiveMinAgo }, duration: 0 }, { transferAgreed: true }],
    },
  });
  if (dup) return { ok: false, skipped: 'duplicate_or_already_agreed' };

  // Calling window check (default 10:00-19:00 IST) -> outside hours send approved WhatsApp template & schedule for next window start
  const win = await getCallWindow();
  if (!isWithinCallWindowIST(new Date(), win.start, win.end)) {
    await sendOutsideHoursWhatsApp(lead);
    const runAt = nextWindowStartIST(new Date(), win.start, win.end);
    try {
      await db.job.create({ data: { type: 'ai_call_if_no_reply', refId: lead.id, runAfter: runAt, attempts: retryAttempt } });
    } catch {}
    await db.lead.update({ where: { id: lead.id }, data: { aiCallStatus: 'scheduled_after_hours', u: BigInt(now()) } }).catch(() => {});
    return { ok: true, scheduledFor: runAt.toISOString(), whatsappSent: true };
  }

  const tempId = 'pending_' + clientId('', 'c');
  const rec = await db.call.create({
    data: {
      callyzerId: tempId,
      leadId: lead.id,
      clientNumber: to,
      direction: 'Outgoing',
      duration: 0,
      at: new Date(),
      note: 'AI Outbound Call initiated',
      summaryStatus: 'calling',
      retryCount: retryAttempt,
      u: BigInt(now()),
    },
  });

  try {
    const callSid = await placeFlowCall({ toPhone: to, customField: rec.id });
    const callyzerId = 'exo_' + callSid;
    await db.call.update({ where: { id: rec.id }, data: { callyzerId, u: BigInt(now()) } });
    await db.activity.create({
      data: { id: 'cz' + hid(callyzerId), leadId: lead.id, type: 'call', text: 'AI Outbound Call (Initiated / Ringing)', source: 'exotel', byName: 'Exotel AI', at: new Date(), u: BigInt(now()) },
    }).catch(() => {});
    await db.lead.update({ where: { id: lead.id }, data: { aiCallStatus: 'calling', u: BigInt(now()) } });
    return { ok: true, callSid, callId: rec.id };
  } catch (e) {
    await db.call.update({ where: { id: rec.id }, data: { summaryStatus: 'failed', aiError: e.message.slice(0, 200), u: BigInt(now()) } }).catch(() => {});
    const waSent = await sendOutsideHoursWhatsApp(lead).catch(() => false);
    await db.lead.update({ where: { id: lead.id }, data: { aiCallStatus: waSent ? 'wa_fallback' : 'call_failed', u: BigInt(now()) } }).catch(() => {});
    if (waSent) return { ok: true, fallback: 'whatsapp', error: e.message };
    throw e;
  }
}

export async function startTestCall(user, phone) {
  if (!exotelReady()) throw new ApiError(503, 'Not connected: Missing ' + exotelMissing().join(', '));
  const to = last10(phone);
  if (to.length !== 10) throw bad('Enter a valid 10-digit phone number for Test Call');
  const callSid = await placeFlowCall({ toPhone: to, customField: `test_${user.id}_${Date.now()}` });
  return { ok: true, callSid, to };
}

export async function getConnectSalesDestinations({ callSid = '', customField = '' }) {
  let c = null;
  if (customField && !String(customField).startsWith('test_')) {
    c = await db.call.findUnique({ where: { id: String(customField) } }).catch(() => null);
  }
  if (!c && callSid) {
    c = await db.call.findUnique({ where: { callyzerId: 'exo_' + String(callSid) } }).catch(() => null);
  }

  // Only connect sales if lead agreed (or if it's a manual test_ call)
  const isTest = String(customField).startsWith('test_');
  if (!isTest && !c?.transferAgreed) {
    return { fetch_after_attempt: false, destination: { numbers: [] } };
  }

  // Only connect sales 10am - 7pm IST; outside hours do not ring sales
  const win = await getCallWindow();
  if (!isTest && !isWithinCallWindowIST(new Date(), win.start, win.end)) {
    if (c?.leadId) {
      const lead = await db.lead.findUnique({ where: { id: c.leadId } });
      if (lead) await sendOutsideHoursWhatsApp(lead);
    }
    return { fetch_after_attempt: false, destination: { numbers: [] } };
  }

  // If lead belongs to a specific salesperson with a registered number (e.g. Harshit 9232833441), connect ONLY to them
  if (!isTest && c?.leadId) {
    const lead = await db.lead.findUnique({ where: { id: c.leadId }, select: { ownerId: true } }).catch(() => null);
    if (lead?.ownerId) {
      const ownerNum = await db.waNumber.findFirst({
        where: { ownerId: lead.ownerId, active: true, NOT: { display: '' } },
        select: { display: true },
      }).catch(() => null);
      const owner10 = last10(ownerNum?.display || '');
      if (owner10.length === 10) {
        return {
          fetch_after_attempt: false,
          destination: {
            numbers: ['+91' + owner10],
            timeout: 25,
            sequential: true,
            record: true,
          },
        };
      }
    }
  }

  const sales = await getSalesNumbers();
  const fallback = last10(env('EXOTEL_ADMIN_FALLBACK') || '09232833441');
  const raw = [sales.SALES_1, sales.SALES_2, sales.SALES_3, sales.SALES_4, fallback]
    .map(last10)
    .filter(n => n.length === 10);
  const numbers = [...new Set(raw)].map(n => '+91' + n);

  return {
    fetch_after_attempt: false,
    destination: {
      numbers,
      timeout: 25,
      sequential: true,
      record: true,
    },
  };
}

// Legacy direct 2-leg bridge call (used from AutoCallModal Direct Exotel mode)
export async function startExotelCall(user, { leadId, agentPhone = '' }) {
  const miss = exotelMissing();
  if (miss.length) throw new ApiError(503, 'Not connected: Missing ' + miss.join(', '));

  const lead = await db.lead.findFirst({ where: { id: String(leadId || ''), ...scope(user) } });
  if (!lead) throw new ApiError(404, 'Lead not found');
  if (lead.optedOut) throw bad('This lead has opted out (Do Not Call)');
  const to = last10(lead.phone);
  if (to.length !== 10) throw bad('Lead phone number is invalid');

  let from = last10(agentPhone);
  if (from.length !== 10) {
    const num = await db.waNumber.findFirst({ where: { ownerId: user.id, active: true }, select: { display: true } });
    from = last10(num?.display || '');
  }
  if (from.length !== 10) throw bad('Enter your 10-digit agent mobile number (to ring first)');

  const appUrl = env('APP_URL').replace(/\/$/, '');
  const cbUrl = appUrl && /^https:\/\//i.test(appUrl) ? `${appUrl}/api/webhooks/exotel` : '';
  const body = new URLSearchParams({
    From: '0' + from,
    To: '0' + to,
    CallerId: env('EXOTEL_EXOPHONE'),
    Record: 'true',
    CustomField: lead.id,
    ...(cbUrl ? { StatusCallback: cbUrl } : {}),
  });

  const r = await fetch(`${baseUrl()}/Calls/connect.json`, {
    method: 'POST',
    headers: { Authorization: authHeader(), 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    cache: 'no-store',
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.Call?.Sid) {
    const msg = j?.RestException?.[0]?.Message || j?.RestException?.Message || j?.message || `Exotel error (${r.status})`;
    throw new ApiError(502, msg);
  }

  const callSid = String(j.Call.Sid);
  const callyzerId = 'exo_' + callSid;
  await db.call.upsert({
    where: { callyzerId },
    update: { empNumber: from, clientNumber: to, direction: 'Outgoing', leadId: lead.id, u: BigInt(now()) },
    create: { callyzerId, leadId: lead.id, empNumber: from, clientNumber: to, direction: 'Outgoing', duration: 0, at: new Date(), note: 'Exotel Cloud Call initiated', u: BigInt(now()) },
  });
  await db.activity.create({
    data: { id: 'cz' + hid(callyzerId), leadId: lead.id, type: 'call', text: `Outgoing Exotel call (Ringing +91 ${from} -> +91 ${to})`, source: 'exotel', byId: user.id, byName: user.name, at: new Date(), u: BigInt(now()) },
  }).catch(() => {});

  return { ok: true, callSid, leadId: lead.id, from, to };
}

export async function processExotelWebhook(p = {}) {
  const sid = String(p.CallSid || p.Sid || '').trim();
  if (!sid) return { ok: true, ignored: true };
  const callyzerId = 'exo_' + sid;
  const to = last10(p.CallTo || p.To || '');
  const from = last10(p.CallFrom || p.From || '');
  const dialWhom = last10(p.DialWhomNumber || '');
  const dur = Math.max(0, Math.round(Number(p.DialCallDuration || p.ConversationDuration || p.Duration || 0) || 0));
  const rec = String(p.RecordingUrl || '').trim();
  const status = String(p.Status || p.CallStatus || '').trim();
  const custom = String(p.CustomField || '').trim();

  let ex = custom && !custom.startsWith('test_') ? await db.call.findUnique({ where: { id: custom } }).catch(() => null) : null;
  if (!ex) ex = await db.call.findUnique({ where: { callyzerId } }).catch(() => null);

  let lead = ex?.leadId ? await db.lead.findUnique({ where: { id: ex.leadId } }) : null;
  if (!lead && custom && !custom.startsWith('test_')) lead = await db.lead.findUnique({ where: { id: custom } }).catch(() => null);
  if (!lead && to.length === 10) lead = await db.lead.findUnique({ where: { phone: to } });
  if (!lead && from.length === 10) lead = await db.lead.findUnique({ where: { phone: from } });

  const transferredTo = dialWhom || ex?.transferredTo || '';
  const c = ex
    ? await db.call.update({
        where: { id: ex.id },
        data: {
          callyzerId,
          duration: dur || ex.duration,
          recordingUrl: rec || ex.recordingUrl,
          transferredTo,
          note: status ? `Exotel: ${status}` : ex.note,
          summaryStatus: ex.summaryStatus === 'calling' ? (rec ? 'pending' : 'none') : ex.summaryStatus,
          leadId: lead?.id || ex.leadId,
          u: BigInt(now()),
        },
      })
    : await db.call.create({
        data: {
          callyzerId,
          leadId: lead?.id || null,
          empNumber: from,
          clientNumber: to || from,
          direction: String(p.Direction || 'Outgoing'),
          duration: dur,
          at: new Date(),
          recordingUrl: rec,
          transferredTo,
          note: status ? `Exotel: ${status}` : 'Exotel Call',
          u: BigInt(now()),
        },
      });

  if (c.leadId) {
    const aid = 'cz' + hid(callyzerId);
    const actText = `${c.direction} Exotel call, ${mmss(c.duration)}${status ? ` (${status})` : ''}${transferredTo ? ` · Transferred to ${transferredTo}` : ''}${c.outcome ? ` · Outcome: ${c.outcome}` : ''}`;
    const exAct = await db.activity.findUnique({ where: { id: aid } });
    if (!exAct) {
      await db.activity.create({
        data: { id: aid, leadId: c.leadId, type: 'call', text: actText, recordingUrl: c.recordingUrl, source: 'exotel', byName: 'Exotel', at: c.at, u: BigInt(now()) },
      });
    } else {
      await db.activity.update({ where: { id: aid }, data: { text: actText, recordingUrl: c.recordingUrl, u: BigInt(now()) } });
    }
    await db.lead.update({
      where: { id: c.leadId },
      data: { aiCallStatus: status || 'completed', ...(transferredTo ? { transferredTo } : {}), u: BigInt(now()) },
    }).catch(() => {});
  }

  // Max 2 retries if call was not answered / busy / failed
  if (/no-answer|busy|failed/i.test(status) && c.leadId && (c.retryCount || 0) < 2) {
    const nextTry = (c.retryCount || 0) + 1;
    const win = await getCallWindow();
    const soon = new Date(Date.now() + 15 * 60000);
    const runAfter = isWithinCallWindowIST(soon, win.start, win.end) ? soon : nextWindowStartIST(soon, win.start, win.end);
    try {
      await db.job.create({ data: { type: 'ai_call', refId: c.leadId, runAfter, attempts: nextTry } });
    } catch {}
  }

  if (c.recordingUrl && !c.transcript) {
    try {
      await db.job.create({ data: { type: 'call_ai', refId: c.id } });
      await db.call.update({ where: { id: c.id }, data: { summaryStatus: 'pending' } });
    } catch {}
  }
  return { ok: true, callId: c.id, hasRecording: !!c.recordingUrl, transferredTo };
}

// Pull recent Exotel calls (like Callyzer sync) so iOS/Exotel calls on CRM leads appear automatically in Calls
export async function syncExotelCalls() {
  if (!exotelReady()) return { ok: false, skipped: 'exotel_not_configured' };
  const r = await fetch(`${baseUrl()}/Calls.json?PageSize=50`, {
    headers: { Authorization: authHeader() },
    cache: 'no-store',
  });
  const j = await r.json().catch(() => null);
  if (!r.ok) {
    const msg = j?.RestException?.[0]?.Message || j?.RestException?.Message || `HTTP ${r.status}`;
    throw new ApiError(502, `Exotel sync error: ${msg}`);
  }
  const rows = Array.isArray(j?.Calls) ? j.Calls : [];
  let added = 0, updated = 0, queued = 0, ignored = 0;

  for (const row of rows) {
    const sid = String(row?.Sid || '').trim();
    if (!sid) continue;
    const callyzerId = 'exo_' + sid;
    const from = last10(row.From || '');
    const to = last10(row.To || '');
    const dialWhom = last10(row.DialWhomNumber || '');

    let lead = to.length === 10 ? await db.lead.findUnique({ where: { phone: to } }) : null;
    let empNumber = dialWhom || from;
    if (!lead && from.length === 10) {
      lead = await db.lead.findUnique({ where: { phone: from } });
      empNumber = dialWhom || to;
    }
    if (!lead) { ignored++; continue; }

    const dur = Math.max(0, Math.round(Number(row.Duration || row.ConversationDuration || 0) || 0));
    const rec = String(row.RecordingUrl || '').trim();
    const status = String(row.Status || '').trim();
    const dir = /in/i.test(String(row.Direction || '')) ? 'Incoming' : 'Outgoing';
    const at = row.StartTime || row.DateCreated ? new Date(row.StartTime || row.DateCreated) : new Date();
    const validAt = Number.isNaN(at.getTime()) ? new Date() : at;
    const note = status ? `Exotel: ${status}` : 'Exotel Call';

    const ex = await db.call.findUnique({ where: { callyzerId } });
    const data = {
      empNumber,
      clientNumber: last10(lead.phone),
      direction: dir,
      duration: dur || ex?.duration || 0,
      at: ex?.at || validAt,
      recordingUrl: rec || ex?.recordingUrl || '',
      transferredTo: dialWhom || ex?.transferredTo || '',
      note,
      leadId: lead.id,
      u: BigInt(now()),
    };
    const c = ex
      ? await db.call.update({ where: { id: ex.id }, data })
      : await db.call.create({ data: { callyzerId, ...data } });
    if (ex) updated++; else added++;

    const aid = 'cz' + hid(callyzerId);
    const actText = `${dir} Exotel call, ${mmss(c.duration)}${status ? ` (${status})` : ''}${c.transferredTo ? ` · Transferred to ${c.transferredTo}` : ''}`;
    const exAct = await db.activity.findUnique({ where: { id: aid } });
    if (!exAct) {
      await db.activity.create({
        data: { id: aid, leadId: lead.id, type: 'call', text: actText, recordingUrl: c.recordingUrl, source: 'exotel', byName: 'Exotel', at: c.at, u: BigInt(now()) },
      }).catch(() => {});
    } else if (exAct.text !== actText || exAct.recordingUrl !== c.recordingUrl) {
      await db.activity.update({ where: { id: aid }, data: { text: actText, recordingUrl: c.recordingUrl, u: BigInt(now()) } }).catch(() => {});
    }

    if (c.recordingUrl && !c.transcript && c.summaryStatus !== 'done' && c.summaryStatus !== 'pending') {
      try {
        await db.job.create({ data: { type: 'call_ai', refId: c.id } });
        await db.call.update({ where: { id: c.id }, data: { summaryStatus: 'pending' } });
        queued++;
      } catch {}
    }
  }
  return { ok: true, fetched: rows.length, added, updated, queued, ignored };
}

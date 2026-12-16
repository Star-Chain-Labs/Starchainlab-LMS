import crypto from 'crypto';
import { db } from './db';
import { ApiError, bad, last10, now } from './util';
import { scope } from './services';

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
      detail: exo ? `SID: ${env('EXOTEL_SID')} · ExoPhone: ${exo}` : `SID: ${env('EXOTEL_SID')} (add EXOTEL_EXOPHONE to place calls)`,
    };
  } catch {
    return { ok: false, error: 'Unable to reach Exotel API' };
  }
}

export async function startExotelCall(user, { leadId, agentPhone = '' }) {
  const miss = exotelMissing();
  if (miss.length) throw new ApiError(503, 'Not connected: Missing ' + miss.join(', '));

  const lead = await db.lead.findFirst({ where: { id: String(leadId || ''), ...scope(user) } });
  if (!lead) throw new ApiError(404, 'Lead not found');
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
    headers: {
      Authorization: authHeader(),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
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
    create: {
      callyzerId,
      leadId: lead.id,
      empNumber: from,
      clientNumber: to,
      direction: 'Outgoing',
      duration: 0,
      at: new Date(),
      note: 'Exotel Cloud Call initiated',
      u: BigInt(now()),
    },
  });

  return { ok: true, callSid, leadId: lead.id, from, to };
}

export async function processExotelWebhook(p = {}) {
  const sid = String(p.CallSid || p.Sid || '').trim();
  if (!sid) return { ok: true, ignored: true };
  const callyzerId = 'exo_' + sid;
  const to = last10(p.CallTo || p.To || '');
  const from = last10(p.CallFrom || p.From || '');
  const dur = Math.max(0, Math.round(Number(p.DialCallDuration || p.ConversationDuration || p.Duration || 0) || 0));
  const rec = String(p.RecordingUrl || '').trim();
  const status = String(p.Status || p.CallStatus || '').trim();
  const leadIdHint = String(p.CustomField || '').trim();

  let lead = leadIdHint ? await db.lead.findUnique({ where: { id: leadIdHint } }) : null;
  if (!lead && to.length === 10) lead = await db.lead.findUnique({ where: { phone: to } });
  if (!lead && from.length === 10) lead = await db.lead.findUnique({ where: { phone: from } });

  const ex = await db.call.findUnique({ where: { callyzerId } });
  const c = ex
    ? await db.call.update({
        where: { id: ex.id },
        data: {
          duration: dur || ex.duration,
          recordingUrl: rec || ex.recordingUrl,
          note: status ? `Exotel: ${status}` : ex.note,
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
          note: status ? `Exotel: ${status}` : 'Exotel Call',
          u: BigInt(now()),
        },
      });

  if (c.leadId) {
    const aid = 'cz' + hid(callyzerId);
    const actText = `${c.direction} Exotel call, ${mmss(c.duration)}${status ? ` (${status})` : ''}`;
    const exAct = await db.activity.findUnique({ where: { id: aid } });
    if (!exAct) {
      await db.activity.create({
        data: { id: aid, leadId: c.leadId, type: 'call', text: actText, recordingUrl: c.recordingUrl, source: 'exotel', byName: 'Exotel', at: c.at, u: BigInt(now()) },
      });
    } else {
      await db.activity.update({
        where: { id: aid },
        data: { text: actText, recordingUrl: c.recordingUrl, u: BigInt(now()) },
      });
    }
  }

  if (c.recordingUrl && !c.transcript) {
    try {
      await db.job.create({ data: { type: 'call_ai', refId: c.id } });
      await db.call.update({ where: { id: c.id }, data: { summaryStatus: 'pending' } });
    } catch {}
  }
  return { ok: true, callId: c.id, hasRecording: !!c.recordingUrl };
}

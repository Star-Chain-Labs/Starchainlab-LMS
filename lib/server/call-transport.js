import { db } from '@/lib/server/db';
import { ApiError, bad, clientId, last10, now } from '@/lib/server/util';
import { scope } from '@/lib/server/services';
import { callingFetch } from '@/lib/server/calling';
import { exotelMissing } from '@/lib/server/exotel';
import { canPlaceAiCall, markAiCallEnded, markAiCallStarted, normalizePhoneE164 } from '@/lib/server/ai-voice-guardrails';
import { buildLeadContextPack } from '@/lib/server/ai-voice-context';

class WhatsAppTransport {
  async dial({ user, lead, phone10, e164 }) {
    const gate = await canPlaceAiCall({ phone: phone10, trigger: 'manual' });
    if (!gate.allowed) {
      return { ok: false, provider: 'whatsapp', status: 'failed', reason: gate.reason };
    }
    const status = await callingFetch(`/calling/session/status?userId=${encodeURIComponent(user.id)}`, {
      method: 'GET',
      userId: user.id,
    }).catch(() => null);
    if (!status || status.state !== 'connected') {
      return { ok: false, provider: 'whatsapp', status: 'failed', reason: 'whatsapp_session_disconnected' };
    }
    if (status.activeCall) {
      return { ok: false, provider: 'whatsapp', status: 'failed', reason: 'worker_busy_on_another_call' };
    }
    await buildLeadContextPack({ phone: phone10, leadId: lead?.id || '' });
    const data = await callingFetch('/calling/call', {
      method: 'POST',
      userId: user.id,
      body: { phone: phone10, leadId: lead?.id || '', mode: 'ai' },
    });
    if (!data?.callId) {
      return { ok: false, provider: 'whatsapp', status: 'failed', reason: data?.error || 'calling_service_error' };
    }
    await markAiCallStarted(phone10, data.callId);
    return {
      ok: true,
      provider: 'whatsapp',
      callId: data.callId,
      dbId: data.dbId || '',
      wsPath: data.wsPath || '',
      phone: e164,
      status: 'ringing',
    };
  }

  async hangup({ user, callId, phone10 }) {
    const res = await callingFetch('/calling/hangup', {
      method: 'POST',
      userId: user.id,
      body: { callId },
    });
    if (phone10) await markAiCallEnded(phone10).catch(() => {});
    return { ok: Boolean(res?.ok), provider: 'whatsapp', status: 'ended' };
  }
}

class ExotelTransport {
  async dial({ user, lead, phone10, e164 }) {
    const miss = exotelMissing();
    if (miss.length) {
      return { ok: false, provider: 'exotel', status: 'failed', reason: `missing_exotel_config: ${miss.join(', ')}` };
    }
    const sid = (process.env.EXOTEL_SID || '').trim();
    const apiKey = (process.env.EXOTEL_API_KEY || '').trim();
    const apiToken = (process.env.EXOTEL_API_TOKEN || '').trim();
    const exophone = (process.env.EXOTEL_EXOPHONE || '').trim();
    const sub = (process.env.EXOTEL_SUBDOMAIN || 'api.exotel.com').trim();
    const appId = (process.env.EXOTEL_AI_APP_ID || process.env.EXOTEL_APP_ID || '').trim();
    const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    const cbUrl = appUrl && /^https:\/\//i.test(appUrl) ? `${appUrl}/api/webhooks/exotel` : '';

    const callyzerId = `exo_ai_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const callRow = await db.call.create({
      data: {
        callyzerId,
        leadId: lead?.id || null,
        empNumber: exophone,
        clientNumber: phone10,
        direction: 'Outgoing',
        duration: 0,
        at: new Date(),
        source: 'exotel_ai',
        status: 'Queued',
        note: 'Exotel AI Call queued',
        u: BigInt(now()),
      },
    });

    const params = new URLSearchParams({
      From: `0${phone10}`,
      CallerId: exophone,
      Record: 'true',
      CustomField: callRow.id,
      ...(cbUrl ? { StatusCallback: cbUrl } : {}),
      ...(appId ? { Url: `http://my.exotel.com/${sid}/exoml/start_voice/${appId}` } : {}),
    });

    const auth = 'Basic ' + Buffer.from(`${apiKey}:${apiToken}`).toString('base64');
    const r = await fetch(`https://${sub}/v1/Accounts/${encodeURIComponent(sid)}/Calls/connect.json`, {
      method: 'POST',
      headers: { Authorization: auth, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params,
      cache: 'no-store',
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.Call?.Sid) {
      const msg = j?.RestException?.[0]?.Message || j?.RestException?.Message || j?.message || `Exotel error (${r.status})`;
      await db.call.update({ where: { id: callRow.id }, data: { status: 'Failed', aiError: msg, u: BigInt(now()) } }).catch(() => {});
      return { ok: false, provider: 'exotel', status: 'failed', reason: msg };
    }
    const callSid = String(j.Call.Sid);
    await db.call.update({
      where: { id: callRow.id },
      data: { callyzerId: `exo_${callSid}`, status: 'Ringing', u: BigInt(now()) },
    }).catch(() => {});

    return { ok: true, provider: 'exotel', callId: callSid, dbId: callRow.id, phone: e164, status: 'ringing' };
  }

  async hangup({ callId }) {
    if (!callId) return { ok: false, provider: 'exotel', reason: 'callId required' };
    await db.call.updateMany({
      where: { callyzerId: `exo_${callId}` },
      data: { status: 'Completed', endedAt: new Date(), u: BigInt(now()) },
    }).catch(() => {});
    return { ok: true, provider: 'exotel', status: 'ended' };
  }
}

export function getCallTransport(provider) {
  return String(provider || 'whatsapp').toLowerCase() === 'exotel'
    ? new ExotelTransport()
    : new WhatsAppTransport();
}

export async function dispatchUnifiedCall(user, { leadId = '', phone = '', provider = 'whatsapp', action = 'dial', callId = '' }) {
  if (!user?.id) throw new ApiError(401, 'Unauthorized');
  const prov = String(provider || 'whatsapp').toLowerCase() === 'exotel' ? 'exotel' : 'whatsapp';
  const transport = getCallTransport(prov);

  if (action === 'hangup') {
    const out = await transport.hangup({ user, callId, phone10: last10(phone) });
    await db.activity.create({
      data: {
        id: clientId('', 'a'),
        leadId: leadId || null,
        type: 'call_audit',
        text: `Audit: ${user.name || user.role} ended ${prov} call (${callId || phone})`,
        source: prov,
        byId: user.id,
        byName: user.name || 'User',
        at: new Date(),
        u: BigInt(now()),
      },
    }).catch(() => {});
    return out;
  }

  let lead = null;
  if (leadId) {
    lead = await db.lead.findFirst({ where: { id: String(leadId), ...scope(user) } });
    if (!lead) throw new ApiError(404, 'Lead not found or access denied');
  }
  const rawPhone = lead?.phone || phone;
  const e164 = normalizePhoneE164(rawPhone);
  const p10 = last10(e164);
  if (!e164 || p10.length !== 10) {
    throw bad('Valid 10-digit or +91 phone number is required');
  }
  if (!lead) {
    lead = await db.lead.findFirst({ where: { phone: p10, ...scope(user) } }).catch(() => null);
  }
  if (lead?.doNotCall || lead?.optedOut) {
    throw new ApiError(403, 'Blocked: This number is marked Do-Not-Call / Opted Out');
  }

  const result = await transport.dial({ user, lead, phone10: p10, e164 });
  await db.activity.create({
    data: {
      id: clientId('', 'a'),
      leadId: lead?.id || null,
      type: 'call_audit',
      text: `Audit: ${user.name || user.role} initiated ${prov} AI call to ${e164} -> ${result.ok ? result.status : `failed (${result.reason})`}`,
      source: prov,
      byId: user.id,
      byName: user.name || 'User',
      at: new Date(),
      u: BigInt(now()),
    },
  }).catch(() => {});

  return {
    ...result,
    phone: e164,
    lead: lead ? { id: lead.id, name: lead.name, stage: lead.stage, optedOut: Boolean(lead.optedOut), doNotCall: Boolean(lead.doNotCall) } : null,
  };
}

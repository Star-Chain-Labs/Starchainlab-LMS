import { NextResponse } from 'next/server';
import { createHmac } from 'node:crypto';
import { currentUser } from '@/lib/server/auth';
import { buildLeadContextPack } from '@/lib/server/ai-voice-context';
import { canPlaceAiCall, markAiCallEnded, markAiCallStarted, phone10, recordMissedCallAndCheckTrigger } from '@/lib/server/ai-voice-guardrails';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

import { callingFetch } from '@/lib/server/calling';

function internalSecret() {
  return process.env.CALLING_SERVICE_SECRET || createHmac('sha256', process.env.AUTH_SECRET || 'dev-calling-secret').update('calling').digest('hex');
}

export async function POST(req) {
  try {
    const body = await req.json().catch(() => ({}));
    const hdrSecret = req.headers.get('x-internal-secret') || '';
    const isInternal = hdrSecret && hdrSecret === internalSecret();
    const session = isInternal ? null : await currentUser(req);
    if (!isInternal && !session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const trigger = String(body.trigger || 'manual');
    const p10 = phone10(body.phone);
    if (p10.length !== 10) {
      return NextResponse.json({ error: 'Valid 10-digit phone is required' }, { status: 400 });
    }

    if (trigger === 'missed_call') {
      const missed = await recordMissedCallAndCheckTrigger({ phone: p10 });
      console.log(`[missed-call] phone=${missed.phone ? `${missed.phone.slice(0,5)}******${missed.phone.slice(-2)}` : p10} count=${missed.count}/${missed.threshold} shouldTrigger=${missed.shouldTrigger}`);
      if (!missed.shouldTrigger) {
        return NextResponse.json({ ok: true, triggered: false, reason: 'below_missed_threshold', count: missed.count, threshold: missed.threshold });
      }
    }

    const forceTest = Boolean(body.forceTest && session?.role === 'admin');
    const gate = await canPlaceAiCall({ phone: p10, trigger, forceTest });
    console.log(`[wa-call-trace] step=rules_checked trigger=${trigger} phone=${p10.slice(0,2)}******${p10.slice(-2)} allowed=${gate.allowed} reason=${gate.reason}`);
    if (!gate.allowed) {
      return NextResponse.json({ ok: false, triggered: false, reason: gate.reason }, { status: 200 });
    }

    const contextPack = await buildLeadContextPack({ phone: p10, leadId: gate.leadId });
    const userId = String(body.userId || session?.id || 'admin');

    // Check worker & WhatsApp session before dialing
    let sessStatus = null;
    try {
      sessStatus = await callingFetch(`/calling/session/status?userId=${encodeURIComponent(userId)}`, { method: 'GET', userId });
    } catch (e) {
      console.log(`[wa-call-trace] step=session_checked worker=offline err=${e.message}`);
      return NextResponse.json({ ok: false, triggered: false, reason: 'worker_offline' }, { status: 200 });
    }
    console.log(`[wa-call-trace] step=session_checked worker=online state=${sessStatus?.state} activeCall=${Boolean(sessStatus?.activeCall)}`);
    if (sessStatus?.state !== 'connected') {
      return NextResponse.json({ ok: false, triggered: false, reason: 'whatsapp_session_disconnected' }, { status: 200 });
    }
    if (sessStatus?.activeCall) {
      return NextResponse.json({ ok: false, triggered: false, reason: 'worker_busy_on_another_call' }, { status: 200 });
    }

    console.log(`[wa-call-trace] step=dialing phone=${p10.slice(0,2)}******${p10.slice(-2)}`);
    let callData;
    try {
      callData = await callingFetch('/calling/call', {
        method: 'POST',
        userId,
        body: { phone: p10, leadId: gate.leadId || body.leadId || '', mode: 'ai' },
      });
    } catch (e) {
      await markAiCallEnded(p10).catch(() => {});
      console.log(`[wa-call-trace] step=result ok=false reason=${e.message}`);
      const errMsg = e.message || 'Calling service unavailable';
      return NextResponse.json({ ok: false, triggered: false, reason: errMsg, error: errMsg, contextCached: true }, { status: e.status || 502 });
    }
    if (!callData?.callId) {
      await markAiCallEnded(p10).catch(() => {});
      console.log(`[wa-call-trace] step=result ok=false reason=no_call_id`);
      const errMsg = callData?.error || 'Calling service unavailable';
      return NextResponse.json({ ok: false, triggered: false, reason: errMsg, error: errMsg, contextCached: true }, { status: 502 });
    }

    await markAiCallStarted(p10, callData.callId);
    console.log(`[wa-call-trace] step=result ok=true callId=${callData.callId}`);
    return NextResponse.json({
      ok: true,
      triggered: true,
      callId: callData.callId,
      wsPath: callData.wsPath,
      contextCacheHit: contextPack.cacheHit,
      leadName: contextPack.lead?.name || p10,
    });
  } catch (e) {
    return NextResponse.json({ error: e.message || 'Internal error' }, { status: 500 });
  }
}

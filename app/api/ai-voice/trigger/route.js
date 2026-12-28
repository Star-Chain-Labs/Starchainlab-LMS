import { NextResponse } from 'next/server';
import { createHmac } from 'node:crypto';
import { currentUser } from '@/lib/server/auth';
import { buildLeadContextPack } from '@/lib/server/ai-voice-context';
import { canPlaceAiCall, markAiCallStarted, phone10, recordMissedCallAndCheckTrigger } from '@/lib/server/ai-voice-guardrails';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

import { callingFetch } from '@/lib/server/calling';
import { attachAiVoiceToCall } from '@/server/ai-call-orchestrator.mjs';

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
      if (!missed.shouldTrigger) {
        return NextResponse.json({ ok: true, triggered: false, reason: 'below_missed_threshold', count: missed.count, threshold: missed.threshold });
      }
    }

    const forceTest = Boolean(body.forceTest && session?.role === 'admin');
    const gate = await canPlaceAiCall({ phone: p10, trigger, forceTest });
    if (!gate.allowed) {
      return NextResponse.json({ ok: false, triggered: false, reason: gate.reason }, { status: 200 });
    }

    const contextPack = await buildLeadContextPack({ phone: p10, leadId: gate.leadId });
    const userId = String(body.userId || session?.id || 'admin');

    let callData;
    try {
      callData = await callingFetch('/calling/call', {
        method: 'POST',
        userId,
        body: { phone: p10, leadId: gate.leadId || body.leadId || '', mode: 'ai' },
      });
    } catch (e) {
      return NextResponse.json({ ok: false, error: e.message || 'Calling service unavailable', contextCached: true }, { status: e.status || 502 });
    }
    if (!callData?.callId) {
      return NextResponse.json({ ok: false, error: callData?.error || 'Calling service unavailable', contextCached: true }, { status: 502 });
    }

    if (callData.wsPath) {
      attachAiVoiceToCall({ callId: callData.callId, wsPath: callData.wsPath, lead: contextPack.lead || { phone: p10 } });
    }

    await markAiCallStarted(p10, callData.callId);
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

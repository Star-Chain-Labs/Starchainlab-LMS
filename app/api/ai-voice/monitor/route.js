import { NextResponse } from 'next/server';
import { db as prisma } from '@/lib/server/db';
import { currentUser } from '@/lib/server/auth';
import { getAiVoiceConfig } from '@/lib/server/ai-voice-config';
import { redisGet, redisSet } from '@/lib/server/upstash';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req) {
  const session = await currentUser(req);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const weekAgo = new Date(Date.now() - 7 * 86400000);
  const where = session.role === 'admin' ? { at: { gte: weekAgo }, source: 'wa_calling' } : { at: { gte: weekAgo }, source: 'wa_calling', lead: { ownerId: session.id } };

  const [calls, cfg, unansweredCount, correctionsCount] = await Promise.all([
    prisma.call.findMany({
      where,
      orderBy: { at: 'desc' },
      take: 30,
      include: { lead: { select: { id: true, name: true, phone: true, stage: true } } },
    }).catch(() => []),
    getAiVoiceConfig(),
    prisma.setting.findUnique({ where: { key: 'ai_voice_unanswered_q' } }).then(r => {
      try { const a = JSON.parse(r?.value || '[]'); return Array.isArray(a) ? a.length : 0; } catch { return 0; }
    }).catch(() => 0),
    prisma.setting.findUnique({ where: { key: 'ai_voice_feedback' } }).then(r => {
      try { const a = JSON.parse(r?.value || '[]'); return Array.isArray(a) ? a.filter(x => x.correction).length : 0; } catch { return 0; }
    }).catch(() => 0),
  ]);

  const total = calls.length;
  const connected = calls.filter(c => c.status === 'Connected' || c.duration > 0).length;
  const transferred = calls.filter(c => c.transferAgreed).length;

  return NextResponse.json({
    ok: true,
    activePromptVersion: cfg.activePromptVersion,
    escalationNumber: cfg.escalationNumber,
    killSwitch: cfg.killSwitch,
    weekly: {
      totalCalls: total,
      pickupRate: total ? Math.round((connected / total) * 100) : 0,
      transferRate: connected ? Math.round((transferred / connected) * 100) : 0,
      correctionsPer100: total ? Math.round((correctionsCount / total) * 100) : 0,
      unansweredQuestions: unansweredCount,
    },
    recentCalls: calls.map(c => ({
      id: c.id,
      callId: c.callyzerId.replace(/^wac_/, ''),
      leadId: c.leadId || '',
      leadName: c.lead?.name || c.clientNumber,
      phone: c.clientNumber,
      status: c.status,
      duration: c.duration,
      outcome: c.outcome,
      transferredTo: c.transferredTo,
      summaryDraft: c.summaryDraft,
      transcript: c.transcript,
      at: c.at.toISOString(),
    })),
  });
}

export async function POST(req) {
  const session = await currentUser(req);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || '');
  const callId = String(body.callId || '');

  if (action === 'whisper' && callId && body.text) {
    await redisSet(`ai_call:whisper:${callId}`, { text: String(body.text).slice(0, 300), by: session.name, at: Date.now() }, 120);
    return NextResponse.json({ ok: true, queued: true });
  }

  if (action === 'take_over' || action === 'disconnect') {
    const callingUrl = process.env.CALLING_SERVICE_URL || 'http://127.0.0.1:8090';
    await fetch(`${callingUrl}/calling/hangup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-user-id': session.id },
      body: JSON.stringify({ callId }),
    }).catch(() => {});
    return NextResponse.json({ ok: true, action });
  }

  const liveState = callId ? await redisGet(`ai_call:live:${callId}`) : null;
  return NextResponse.json({ ok: true, liveState });
}

import { NextResponse } from 'next/server';
import { createHmac } from 'node:crypto';
import { db as prisma } from '@/lib/server/db';
import { currentUser } from '@/lib/server/auth';
import { markAiCallEnded, phone10 } from '@/lib/server/ai-voice-guardrails';
import { vectorUpsertData } from '@/lib/server/upstash';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function internalSecret() {
  return process.env.CALLING_SERVICE_SECRET || createHmac('sha256', process.env.AUTH_SECRET || 'dev-calling-secret').update('calling').digest('hex');
}

export async function POST(req) {
  try {
    const hdrSecret = req.headers.get('x-internal-secret') || '';
    const isInternal = hdrSecret && hdrSecret === internalSecret();
    const session = isInternal ? null : await currentUser(req);
    if (!isInternal && !session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const callId = String(body.callId || '');
    const p10 = phone10(body.phone);
    const transcript = String(body.transcript || '').trim();
    const summary = String(body.summary || '').trim();
    const objections = Array.isArray(body.objections) ? body.objections : [];
    const nextAction = String(body.nextAction || '').trim();
    const suggestedStage = String(body.suggestedStage || '').trim();
    const outcome = String(body.outcome || 'completed').trim();
    const qaScore = body.qaScore && typeof body.qaScore === 'object' ? body.qaScore : {};

    if (p10) await markAiCallEnded(p10);

    const lead = body.leadId
      ? await prisma.lead.findUnique({ where: { id: String(body.leadId) } }).catch(() => null)
      : (p10 ? await prisma.lead.findUnique({ where: { phone: p10 } }).catch(() => null) : null);

    if (callId) {
      await prisma.call.updateMany({
        where: { callyzerId: `wac_${callId}` },
        data: {
          transcript,
          summaryDraft: summary,
          summaryStatus: summary ? 'draft' : 'none',
          outcome,
          note: JSON.stringify({ objections, nextAction, suggestedStage, qaScore }),
          u: BigInt(Date.now()),
        },
      }).catch(() => {});
    }

    if (lead?.id) {
      await prisma.lead.update({
        where: { id: lead.id },
        data: {
          aiCallStatus: outcome,
          aiCallOutcome: summary.slice(0, 200),
          lastActivityAt: new Date(),
          u: BigInt(Date.now()),
        },
      }).catch(() => {});

      await prisma.activity.create({
        data: {
          leadId: lead.id,
          type: 'call',
          text: `AI Voice Call (${outcome})${summary ? `: ${summary}` : ''}${nextAction ? ` | Next: ${nextAction}` : ''}`,
          u: BigInt(Date.now()),
        },
      }).catch(() => {});

      // Stage changes are SUGGESTED for human approval, never applied silently
      if (suggestedStage && suggestedStage !== lead.stage && lead.ownerId) {
        await prisma.notification.create({
          data: {
            key: `ai_stage_suggest:${callId || Date.now()}`,
            userId: lead.ownerId,
            kind: 'ai_stage_suggest',
            leadId: lead.id,
            text: `AI suggests moving ${lead.name} from ${lead.stage} -> ${suggestedStage}. Review & approve.`,
          },
        }).catch(() => {});
      }

      // Index episode into Upstash Vector isolated by client_id
      if (summary || transcript) {
        await vectorUpsertData({
          id: `ep_${lead.id}_${callId || Date.now()}`,
          data: `${summary}\n${transcript.slice(0, 800)}`.trim(),
          metadata: {
            client_id: lead.id,
            type: 'call_episode',
            outcome,
            objections: objections.join(', '),
            at: new Date().toISOString(),
          },
        });
      }
    }

    return NextResponse.json({ ok: true, leadId: lead?.id || null, stageSuggested: Boolean(suggestedStage) });
  } catch (e) {
    return NextResponse.json({ error: e.message || 'Post-call sync failed' }, { status: 500 });
  }
}

import { db as prisma } from '@/lib/server/db';
import { getAiVoiceConfig } from '@/lib/server/ai-voice-config';
import { phone10 } from '@/lib/server/ai-voice-guardrails';
import { buildEscalationBrief, createMixMinusBridge } from '@/lib/server/warm-transfer-core.mjs';

export { buildEscalationBrief, createMixMinusBridge };

/**
 * Executes warm transfer to configured escalationNumber (or backup / WhatsApp-brief fallback).
 */
export async function executeWarmTransfer({ callId = '', lead = {}, need = '', budget = '', question = '', mood = 'neutral' }) {
  const cfg = await getAiVoiceConfig();
  const target = phone10(cfg.escalationNumber);
  const backup = phone10(cfg.backupEscalationNumber);
  const brief = buildEscalationBrief({ lead, need, budget, question, mood });

  const callingUrl = process.env.CALLING_SERVICE_URL || 'http://127.0.0.1:8090';
  let sessionsCount = 0;
  try {
    const h = await fetch(`${callingUrl}/health`).then(r => r.json());
    sessionsCount = Number(h?.sessions || 0);
  } catch {}

  // Update Call & Lead records if available
  if (callId) {
    await prisma.call.updateMany({
      where: { callyzerId: `wac_${callId}` },
      data: { transferAgreed: true, transferredTo: target, u: BigInt(Date.now()) },
    }).catch(() => {});
  }
  if (lead?.id) {
    await prisma.lead.update({
      where: { id: lead.id },
      data: { transferredTo: target, aiCallStatus: 'transferred', u: BigInt(Date.now()) },
    }).catch(() => {});
  }

  // Create urgent admin notification
  const adminUser = await prisma.user.findFirst({ where: { role: 'admin' }, select: { id: true } }).catch(() => null);
  if (adminUser?.id) {
    await prisma.notification.create({
      data: {
        key: `wa_transfer:${callId || Date.now()}`,
        userId: adminUser.id,
        kind: 'wa_transfer',
        leadId: lead?.id || null,
        text: `Warm Transfer Brief -> ${target}: ${brief}`,
      },
    }).catch(() => {});
  }

  return {
    ok: true,
    mode: sessionsCount >= 2 ? 'dual_session_bridge' : 'whatsapp_brief_fallback',
    escalationNumber: target,
    backupEscalationNumber: backup,
    ringTimeoutSec: 25,
    brief,
    voicemailRejected: true,
  };
}

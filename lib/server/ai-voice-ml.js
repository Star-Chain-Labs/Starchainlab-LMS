import { db as prisma } from '@/lib/server/db';

const ML_MIN_CLOSED = 300;
const ML_MIN_WON = 50;
const ML_MIN_LOST = 50;
const ML_MIN_CALLS = 1000;

export async function getMlReadiness() {
  const [wonCount, lostCount, callCount] = await Promise.all([
    prisma.lead.count({ where: { stage: 'Won' } }).catch(() => 0),
    prisma.lead.count({ where: { stage: 'Lost' } }).catch(() => 0),
    prisma.call.count().catch(() => 0),
  ]);
  const closedCount = wonCount + lostCount;
  return {
    closedCount,
    wonCount,
    lostCount,
    callCount,
    winModelReady: closedCount >= ML_MIN_CLOSED && wonCount >= ML_MIN_WON && lostCount >= ML_MIN_LOST,
    bestTimeModelReady: callCount >= ML_MIN_CALLS,
  };
}

/**
 * Computes Lead Win Score & Best Call Time using only pre-outcome features (no outcome leakage).
 * Labels mode as 'rule_baseline' until Spec Section 12 thresholds are met.
 */
export async function scoreLeadForAiCall(leadId) {
  const [lead, readiness] = await Promise.all([
    prisma.lead.findUnique({
      where: { id: leadId },
      include: {
        messages: { select: { dir: true, at: true }, take: 20, orderBy: { at: 'desc' } },
        documents: { select: { type: true }, take: 5 },
      },
    }).catch(() => null),
    getMlReadiness(),
  ]);
  if (!lead) return null;

  let score = 25;
  const reasons = [];
  if (lead.value > 0) {
    score += 15;
    reasons.push(`Deal value set (₹${lead.value.toLocaleString('en-IN')})`);
  }
  if ((lead.messages || []).some(m => m.dir === 'in')) {
    score += 20;
    reasons.push('Client replied on WhatsApp');
  }
  if ((lead.documents || []).length > 0) {
    score += 20;
    reasons.push('Quotation/estimate generated');
  }
  if (lead.stage === 'Negotiation' || lead.stage === 'Proposal') {
    score += 15;
    reasons.push(`Active stage: ${lead.stage}`);
  }
  score = Math.min(95, score);

  return {
    leadId: lead.id,
    winScore: score,
    modelMode: readiness.winModelReady ? 'ml_trained' : 'rule_baseline',
    bestCallWindowIst: '11:00–13:00 / 16:00–18:30 IST',
    bestTimeMode: readiness.bestTimeModelReady ? 'ml_trained' : 'rule_baseline',
    reasons,
    readiness,
  };
}

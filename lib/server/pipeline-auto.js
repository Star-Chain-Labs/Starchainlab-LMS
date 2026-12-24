import { db } from './db';
import { now, uid } from './util';

const RANK = { New: 1, Contacted: 2, Interested: 3, Proposal: 4, Won: 5, Lost: 0 };

const NEGATIVE_RE = /\b(not interested|not intrested|no interest|nahi chahiye|nhi chahiye|mat bhejo|mat call|don'?t call|do not call|band karo|wrong number|mana kar|not looking|no requirement|cancel|decline)\b/i;

const INTEREST_RE = /\b(interested|intrested|banwana|banwayega|banwayenge|banayega|banani|karwana|karwayega|krwana|krwayega|chahiye|need (?:website|app|software|crm|erp|mlm)|quotation|quote|proposal|estimate|pricing|budget|demo|meeting|finalize|confirm|ready to start|advance|token|kal|parso|din baad|din bad|days later|next week|next month|hafte|mahine|monday|tuesday|wednesday|thursday|friday|saturday|sunday|call back|callback|bhejo|bhej do|share details|send details)\b/i;

export function detectInterestedIntent(txt = '') {
  const s = String(txt || '').trim();
  if (!s || NEGATIVE_RE.test(s)) return false;
  return INTEREST_RE.test(s);
}

export async function autoAdvanceStage(txOrDb, { leadId, targetStage, reason, userId = null, byName = 'Auto Pipeline' }) {
  if (!leadId || !targetStage || !(targetStage in RANK)) return { moved: false };
  const l = await txOrDb.lead.findUnique({ where: { id: leadId }, select: { id: true, stage: true, follow: true } });
  if (!l || l.stage === targetStage) return { moved: false };
  if (l.stage === 'Won' || l.stage === 'Lost') return { moved: false };

  const curRank = RANK[l.stage] ?? 0;
  const tgtRank = RANK[targetStage] ?? 0;
  if (targetStage !== 'Lost' && targetStage !== 'Won' && tgtRank <= curRank) {
    return { moved: false };
  }

  const t = BigInt(now());
  const follow = (targetStage === 'Won' || targetStage === 'Lost') ? '' : l.follow;
  await txOrDb.lead.update({
    where: { id: l.id },
    data: { stage: targetStage, follow, u: t },
  });
  await txOrDb.activity.create({
    data: {
      id: uid('a'),
      leadId: l.id,
      type: 'stage',
      text: `${l.stage} → ${targetStage}: ${String(reason || 'Auto-updated').slice(0, 260)}`,
      source: 'auto',
      byId: userId || null,
      byName: byName || 'Auto Pipeline',
      at: new Date(),
      u: t,
    },
  });
  return { moved: true, from: l.stage, to: targetStage };
}

export async function evaluateTextForStage(txOrDb, { leadId, text = '', isCall = false, callConnected = false, userId = null, byName = 'Auto Pipeline' }) {
  if (!leadId) return { moved: false };
  if (detectInterestedIntent(text)) {
    return autoAdvanceStage(txOrDb, {
      leadId,
      targetStage: 'Interested',
      reason: isCall ? 'Interest detected in call/transcript' : 'Interest detected in note/conversation',
      userId,
      byName,
    });
  }
  if (isCall && callConnected) {
    return autoAdvanceStage(txOrDb, {
      leadId,
      targetStage: 'Contacted',
      reason: 'Call connected with lead',
      userId,
      byName,
    });
  }
  return { moved: false };
}

export async function expireStaleLeads(days = 90) {
  const cutoff = new Date(Date.now() - days * 86400000);
  const stale = await db.lead.findMany({
    where: {
      stage: { notIn: ['Interested', 'Won', 'Lost'] },
      createdAt: { lt: cutoff },
      activities: { none: { at: { gte: cutoff } } },
    },
    select: { id: true, stage: true },
    take: 100,
  });
  let moved = 0;
  for (const l of stale) {
    const r = await autoAdvanceStage(db, {
      leadId: l.id,
      targetStage: 'Lost',
      reason: `Auto-moved to Lost (no activity for ${days}+ days and not Interested)`,
      byName: 'Auto Pipeline',
    }).catch(() => ({ moved: false }));
    if (r.moved) moved++;
  }
  return { ok: true, checked: stale.length, moved };
}

import { route } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { gemini } from '@/lib/server/ext';
import { scope, incL } from '@/lib/server/services';
import { text } from '@/lib/server/util';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = route(async ({ user, body }) => {
  const q = text(body.q, 'Search query', { max: 300 });
  const sc = scope(user);
  const [leads, acts, calls, docs] = await Promise.all([
    db.lead.findMany({ where: sc, include: incL, orderBy: { createdAt: 'desc' }, take: 120 }),
    db.activity.findMany({ where: { lead: sc }, orderBy: { at: 'desc' }, take: 150 }),
    db.call.findMany({ where: user.role === 'admin' ? {} : { lead: sc }, orderBy: { at: 'desc' }, take: 60 }),
    db.document.findMany({ where: { lead: sc }, orderBy: { at: 'desc' }, take: 80 }),
  ]);

  const byId = new Map(leads.map(l => [l.id, l]));
  const ctx = {
    leads: leads.map(l => ({ id: l.id, name: l.name, phone: l.phone, stage: l.stage, value: l.value, follow: l.follow, owner: l.owner?.name || '' })),
    notes: acts.slice(0, 80).map(a => ({ leadId: a.leadId, type: a.type, text: a.text.slice(0, 200), at: a.at.toISOString().slice(0, 10) })),
    calls: calls.filter(c => c.transcript || c.summaryFinal || c.summaryDraft).slice(0, 25).map(c => ({
      leadId: c.leadId, number: c.clientNumber, duration: c.duration,
      summary: (c.summaryFinal || c.summaryDraft || '').slice(0, 300),
      transcript: (c.transcript || '').slice(0, 400),
    })),
    docs: docs.slice(0, 50).map(d => ({ leadId: d.leadId, type: d.type, amount: d.amount, status: d.status })),
  };

  const prompt = `You are a CRM context search assistant. Answer the user's query using ONLY the CRM data below, in the same language as the query (English/Hindi/Hinglish).
Return ONLY valid JSON (no markdown fences) with this exact shape:
{"answer":"short clear answer","matches":[{"leadId":"id from leads","reason":"short reason"}]}
Include up to 6 most relevant matches.

QUERY: ${q}

CRM_DATA:
${JSON.stringify(ctx).slice(0, 28000)}`;

  try {
    const raw = await gemini(prompt);
    const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned);
    const matches = (Array.isArray(parsed.matches) ? parsed.matches : [])
      .map(m => {
        const l = byId.get(String(m?.leadId || ''));
        return l ? { leadId: l.id, name: l.name, phone: l.phone, stage: l.stage, owner: l.owner?.name || '', reason: String(m.reason || '') } : null;
      })
      .filter(Boolean);
    return { answer: String(parsed.answer || ''), matches };
  } catch (e) {
    return { answer: '', matches: [], fallback: e.message || 'AI search unavailable' };
  }
});

import { db as prisma } from '@/lib/server/db';
import { redisGet, redisSet, vectorQueryData } from '@/lib/server/upstash';
import { phone10 } from '@/lib/server/ai-voice-guardrails';

function parseJson(raw, fallback = null) {
  if (!raw) return fallback;
  if (typeof raw === 'object') return raw;
  try { return JSON.parse(raw); } catch { return fallback; }
}

export async function buildLeadContextPack({ phone, leadId = '' }) {
  const p10 = phone10(phone);
  const cacheKey = p10 ? `ai_call:ctx:${p10}` : `ai_call:ctx_id:${leadId}`;
  const cached = await redisGet(cacheKey);
  if (cached && typeof cached === 'object' && cached.builtAt && Date.now() - cached.builtAt < 180000) {
    return { ...cached, cacheHit: true };
  }

  const lead = await prisma.lead.findFirst({
    where: leadId ? { id: leadId } : { phone: p10 },
    include: {
      owner: { select: { id: true, name: true, role: true } },
      messages: { orderBy: { at: 'desc' }, take: 20, select: { dir: true, text: true, at: true } },
      documents: { orderBy: { at: 'desc' }, take: 5, select: { type: true, total: true, status: true, at: true } },
      payments: { orderBy: { at: 'desc' }, take: 5, select: { amount: true, status: true, at: true } },
    },
  }).catch(() => null);

  const [playbookRow, catalogRow, memories] = await Promise.all([
    prisma.setting.findUnique({ where: { key: 'waAiPlaybook' } }).catch(() => null),
    prisma.setting.findUnique({ where: { key: 'businessCatalog' } }).catch(() => null),
    lead?.id
      ? vectorQueryData({
          data: `${lead.name} ${lead.stage} ${lead.source}`,
          filter: `client_id = '${lead.id}'`,
          topK: 3,
        })
      : Promise.resolve([]),
  ]);

  const pack = {
    builtAt: Date.now(),
    cacheHit: false,
    lead: lead
      ? {
          id: lead.id,
          name: lead.name,
          phone: lead.phone,
          stage: lead.stage,
          value: lead.value,
          follow: lead.follow,
          source: lead.source,
          optedOut: lead.optedOut,
          ownerName: lead.owner?.name || '',
        }
      : { id: '', name: 'New Prospect', phone: p10, stage: 'New', value: 0, source: 'WhatsApp' },
    recentMessages: (lead?.messages || []).reverse().map(m => ({ dir: m.dir, text: String(m.text || '').slice(0, 200) })),
    quotations: lead?.documents || [],
    payments: lead?.payments || [],
    memories: (memories || []).map(m => m.data || m.metadata?.summary || '').filter(Boolean),
    playbook: parseJson(playbookRow?.value, null),
    catalog: (() => {
      const c = parseJson(catalogRow?.value, []);
      return Array.isArray(c) ? c : (c?.items || []);
    })(),
  };

  if (cacheKey) await redisSet(cacheKey, pack, 300);
  return pack;
}

export async function executeAiVoiceTool(toolName, args = {}) {
  switch (toolName) {
    case 'get_lead_context':
      return buildLeadContextPack({ phone: args.phone, leadId: args.leadId });

    case 'search_catalog': {
      const q = String(args.query || '').toLowerCase();
      const row = await prisma.setting.findUnique({ where: { key: 'businessCatalog' } }).catch(() => null);
      const parsed = parseJson(row?.value, []);
      const items = Array.isArray(parsed) ? parsed : (parsed?.items || []);
      const matches = items.filter(it => JSON.stringify(it).toLowerCase().includes(q)).slice(0, 5);
      return { items: matches };
    }

    case 'get_price': {
      const q = String(args.item || '').toLowerCase();
      const row = await prisma.setting.findUnique({ where: { key: 'businessCatalog' } }).catch(() => null);
      const parsed = parseJson(row?.value, []);
      const items = Array.isArray(parsed) ? parsed : (parsed?.items || []);
      const match = items.find(it => String(it?.name || it?.title || '').toLowerCase().includes(q));
      if (!match) return { found: false, message: 'Item price catalog me nahi mila — admin/senior se verify karwana hoga.' };
      return { found: true, name: match.name || match.title, price: match.price ?? match.amount ?? null, currency: 'INR' };
    }

    case 'update_lead_fields': {
      const id = String(args.leadId || '');
      if (!id) return { ok: false, error: 'leadId required' };
      const data = { u: BigInt(Date.now()), lastActivityAt: new Date() };
      if (typeof args.name === 'string' && args.name.trim()) data.name = args.name.trim().slice(0, 80);
      if (Number.isFinite(Number(args.value))) data.value = Math.max(0, Math.round(Number(args.value)));
      if (typeof args.follow === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.follow)) data.follow = args.follow;
      await prisma.lead.update({ where: { id }, data });
      return { ok: true };
    }

    case 'propose_slots': {
      const now = new Date(Date.now() + 330 * 60000);
      const today = now.toISOString().slice(0, 10);
      const tmr = new Date(now.getTime() + 86400000).toISOString().slice(0, 10);
      return { slots: [`${today} 16:00 IST`, `${today} 18:00 IST`, `${tmr} 11:00 IST`, `${tmr} 15:00 IST`] };
    }

    case 'book_callback': {
      const leadId = String(args.leadId || '');
      const dateStr = String(args.date || '').slice(0, 10);
      if (leadId && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        await prisma.lead.update({ where: { id: leadId }, data: { follow: dateStr, lastActivityAt: new Date(), u: BigInt(Date.now()) } });
        await prisma.activity.create({
          data: {
            leadId,
            type: 'ai_callback_booked',
            text: `AI Voice Agent scheduled callback for ${dateStr}${args.note ? `: ${args.note}` : ''}`,
            u: BigInt(Date.now()),
          },
        }).catch(() => {});
      }
      return { ok: true, scheduledFor: dateStr || 'next available slot' };
    }

    case 'mark_do_not_call': {
      const leadId = String(args.leadId || '');
      const p10 = phone10(args.phone);
      if (leadId) {
        await prisma.lead.update({ where: { id: leadId }, data: { optedOut: true, u: BigInt(Date.now()) } }).catch(() => {});
      } else if (p10.length === 10) {
        await prisma.lead.updateMany({ where: { phone: p10 }, data: { optedOut: true, u: BigInt(Date.now()) } }).catch(() => {});
      }
      return { ok: true, optedOut: true };
    }

    default:
      return { ok: false, error: `Unknown tool: ${toolName}` };
  }
}

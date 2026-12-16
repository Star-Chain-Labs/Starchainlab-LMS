import { route } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { scope, getSetting, parseBusinessCatalog } from '@/lib/server/services';
import { sarvamChat } from '@/lib/server/sarvam';
import { ApiError } from '@/lib/server/util';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = route(async ({ user, body }) => {
  const leadId = String(body?.leadId || '').trim();
  const goal = String(body?.goal || 'Follow-up Call').trim().slice(0, 80);
  const language = String(body?.language || 'Hinglish').trim().slice(0, 30);

  if (!leadId) throw new ApiError(400, 'Select a lead first');

  const lead = await db.lead.findFirst({
    where: { id: leadId, ...scope(user) },
    include: {
      owner: { select: { name: true } },
      activities: { orderBy: { at: 'desc' }, take: 5 },
      documents: { orderBy: { at: 'desc' }, take: 3 },
    },
  });
  if (!lead) throw new ApiError(404, 'Lead not found');

  const [leadAd, topAds, rawCatalog] = await Promise.all([
    lead.adId ? db.metaAd.findUnique({ where: { adId: lead.adId } }).catch(() => null) : null,
    db.metaAd.findMany({ orderBy: { spend: 'desc' }, take: 6, select: { campaignName: true, adsetName: true, name: true } }).catch(() => []),
    getSetting('businessCatalog', '').catch(() => ''),
  ]);
  const catalog = parseBusinessCatalog(rawCatalog);
  const catalogSummary = [
    catalog.work ? `What We Do: ${catalog.work}` : '',
    catalog.pitch ? `Pitch / Rules: ${catalog.pitch}` : '',
    catalog.items.length ? `Products & Prices: ${catalog.items.slice(0, 20).map(x => `${x.product} (${x.price || 'N/A'}${x.unit ? ' ' + x.unit : ''})`).join(', ')}` : '',
  ].filter(Boolean).join('\n');
  const adContext = leadAd
    ? `Lead came from Meta Ad: ${[leadAd.campaignName, leadAd.adsetName, leadAd.name].filter(Boolean).join(' > ')}`
    : topAds.length
      ? `Active Marketing Campaigns: ${[...new Set(topAds.map(a => a.campaignName || a.name).filter(Boolean))].join(', ')}`
      : '';

  const history = lead.activities.length
    ? lead.activities.map(a => `- [${a.type}] ${a.text}`).join('\n')
    : 'No prior call/chat notes yet.';
  const docs = lead.documents.length
    ? lead.documents.map(d => `${d.type} ₹${d.amount} (${d.status})`).join(', ')
    : 'None';

  const prompt = [
    `Generate a short, natural, ready-to-speak sales calling script in ${language} for an Indian CRM sales agent.`,
    `Agent: ${lead.owner?.name || user.name} from ${(catalog.company || process.env.COMPANY_NAME || 'StarChain Labs').trim()}`,
    `Client: ${lead.name} | Stage: ${lead.stage} | Deal Value: ₹${lead.value || 0} | Source: ${lead.source}`,
    adContext,
    catalogSummary,
    `Call Goal: ${goal}`,
    `Documents: ${docs}`,
    `Recent History:\n${history}`,
    `Format cleanly with:\n1) Opening (1-2 lines)\n2) Key Talking Points (2-3 bullets)\n3) Closing / Next Step (1 line). Keep it concise and warm.`,
  ].filter(Boolean).join('\n\n');

  const { reply, model } = await sarvamChat({
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.6,
    maxTokens: 320,
  });

  return { script: reply, model, leadName: lead.name, phone: lead.phone };
});

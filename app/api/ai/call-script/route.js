import { route } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { scope } from '@/lib/server/services';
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

  const history = lead.activities.length
    ? lead.activities.map(a => `- [${a.type}] ${a.text}`).join('\n')
    : 'No prior call/chat notes yet.';
  const docs = lead.documents.length
    ? lead.documents.map(d => `${d.type} ₹${d.amount} (${d.status})`).join(', ')
    : 'None';

  const prompt = [
    `Generate a short, natural, ready-to-speak sales calling script in ${language} for an Indian CRM sales agent.`,
    `Agent: ${lead.owner?.name || user.name} from StarChain Labs`,
    `Client: ${lead.name} | Stage: ${lead.stage} | Deal Value: ₹${lead.value || 0} | Source: ${lead.source}`,
    `Call Goal: ${goal}`,
    `Documents: ${docs}`,
    `Recent History:\n${history}`,
    `Format cleanly with:\n1) Opening (1-2 lines)\n2) Key Talking Points (2-3 bullets)\n3) Closing / Next Step (1 line). Keep it concise and warm.`,
  ].join('\n\n');

  const { reply, model } = await sarvamChat({
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.6,
    maxTokens: 320,
  });

  return { script: reply, model, leadName: lead.name, phone: lead.phone };
});

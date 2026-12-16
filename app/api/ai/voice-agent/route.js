import { route } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { scope, getSetting, parseBusinessCatalog } from '@/lib/server/services';
import { sarvamChat, sarvamTranscribe, sarvamTTS } from '@/lib/server/sarvam';
import { ApiError } from '@/lib/server/util';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = route(async ({ req, user, body }) => {
  const ct = req.headers.get('content-type') || '';
  let leadId = '';
  let goal = 'Follow-up Call';
  let topic = '';
  let languageCode = 'hi-IN';
  let speaker = 'priya';
  let action = 'turn';
  let text = '';
  let history = [];
  let audioBuf = null;
  let audioName = 'voice.webm';

  if (ct.includes('multipart/form-data')) {
    const fd = await req.formData().catch(() => null);
    if (!fd) throw new ApiError(400, 'Invalid form data');
    leadId = String(fd.get('leadId') || '').trim();
    goal = String(fd.get('goal') || 'Follow-up Call').trim().slice(0, 80);
    topic = String(fd.get('topic') || '').trim().slice(0, 400);
    languageCode = String(fd.get('languageCode') || 'hi-IN').trim();
    speaker = String(fd.get('speaker') || 'priya').trim();
    action = String(fd.get('action') || 'turn').trim();
    text = String(fd.get('text') || '').trim();
    try {
      const h = JSON.parse(String(fd.get('history') || '[]'));
      if (Array.isArray(h)) history = h;
    } catch {}
    const file = fd.get('audio');
    if (file && typeof file.arrayBuffer === 'function') {
      audioBuf = Buffer.from(await file.arrayBuffer());
      audioName = file.name || 'voice.webm';
    }
  } else {
    leadId = String(body?.leadId || '').trim();
    goal = String(body?.goal || 'Follow-up Call').trim().slice(0, 80);
    topic = String(body?.topic || '').trim().slice(0, 400);
    languageCode = String(body?.languageCode || 'hi-IN').trim();
    speaker = String(body?.speaker || 'priya').trim();
    action = String(body?.action || 'turn').trim();
    text = String(body?.text || '').trim();
    history = Array.isArray(body?.history) ? body.history : [];
  }

  let lead = null;
  if (leadId) {
    lead = await db.lead.findFirst({
      where: { id: leadId, ...scope(user) },
      include: {
        owner: { select: { name: true } },
        activities: { orderBy: { at: 'desc' }, take: 5 },
        documents: { orderBy: { at: 'desc' }, take: 3 },
        payments: { orderBy: { at: 'desc' }, take: 3 },
      },
    });
    if (!lead) throw new ApiError(404, 'Lead not found');
  }

  let userText = text;
  if (audioBuf?.length) {
    const stt = await sarvamTranscribe(audioBuf, audioName, { mode: 'transcribe', languageCode });
    userText = stt.transcript;
  }

  if (action !== 'start' && !userText) {
    throw new ApiError(400, 'Speak into the microphone or type a message');
  }

  const [leadAd, topAds, rawCatalog] = await Promise.all([
    lead?.adId ? db.metaAd.findUnique({ where: { adId: lead.adId } }).catch(() => null) : null,
    db.metaAd.findMany({ orderBy: { spend: 'desc' }, take: 8, select: { campaignName: true, adsetName: true, name: true, status: true } }).catch(() => []),
    getSetting('businessCatalog', '').catch(() => ''),
  ]);
  const catalog = parseBusinessCatalog(rawCatalog);
  const catalogItems = catalog.items.length
    ? catalog.items.slice(0, 25).map(x => `${x.product}${x.category ? ` (${x.category})` : ''}: ${x.price || 'Price on request'}${x.unit ? ' ' + x.unit : ''}${x.details ? ' — ' + x.details : ''}`).join(' | ')
    : '';

  const company = (catalog.company || process.env.COMPANY_NAME || 'StarChain Labs').trim();
  const langHint = languageCode === 'en-IN' ? 'Indian English' : 'natural Hinglish/Hindi';
  const paidTotal = (lead?.payments || []).reduce((s, p) => s + (+p.amount || 0), 0);
  const docsInfo = (lead?.documents || []).map(d => `${d.type} ₹${d.amount} (${d.status})`).join(', ') || 'None';
  const adSummary = topAds.length
    ? [...new Set(topAds.map(a => [a.campaignName, a.adsetName, a.name].filter(Boolean).join(' > ')))].slice(0, 6).join(' | ')
    : '';
  const leadAdInfo = leadAd
    ? `Came from Ad: Campaign "${leadAd.campaignName}" / AdSet "${leadAd.adsetName}" / Ad "${leadAd.name}"`
    : '';
  const isNewCustomer = !lead || lead.stage === 'New' || lead.activities.length === 0;
  const stageGuide = {
    New: 'This is a NEW customer. Greet them warmly by name, mention the company and (if available) the ad/service they enquired about, and clearly ask what their exact requirement is — what service/product they want, quantity/scope, and timeline.',
    Contacted: 'Follow up on the previous contact, clarify any remaining requirements, and propose a quick demo or quote.',
    Qualified: 'Discuss their requirements in detail and move toward sending an estimate or scheduling a closing call.',
    Proposal: 'Check if they reviewed the estimate/proposal, answer any pricing questions, and ask to proceed.',
    Negotiation: 'Address final pricing/timeline questions and help close the deal.',
    Won: 'Thank them, confirm onboarding/delivery status, and check if they need anything else.',
  }[lead?.stage] || 'Greet warmly and ask what their requirement is and how we can help.';
  const contextLine = lead
    ? `Client: ${lead.name} | Stage: ${lead.stage} | Deal: ₹${lead.value || 0} | Paid: ₹${paidTotal} | Follow-up: ${lead.follow || 'Not set'} | Source: ${lead.source}\n${leadAdInfo ? leadAdInfo + '\n' : ''}Documents: ${docsInfo}\nRecent History: ${lead.activities.map(a => `[${a.type}] ${a.text}`).join(' ; ').slice(0, 500) || 'No prior history.'}`
    : 'General prospect call';

  const systemPrompt = [
    `You are a live AI Voice Calling Agent for ${company} speaking on a phone call with a client.`,
    `Speak in ${langHint}. Keep every reply short, warm, and conversational (1 to 3 short spoken sentences max, no markdown, no bullet points).`,
    `Call Goal: ${goal}. Agent Name: ${lead?.owner?.name || user.name}.`,
    catalog.work ? `Business Work / Services: ${catalog.work}` : '',
    catalog.pitch ? `Offer / Pitch Rules: ${catalog.pitch}` : '',
    catalogItems ? `Products & Pricing Catalog: ${catalogItems}` : '',
    adSummary ? `Company Active Marketing Ads / Services: ${adSummary}` : '',
    `Stage Guidance: ${stageGuide}`,
    topic ? `Specific Topic / Instructions from user: ${topic}` : '',
    contextLine,
  ].filter(Boolean).join('\n');

  const trimmedHistory = history
    .slice(-10)
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && m.content)
    .map(m => ({ role: m.role, content: String(m.content).slice(0, 600) }));

  const startPrompt = isNewCustomer
    ? `Start the phone call now with ${lead?.name || 'the customer'}. Introduce yourself from ${company}, mention that we received their number via our ad or reference regarding software development, and politely ask what their exact requirement is and if they would like to connect with our specialist.${topic ? ` Also cover: ${topic}` : ''}`
    : `Start the phone call now with a polite, natural greeting to ${lead?.name || 'the customer'} about ${goal}.${topic ? ` Cover: ${topic}` : ''}`;

  const messages = [
    { role: 'system', content: systemPrompt },
    ...trimmedHistory,
    {
      role: 'user',
      content: action === 'start' ? startPrompt : userText,
    },
  ];

  const { reply } = await sarvamChat({ messages, temperature: 0.65, maxTokens: 160 });
  const { audioBase64, mime } = await sarvamTTS(reply, { targetLanguageCode: languageCode, speaker });
  const readyToConnect = action !== 'start' && !!userText && !/not interested|no thanks|wrong number|don't call|mat karo|nahi chahiye/i.test(userText);

  return { ok: true, userText, replyText: reply, audioBase64, mime, readyToConnect };
});

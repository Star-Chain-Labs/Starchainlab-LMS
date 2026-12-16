import { route } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { scope } from '@/lib/server/services';
import { sarvamChat, sarvamTranscribe, sarvamTTS } from '@/lib/server/sarvam';
import { ApiError } from '@/lib/server/util';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = route(async ({ req, user, body }) => {
  const ct = req.headers.get('content-type') || '';
  let leadId = '';
  let goal = 'Follow-up Call';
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
        activities: { orderBy: { at: 'desc' }, take: 4 },
        documents: { orderBy: { at: 'desc' }, take: 2 },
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

  const langHint = languageCode === 'en-IN' ? 'Indian English' : 'natural Hinglish/Hindi';
  const contextLine = lead
    ? `Client: ${lead.name} | Stage: ${lead.stage} | Deal: ₹${lead.value || 0} | Source: ${lead.source}. Recent: ${lead.activities.map(a => a.text).join(' ; ').slice(0, 400)}`
    : 'General prospect call';

  const systemPrompt = [
    `You are a live AI Voice Calling Agent for StarChain Labs CRM speaking on a phone call with a client.`,
    `Speak in ${langHint}. Keep every reply short, warm, and conversational (1 to 3 short spoken sentences max, no markdown, no bullet points).`,
    `Call Goal: ${goal}. Agent Name: ${lead?.owner?.name || user.name}.`,
    contextLine,
  ].join('\n');

  const trimmedHistory = history
    .slice(-10)
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && m.content)
    .map(m => ({ role: m.role, content: String(m.content).slice(0, 600) }));

  const messages = [
    { role: 'system', content: systemPrompt },
    ...trimmedHistory,
    {
      role: 'user',
      content: action === 'start'
        ? `Start the phone call now with a polite, natural greeting to ${lead?.name || 'the customer'} about ${goal}.`
        : userText,
    },
  ];

  const { reply } = await sarvamChat({ messages, temperature: 0.65, maxTokens: 160 });
  const { audioBase64, mime } = await sarvamTTS(reply, { targetLanguageCode: languageCode, speaker });

  return { ok: true, userText, replyText: reply, audioBase64, mime };
});

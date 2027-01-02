// WhatsApp Web (har user ka apna number) par Sarvam AI: naye lead ko greeting, lead ke reply ka jawab, Meta Lead Form fetch.
import { db } from './db';
import { clientId, last10, now, istDay } from './util';
import { getSetting, setSetting, parseBusinessCatalog, parseAiQrConfig, parseWaAiPlaybook } from './services';
import { brainReady, brainReply, cleanReply, geminiAnalyzeImage, geminiAnalyzeDocument, RULES } from './wa-brain';
import { evaluateTextForStage, autoAdvanceStage } from './pipeline-auto';
import { UPI_ID, upiQrDataUrl } from '@/lib/upi';
import { autoEmailPaidInvoice } from './mail';
import { whisper } from './ext';
import { sarvamReady, sarvamTranscribe } from './sarvam';
import { extractMeetingDateTime, createBookingLink, finalizeMeetingSchedule } from './meeting-scheduler';
import * as waha from './waha';

const env = k => (process.env[k] || '').trim();
const DAY = 864e5, DAILY_GREETS = 25, GREET_GAP_MS = 240000;
// Zyada badhane par WhatsApp number ban ka risk badhta hai
const limit = (k, d) => Number(process.env[k]) || d;
const DAILY_REPLIES = limit('WA_AI_DAILY_PER_LEAD', 40), DAILY_TOTAL_REPLIES = limit('WA_AI_DAILY_TOTAL', 150), HOURLY_SENDS = limit('WA_AI_HOURLY', 40);
const CALL_RE = /\b(call|phone)\s*(me\b|kro\b|kr\b|kar\b|karo\b|kar\s*do|kr\s*do|kijiye|karna|kariye|lagao|back)|\b(please|plz|pls)\s+call\b|कॉल\s*(करो|करें|कीजिए|कर\s*दो|करिए)|फोन\s*(करो|करें|कीजिए|कर\s*दो)/i;
const NO_CALL_RE = /\b(call|phone)\s*(mat|nahi|na\s+kar)|\b(don'?t|do not)\s+call|(कॉल|फोन)\s*(मत|नहीं)/i;
const asksCallNow = t => CALL_RE.test(t) && !NO_CALL_RE.test(t) && !/\b(kal|tomorrow|parso|baje|baad\s*me[in]*)\b|कल|बजे|बाद में/i.test(t);
const onKey = uid => `waweb:on:${uid}`;
const nightKey = uid => `waweb:night:${uid}`;
const pauseKey = (uid, leadId) => `waweb:pause:${uid}:${leadId}`;

async function bumpHourlySend(S) {
  const hourKey = `waweb:hr:${S}:${new Date().toISOString().slice(0, 13)}`;
  const used = Number(await getSetting(hourKey, '0'));
  if (used >= HOURLY_SENDS) throw new Error('Hourly AI send limit reached');
  await setSetting(hourKey, String(used + 1));
}

async function safeSendWa(S, chat, text) {
  await bumpHourlySend(S);
  await waha.sendSeen(S, chat);
  await waha.sendTyping(S, chat, true);
  // Instant natural typing indicator (0.4s - 1.2s) so reply goes out immediately
  await new Promise(r => setTimeout(r, Math.min(1200, 400 + text.length * 10)));
  await waha.sendTyping(S, chat, false);
  await waha.sendText(S, chat, text);
}

function selectAiQr(qrConfig, reqCat = 'upi', sentIds = [], isRetry = false) {
  const active = (qrConfig?.qrs || []).filter(q => q.active && (q.imageData || (q.category === 'upi' && q.upiId)));
  if (!active.length) return { qr: null, exhausted: false };
  const pool = active.filter(q => q.category === reqCat);
  const candidates = pool.length ? pool : (reqCat === 'upi' ? active.filter(q => q.category === 'upi') : []);
  if (!candidates.length) return { qr: null, exhausted: false };
  const sorted = [...candidates].sort((a, b) => {
    if (!isRetry && reqCat === 'upi' && a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return (a.priority || 99) - (b.priority || 99);
  });
  if (isRetry) {
    const next = sorted.find(q => !sentIds.includes(q.id));
    return next ? { qr: next, exhausted: false } : { qr: null, exhausted: true };
  }
  const fresh = sorted.find(q => !sentIds.includes(q.id)) || sorted[0];
  return { qr: fresh, exhausted: false };
}

async function sendConfiguredQrWa(S, chat, { qr, doc, lead, payUrl }) {
  let b64 = '', mime = 'image/png', ext = 'png';
  if (qr.imageData) {
    const m = qr.imageData.match(/^data:(image\/\w+);base64,(.+)$/i);
    if (m) { mime = m[1].toLowerCase(); ext = mime.split('/')[1] || 'png'; b64 = m[2]; }
  } else if (qr.category === 'upi') {
    const dataUrl = await upiQrDataUrl({ doc: doc || { id: lead?.id || 'PAY', type: 'Payment', amount: 0 }, lead, upiId: qr.upiId || UPI_ID, width: 360 });
    b64 = dataUrl.replace(/^data:image\/\w+;base64,/, '');
  }
  if (!b64) return false;
  const caption = [
    qr.label ? `*${qr.label}*` : '',
    qr.upiId ? `${qr.category === 'upi' ? 'UPI ID' : 'Address'}: ${qr.upiId}` : '',
    doc?.amount && qr.category === 'upi' ? `Amount: ₹${Number(doc.amount).toLocaleString('en-IN')}` : '',
    qr.instructions || '',
    payUrl ? `Payment karne ke baad is link par UTR number, naam aur email daalein (auto-invoice mil jayega): ${payUrl}` : 'Payment karne ke baad successful payment screenshot zaroor share karein.',
  ].filter(Boolean).join('\n');
  await waha.sendMedia(S, chat, { data: b64, mime, name: `${(qr.category || 'pay')}-qr.${ext}` }, caption);
  return true;
}

function skipSundayForward(d) {
  if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}

function lastWorkingDayOfMonth(year, month0) {
  const d = new Date(Date.UTC(year, month0 + 1, 0));
  if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() - 1);
  return d;
}

export function resolveRequestedFollowDate(txt = '') {
  const s = String(txt || '').toLowerCase();
  if (!s.trim()) return '';
  const istNow = new Date(Date.now() + 19800000);
  const todayStr = istNow.toISOString().slice(0, 10);

  if (/\b(month[\s-]*end|end\s+of\s+(?:the\s+)?month|mahine\s+ke\s+(?:end|ant|last)|is\s+mahine\s+ke?\s+(?:end|last)|last\s+day\s+of\s+(?:the\s+)?month)\b/i.test(s)) {
    let d = lastWorkingDayOfMonth(istNow.getUTCFullYear(), istNow.getUTCMonth());
    if (d.toISOString().slice(0, 10) < todayStr) {
      d = lastWorkingDayOfMonth(istNow.getUTCFullYear(), istNow.getUTCMonth() + 1);
    }
    return d.toISOString().slice(0, 10);
  }
  const daysMatch = s.match(/\b(\d{1,2})\s*(?:din|days?)\s*(?:baad|bad|later|after)?\b/i);
  if (daysMatch) {
    const n = Math.min(90, Math.max(1, Number(daysMatch[1])));
    const d = skipSundayForward(new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate() + n)));
    return d.toISOString().slice(0, 10);
  }
  if (/\b(next\s+week|agle\s+hafte|agle\s+week)\b/i.test(s)) {
    const d = skipSundayForward(new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate() + 7)));
    return d.toISOString().slice(0, 10);
  }
  if (/\b(parso|day\s+after\s+tomorrow)\b/i.test(s)) {
    const d = skipSundayForward(new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate() + 2)));
    return d.toISOString().slice(0, 10);
  }
  if (/\b(kal|tomorrow)\b/i.test(s)) {
    const d = skipSundayForward(new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate() + 1)));
    return d.toISOString().slice(0, 10);
  }
  return '';
}

async function createAiFollowup({ uid, lead, senderName, phone, topic, kindLabel, calPrefix, followDate: customFollowDate = '', pauseAi = true }) {
  const istHr = new Date(Date.now() + 19800000).getUTCHours();
  const followDate = customFollowDate || (istHr < 18 ? istDay() : istDay(1));
  if (!lead.id) {
    try {
      lead = await db.lead.create({
        data: { id: clientId('', 'l'), name: senderName, phone, ownerId: uid, stage: 'New', value: 0, follow: followDate, source: 'WhatsApp', u: BigInt(now()) },
      });
    } catch (e) {
      if (e?.code === 'P2002') lead = await db.lead.findUnique({ where: { phone } }) || lead;
    }
  }
  if (!lead.id) return lead;
  if (pauseAi) await claim(pauseKey(uid, lead.id));
  const updLead = await db.lead.update({ where: { id: lead.id }, data: { follow: followDate, u: BigInt(now()) } }).catch(() => lead);
  const calNote = `${calPrefix} ${lead.name} (${lead.phone}) — "${topic}"`;
  await db.activity.create({
    data: {
      id: clientId('', 'a'),
      leadId: lead.id,
      type: 'call',
      text: `${kindLabel} (${topic}) · Follow-up: ${followDate}`,
      source: 'wa_ai_callback',
      byId: uid,
      byName: 'WhatsApp AI',
      u: BigInt(now()),
    },
  }).catch(() => {});
  import('./gmail').then(gm => gm.syncFollowupCalendar(uid, { ...updLead, follow: followDate }, calNote).catch(() => {})).catch(() => {});
  await db.notification.create({
    data: { key: `waweb:${uid}:${lead.id}:${now()}`, userId: uid, kind: 'wa_sales', leadId: lead.id, text: `${kindLabel}: ${lead.name} (${lead.phone}) — "${topic}" · Follow-up ${followDate}` },
  }).catch(() => {});
  return updLead;
}

export const aiSince = async uid => Number(await getSetting(onKey(uid), '')) || 0;
export const aiNightEnabled = async uid => (await getSetting(nightKey(uid), '1')) !== '0';
export const setAiNight = (uid, on) => setSetting(nightKey(uid), on ? '1' : '0');
export async function setAi(uid, on) {
  if (on) await db.setting.deleteMany({ where: { key: { startsWith: `waweb:pause:${uid}:` } } });
  await setSetting(onKey(uid), on ? String(now()) : '');
}
// Ek kaam ek hi baar (unique key)
async function claim(key, value = '1') {
  try { await db.setting.create({ data: { key, value } }); return true; } catch (e) { if (e?.code === 'P2002') return false; throw e; }
}
export async function pauseLead(uid, phone) {
  const lead = await db.lead.findUnique({ where: { phone: last10(phone) } });
  if (lead?.ownerId === uid) await claim(pauseKey(uid, lead.id));
}
async function setUnread(uid, keys, inc) {
  try {
    const uk = `wa:unread:${uid}`;
    let map = {};
    try { map = JSON.parse(await getSetting(uk, '{}')) || {}; } catch {}
    for (const k of keys) {
      if (!k) continue;
      if (inc > 0) map[k] = (Number(map[k]) || 0) + inc;
      else delete map[k];
    }
    await setSetting(uk, JSON.stringify(map));
  } catch {}
}
export const clearUnread = (uid, keys) => setUnread(uid, keys, 0);
const logChat = (lead, uid, body) => db.activity.create({ data: { id: clientId('', 'a'), leadId: lead.id, type: 'chat', text: body.slice(0, 500), source: 'whatsapp', byId: uid, byName: 'WhatsApp AI', at: new Date(), u: BigInt(now()) } }).catch(() => {});

async function recordRecentAiChat({ uid, phone, name, leadId = '', lastMsg = '', userMsg = '' }) {
  try {
    const p = last10(phone);
    if (!p) return;
    let list = [];
    try { list = JSON.parse(await getSetting('waweb:recent_ai', '[]')) || []; } catch {}
    if (!Array.isArray(list)) list = [];
    const entry = {
      phone: p,
      name: String(name || p).slice(0, 80),
      leadId: String(leadId || ''),
      uid: String(uid || ''),
      lastMsg: String(lastMsg || '').slice(0, 140),
      userMsg: String(userMsg || '').slice(0, 100),
      at: now(),
    };
    const next = [entry, ...list.filter(x => x && x.phone !== p)].slice(0, 40);
    await setSetting('waweb:recent_ai', JSON.stringify(next));
  } catch {}
}

const TONE_MAP = {
  hinglish_friendly: 'Use natural, warm Hinglish (mix of Hindi & English in Roman script) like a helpful Indian sales consultant.',
  professional_formal: 'Use polite, respectful, and structured formal tone (Hinglish/English) suitable for corporate clients.',
  hindi_warm: 'Speak primarily in warm, polite Hindi (Roman script) with simple English business terms where natural.',
  english_concise: 'Reply in crisp, clear, professional English only.',
};

async function systemPrompt(lead, hasPriorChat = false, payCtx = {}, overridePlaybook = null) {
  const cat = parseBusinessCatalog(await getSetting('businessCatalog', ''));
  const pb = overridePlaybook
    ? parseWaAiPlaybook(overridePlaybook)
    : parseWaAiPlaybook(await getSetting('waAiPlaybook', ''));
  const comp = cat.company || env('COMPANY_NAME') || 'StarChain Labs';
  const qrCfg = payCtx.qrConfig || { enabled: false, qrs: [] };
  const activeQrs = (qrCfg.qrs || []).filter(q => q.active && (q.imageData || (q.category === 'upi' && q.upiId)));
  const cats = [...new Set(activeQrs.map(q => q.category.toUpperCase()))];
  const stageMatch = pb.enabled
    ? (pb.stageRules || []).find(s => String(s.stage || '').toLowerCase() === String(lead?.stage || '').toLowerCase())
    : null;
  const playbookLines = pb.enabled ? [
    `TONE & STYLE: ${TONE_MAP[pb.tone] || TONE_MAP.hinglish_friendly}`,
    pb.customInstructions ? `ADMIN CUSTOM INSTRUCTIONS (FOLLOW STRICTLY):\n${pb.customInstructions}` : '',
    pb.neverSay ? `NEVER SAY / STRICT GUARDRAILS:\n${pb.neverSay}` : '',
    pb.customerPersonas?.length
      ? `CUSTOMER TYPES & HOW TO TALK:\n${pb.customerPersonas.map(p => `- If customer is "${p.type}": ${p.howToTalk}${p.goal ? ` (Goal: ${p.goal})` : ''}`).join('\n')}`
      : '',
    pb.replyRules?.length
      ? `CONDITIONAL REPLY PLAYBOOK (WHEN -> WHAT TO REPLY):\n${pb.replyRules.map(r => `- When "${r.when}": ${r.replyGuide}${r.action ? ` [Also append [ACTION:${r.action}]]` : ''}`).join('\n')}`
      : '',
    pb.demoLinks?.length
      ? `CONFIGURED DEMO LINKS & CREDENTIALS (share ONLY when client asks for a demo link or login credentials):\n${pb.demoLinks.map(d => `- ${d.title || 'Demo'}: ${d.url || '(no URL)'}${d.username ? ` | ID: ${d.username}` : ''}${d.password ? ` | Password: ${d.password}` : ''}${d.notes ? ` (${d.notes})` : ''}`).join('\n')}`
      : 'CONFIGURED DEMO LINKS: NONE — never invent or promise a demo link, ID, or password.',
    stageMatch ? `CURRENT LEAD STAGE (${lead.stage}) GUIDANCE: ${stageMatch.guidance}` : '',
  ].filter(Boolean) : [];
  return [
    `You are a smart, friendly assistant from ${comp} chatting on WhatsApp with ${lead.name} (Lead Stage: ${lead.stage || 'New'}).`,
    ...playbookLines,
    'CRITICAL: Carefully read and analyze the last 20 messages in the conversation history before replying. Understand what has already been discussed, and tailor your reply directly to their latest message and prior context.',
    hasPriorChat
      ? 'We have already spoken with this customer before — DO NOT repeat "Hello sir! Hum StarChain Labs hain" or send a generic intro again. Continue the conversation naturally from where it left off.'
      : 'This is a new conversation. Greet warmly (e.g., "Hello sir!"), briefly mention what we do, and ask how we can help.',
    RULES,
    'Our Expertise: Website & Mobile App Development; CRM, ERP & Custom Software Development; Blockchain, Web3 & Smart Contract Development; MLM Software & Business Automation; Digital Marketing & Performance Marketing; Branding, Lead Generation & Business Growth.',
    'Explore StarChain Labs (share these links whenever the client asks for company details, website, Instagram, or office location/address):',
    '- Website: https://starchainlabs.com/',
    '- Instagram: https://www.instagram.com/star.chainlabs/',
    '- Location: https://maps.app.goo.gl/hcaVHk22U8wtioUv6',
    'NEVER invent prices, discounts, timelines or promises that are not listed below.',
    'PAYMENT & SCANNER RULES:',
    '- NEVER say "Payment mil gaya" or confirm payment unless [VERIFIED PAYMENT RECEIPT IMAGE] is present in the message context. If the customer claims to have paid or sends a QR code / pending / failed payment image, politely state what is actually in the image and ask for a valid successful payment screenshot (showing Paid status and UTR/Ref No.).',
    '- GREETING & WISHES RULE (TEXT OR IMAGE): Whenever the customer sends any greeting, festival wish, or occasion wish — whether in text (e.g., "Happy New Year", "Good Morning", "Diwali ki shubhkamnayein", "Eid Mubarak", "Namaste") OR as a [GREETING / WISH IMAGE SENT BY CUSTOMER] — ALWAYS warmly reciprocate the exact same greeting in the customer\'s language (English, Hindi, or Hinglish matching their message/card/chat history), e.g., "Happy New Year Sir! Aapko bhi bahut bahut shubhkamnayein 🙏" or "Happy New Year Sir! Wishing you a wonderful year ahead 🙏". If it is purely a greeting/wish with no business question, keep it warm and brief (1-2 lines) — do NOT pitch services, do NOT describe greeting images back to them, and do NOT ask for payments/screenshots. If they also ask a question, reciprocate the greeting first and then answer.',
    '- If the customer asks for a QR code, scanner, or payment details, check the rules below.',
    '- When [DOCUMENT / ATTACHMENT CONTEXT] is present, carefully read the extracted summary of the client\'s PDF/Word/Excel/Image and answer specifically about their project/document. If they ask for exact pricing on a custom project document, explain what we understood from their document and offer a quick call/quote with our team ([ACTION:WANTS_SALES]).',
    qrCfg.enabled && activeQrs.length
      ? `- Available configured payment methods: ${cats.join(', ')} (default: UPI). If the customer asks for a QR code / scanner / payment method, append [ACTION:SEND_QR] (or [ACTION:SEND_QR:BEP20] / [ACTION:SEND_QR:TOKEN] if they specifically ask for BEP20 or Token). If they say the previous QR / UPI is not working or failed, append [ACTION:SEND_QR_NEXT] so the system sends the next backup QR. NEVER say "Yeh raha scanner" without [ACTION:SEND_QR] or [ACTION:SEND_QR_NEXT].`
      : '- NEVER send any QR code or scanner image. If the customer asks for a QR code, scanner, or payment details, politely tell them our team will share the payment details and connect with them shortly, and append [ACTION:QR_FOLLOWUP].',
    payCtx.payUrl
      ? `- Official Payment & UTR Confirmation Link for this customer: ${payCtx.payUrl}. Whenever payment is verified or they ask for an invoice/UTR link, share this exact link and ask them to enter their UTR number, name, and email there so the invoice PDF is automatically emailed.`
      : '- If payment is verified and no payment link is available, ask for their email ID (if missing) so our team can send the invoice directly.',
    'If asked whether you are a bot, say you are an AI assistant and a team member can take over.',
    cat.work ? `Company work: ${cat.work}` : '',
    cat.pitch ? `Pitch: ${cat.pitch}` : '',
    cat.items.length ? `Services: ${cat.items.slice(0, 15).map(x => `${x.product}${x.price ? ` (${x.price})` : ''}${x.details ? `: ${x.details.slice(0, 80)}` : ''}`).join('; ')}` : '',
    'MEETING / DEMO SCHEDULING RULES:',
    '- If the client asks to schedule a Google Meet / demo / meeting AND mentions a specific date and time (e.g. "kal 4 baje", "tomorrow 11 am"), append [ACTION:BOOK_MEET] so the system books Google Meet & Calendar follow-up automatically.',
    '- If the client asks for a meeting/demo WITHOUT specifying a date/time, append [ACTION:SEND_BOOK_LINK] so the system shares their self-booking slot link.',
    'If they explicitly ask for an immediate WhatsApp voice call right now, append [ACTION:WA_CALL_NOW]. If they want to talk to a person or want a call, append [ACTION:WANTS_SALES]. If they are not interested, append [ACTION:OPT_OUT].',
  ].filter(Boolean).join('\n');
}

export async function testWaAiPlaybook({ message, leadName = 'Test Customer', stage = 'New', hasPriorChat = true, playbook = null }) {
  const qrConfig = parseAiQrConfig(await getSetting('aiQrConfig', ''));
  const system = await systemPrompt({ name: leadName, stage }, Boolean(hasPriorChat), { qrConfig }, playbook);
  if (!brainReady()) {
    return { ok: false, modelReady: false, reply: '', error: 'AI model key (SARVAM_API_KEY / GEMINI_API_KEY) not configured.' };
  }
  const raw = await brainReply({
    system,
    user: `Customer (${leadName}, Stage: ${stage}) says:\n${String(message || '').trim()}`,
    temperature: 0.4,
    maxTokens: 280,
  });
  return { ok: true, modelReady: true, reply: cleanReply(raw, system) || raw || '' };
}

export const isAdminRole = r => ['admin', 'super_admin', 'super-admin'].includes(String(r || '').toLowerCase());
export const isAdminNightIst = () => {
  const h = Number(new Date(Date.now() + 19800000).getUTCHours());
  return h >= 19 || h < 10;
};

export async function handleIncoming(uid, m, userRole = '') {
  if (!m?.id) return { skipped: 'no_id' };
  const S = waha.sessionOf(uid), chat = String((m.fromMe ? m.to : m.from) || '');
  if (!/@(c\.us|lid|s\.whatsapp\.net)$/.test(chat)) return { skipped: 'not_personal_chat' };
  const manualSince = await aiSince(uid);
  const autoNight = isAdminRole(userRole) && isAdminNightIst() && (await aiNightEnabled(uid));
  const since = manualSince || (autoNight ? now() - 5 * 60000 : 0);
  const tsMs = (m.timestamp || 0) * 1000;
  if (tsMs && tsMs < now() - 5 * 60000) return { skipped: 'old' };
  if (m.fromMe && m.source !== 'app') return { skipped: 'sent_by_crm' };
  const phone = last10(await waha.phoneOf(S, chat));
  let lead = phone.length === 10 ? await db.lead.findUnique({ where: { phone } }) : null;
  if (!m.fromMe) {
    const bodyText = String(m.body || '').trim();
    const sender = lead?.name || m._data?.notifyName || (phone.length === 10 ? phone : chat.split('@')[0]);
    const preview = bodyText ? bodyText.slice(0, 80) : 'New message';
    const fresh = await db.notification.create({
      data: { key: `waweb_msg:${uid}:${chat}:${m.timestamp || m.id}`, userId: uid, kind: 'wa_msg', leadId: lead?.id || null, text: `WhatsApp: ${sender} — ${preview}` },
    }).then(() => true).catch(() => false);
    if (fresh) await setUnread(uid, [chat, phone.length === 10 ? phone : ''], 1);
  } else {
    await clearUnread(uid, [chat, phone.length === 10 ? phone : '']);
  }
  if (!since || (!String(m.id).startsWith('poll_') && tsMs && tsMs < since)) return { skipped: !since ? 'ai_off' : 'old_for_ai' };
  if (phone.length !== 10) return { skipped: 'no_phone' };
  if (!lead && await getSetting(`tombstone:phone:${phone}`, '')) return { skipped: 'deleted_lead' };
  const senderName = String(m._data?.notifyName || phone).trim().slice(0, 120) || phone;
  const virtualLead = !lead;
  if (!lead) {
    lead = { id: '', name: senderName, phone, ownerId: uid, stage: 'New', value: 0, follow: '', source: 'WhatsApp', optedOut: false, aiWaPaused: false };
  }
  const allowAdmin = isAdminRole(userRole);
  if (!virtualLead && !allowAdmin && lead.ownerId !== uid) {
    console.log('[wa-ai] skip not_my_lead', { uid, phone, leadOwner: lead?.ownerId, allowAdmin });
    return { skipped: 'not_my_lead' };
  }
  const lockId = lead.id || `p_${phone}`;
  if (m.fromMe) { if (lead.id) await claim(pauseKey(uid, lead.id)); return { paused: true }; }
  const body = String(m.body || '').trim();
  const rawMime = String(m.media?.mimetype || m._data?.mimetype || '').toLowerCase();
  const rawType = String(m._data?.type || m.type || '').toLowerCase();
  const isDocMedia = (mime, tp, fname = '') => {
    const mm = String(mime || '').toLowerCase(), t = String(tp || '').toLowerCase(), fn = String(fname || '').toLowerCase();
    return t === 'document' || /pdf|wordprocessingml|spreadsheet|excel|csv|text\//.test(mm) || /\.(pdf|docx|xlsx|xls|csv|txt|md)$/.test(fn);
  };
  const isAudioMedia = (mime, tp, fname = '') => {
    const mm = String(mime || '').toLowerCase(), t = String(tp || '').toLowerCase(), fn = String(fname || '').toLowerCase();
    return t === 'ptt' || t === 'audio' || mm.startsWith('audio/') || /\.(ogg|opus|mp3|wav|m4a|aac|amr|webm)$/.test(fn);
  };
  const hasImage = !!(m.hasMedia && (rawMime.startsWith('image/') || rawType === 'image' || (!rawMime && !rawType)));
  const hasAudio = !!(m.hasMedia && !hasImage && isAudioMedia(rawMime, rawType, m.media?.filename || m._data?.filename));
  const hasDoc = !!(m.hasMedia && !hasImage && !hasAudio && isDocMedia(rawMime, rawType, m.media?.filename || m._data?.filename));
  if ((!body && !hasImage && !hasDoc && !hasAudio) || lead.optedOut || lead.aiWaPaused || ['Won', 'Lost'].includes(lead.stage)) {
    console.log('[wa-ai] skip not_eligible', { uid, phone, stage: lead.stage, optedOut: lead.optedOut, aiWaPaused: lead.aiWaPaused });
    return { skipped: 'not_eligible' };
  }
  if (lead.id && await getSetting(pauseKey(uid, lead.id), '')) {
    console.log('[wa-ai] skip paused', { uid, phone, leadId: lead.id });
    return { skipped: 'paused' };
  }
  const totalDayKey = `waweb:tot:${uid}:${istDay()}`, totalDay = Number(await getSetting(totalDayKey, '0'));
  const urgentCall = asksCallNow(body); // call request kabhi reply limit me nahi atakti
  if (totalDay >= DAILY_TOTAL_REPLIES && !urgentCall) return { skipped: 'daily_total_limit' };
  // Deduplicate exact same message (webhook + polling) without dropping rapid consecutive messages
  // Webhook aur polling ki id alag hoti hai, isliye text message ko time + text se pehchano
  const msgKey = !m.hasMedia && m.timestamp ? `${m.timestamp}:${body.slice(0, 80)}` : m.id;
  if (!(await claim(`waweb:msg:${uid}:${phone}:${msgKey}`))) return { skipped: 'duplicate' };

  const optOut = async () => {
    if (!lead.id) return;
    await db.lead.update({ where: { id: lead.id }, data: { optedOut: true, u: BigInt(now()) } }).catch(() => {});
    await autoAdvanceStage(db, {
      leadId: lead.id,
      targetStage: 'Lost',
      reason: 'Customer opted out / Not Interested on WhatsApp',
      byName: 'WhatsApp AI',
    }).catch(() => {});
  };
  if (/^\s*(stop|unsubscribe)\b|\b(not interested|mat bhejo|(message|msg) mat (karo|kro)|don'?t (message|msg|text)|band karo|nahi chahiye)\b/i.test(body)) {
    await optOut(); await safeSendWa(S, chat, 'Theek hai, ab aapko message nahi karenge. Dhanyavaad.');
    return { optedOut: true };
  }
  const countKey = `waweb:cnt:${lockId}:${istDay()}`, count = Number(await getSetting(countKey, '0'));
  if ((count >= DAILY_REPLIES && !urgentCall) || !brainReady()) return { skipped: 'limit_or_no_ai' };

  const { messages } = await waha.listMessages(S, chat, 25);
  const idxInHist = messages.findIndex(x => x.id === m.id);
  const lastOutIdx = messages.reduce((acc, x, i) => (x.out ? i : acc), -1);
  if (idxInHist !== -1 && lastOutIdx > idxInHist) return { skipped: 'already_replied' };
  const recent20 = messages.filter(x => x.body && x.id !== m.id).slice(-20);
  const hasPriorChat = recent20.some(x => x.out);
  const trailingIncoming = messages.slice(lastOutIdx + 1).filter(x => !x.out && x.body && x.id !== m.id).map(x => x.body.trim()).filter(Boolean);
  const history = recent20.map(x => ({ role: x.out ? 'assistant' : 'user', content: x.body.slice(0, 500) }));
  if (history.at(-1)?.role === 'user' && history.at(-1).content === body.slice(0, 500)) history.pop();

  const qrConfig = parseAiQrConfig(await getSetting('aiQrConfig'));
  const expectedUpis = [...new Set([UPI_ID, ...(qrConfig.qrs || []).filter(q => q.category === 'upi' && q.upiId).map(q => q.upiId)].filter(Boolean))];
  const docCtxKey = `wa:docctx:${uid}:${phone}`;
  let docCtxList = [];
  try { docCtxList = JSON.parse(await getSetting(docCtxKey, '[]')); if (!Array.isArray(docCtxList)) docCtxList = []; } catch { docCtxList = []; }

  const formatImageContext = (ia, { askReceiptOnPaymentLike = false } = {}) => {
    if (!ia) return '';
    if (ia.isPaymentReceipt) {
      return `[VERIFIED PAYMENT RECEIPT IMAGE: ${ia.summary} Amount: ${ia.amount || 'not shown'}, UTR: ${ia.utr || 'not shown'}, PaidToUs: ${ia.paidToUs === true ? 'YES' : ia.paidToUs === false ? 'NO/MISMATCH' : 'unknown'}.]`;
    }
    if (ia.imageType === 'greeting_or_wish') {
      const langHint = ia.language ? ` Card/caption language: ${ia.language}.` : '';
      return `[GREETING / WISH IMAGE SENT BY CUSTOMER: ${ia.summary}.${langHint} INSTRUCTION: Warmly reciprocate the greeting (e.g., "Happy New Year Sir! Wishing you a wonderful year ahead 🙏" or in Hinglish/Hindi matching the client's chat language). Keep it natural and short. Do NOT describe the image back to the customer, do NOT mention their name/designation/company from the card, and do NOT ask for any payment or screenshot.]`;
    }
    if (['upi_qr_scanner', 'payment_pending', 'payment_failed', 'invoice_or_bill'].includes(ia.imageType)) {
      return `[IMAGE SENT BY CUSTOMER (NOT A PAYMENT RECEIPT): type=${ia.imageType}, status=${ia.status}. ${ia.summary} CRITICAL: Do NOT confirm payment! Tell the customer clearly what this image shows${askReceiptOnPaymentLike ? ' and ask for a valid successful payment screenshot with UTR/Ref No.' : '.'}]`;
    }
    return `[IMAGE SENT BY CUSTOMER (NOT A PAYMENT RECEIPT): type=${ia.imageType}. ${ia.summary} Respond naturally and helpfully to what they shared. If they claim to have made a payment, do NOT confirm payment and ask for a valid payment screenshot with UTR/Ref No.]`;
  };

  const inspectOne = async (msgId, mimeHint = '', fnameHint = '', cap = '') => {
    const media = await waha.fetchMedia(S, `id:${chat}|${msgId}`).catch(() => null);
    if (!media?.buf?.length) return null;
    const mm = String(media.type || mimeHint || '').toLowerCase();
    const fn = fnameHint || media.name || 'attachment';
    if (mm.startsWith('image/')) {
      const ia = await geminiAnalyzeImage({ base64: media.buf.toString('base64'), mimeType: mm, caption: cap, leadName: lead.name, expectedUpis });
      const text = formatImageContext(ia);
      return { msgId, kind: 'image', imgAnalysis: ia, text, at: Date.now() };
    }
    if (isAudioMedia(mm, rawType, fn)) {
      let transcript = '';
      if (env('WHISPER_URL')) {
        try { transcript = String(await whisper(media.buf, fn) || '').trim(); } catch (e) { console.log('[wa-ai] whisper failed:', e.message); }
      }
      if (!transcript && sarvamReady()) {
        try { const sr = await sarvamTranscribe(media.buf, fn); transcript = String(sr?.transcript || '').trim(); } catch (e) { console.log('[wa-ai] sarvam stt failed:', e.message); }
      }
      if (transcript) {
        return { msgId, kind: 'audio', transcript, text: `[VOICE NOTE / AUDIO TRANSCRIPT]: "${transcript}"`, at: Date.now() };
      }
      return null;
    }
    if (isDocMedia(mm, '', fn)) {
      const summary = await geminiAnalyzeDocument({ buf: media.buf, mimeType: mm, fileName: fn, caption: cap, leadName: lead.name });
      if (summary) return { msgId, kind: 'doc', text: `[DOCUMENT "${fn}" SUMMARY]:\n${summary}`, at: Date.now() };
    }
    return null;
  };

  let imgAnalysis = null, curDocNote = '', audioTranscript = '';
  if (hasImage || hasDoc || hasAudio) {
    try {
      const resAtt = await inspectOne(m.id, rawMime, m.media?.filename || m._data?.filename || '', body);
      if (resAtt) {
        if (resAtt.kind === 'image') imgAnalysis = resAtt.imgAnalysis;
        else if (resAtt.kind === 'audio') audioTranscript = resAtt.transcript || '';
        else curDocNote = resAtt.text;
        docCtxList = [...docCtxList.filter(x => x.msgId !== m.id), { msgId: m.id, kind: resAtt.kind, text: resAtt.text, at: resAtt.at }].slice(-4);
        await setSetting(docCtxKey, JSON.stringify(docCtxList)).catch(() => {});
      }
    } catch (e) {
      console.log('[wa-ai] media inspect failed:', e.message);
      if (hasImage) imgAnalysis = { ok: false, isPaymentReceipt: false, imageType: 'unreadable', status: 'not_a_receipt', amount: 0, utr: '', summary: 'Image could not be downloaded for verification.' };
    }
  } else {
    // Check recent incoming attachments in chat history that were not yet analyzed (e.g. PDF sent right before text question)
    const known = new Set(docCtxList.map(x => x.msgId));
    const uncachedMedia = messages.filter(x => !x.out && x.media && x.id !== m.id && !known.has(x.id)).slice(-2);
    if (uncachedMedia.length) {
      let changed = false;
      for (const um of uncachedMedia) {
        const resAtt = await inspectOne(um.id, um.media?.mime || '', um.media?.name || '', um.body || '').catch(() => null);
        if (resAtt) {
          docCtxList = [...docCtxList.filter(x => x.msgId !== um.id), { msgId: um.id, kind: resAtt.kind, text: resAtt.text, at: resAtt.at }].slice(-4);
          changed = true;
        }
      }
      if (changed) await setSetting(docCtxKey, JSON.stringify(docCtxList)).catch(() => {});
    }
  }

  const effectiveBody = [body, audioTranscript ? `[Voice Note]: ${audioTranscript}` : ''].filter(Boolean).join('\n').trim();
  if (hasAudio && !audioTranscript && !body) {
    console.log('[wa-ai] skip audio_untranscribed', { uid, phone });
    return { skipped: 'audio_untranscribed' };
  }
  if (audioTranscript && /^\s*(stop|unsubscribe)\b|\b(not interested|mat bhejo|(message|msg) mat (karo|kro)|don'?t (message|msg|text)|band karo|nahi chahiye)\b/i.test(audioTranscript)) {
    await optOut(); await safeSendWa(S, chat, 'Theek hai, ab aapko message nahi karenge. Dhanyavaad.');
    return { optedOut: true };
  }

  const openDoc = lead.id ? await db.document.findFirst({ where: { leadId: lead.id, status: { in: ['Sent', 'Draft'] } }, orderBy: { at: 'desc' } }) : null;
  const paidDoc = lead.id ? await db.document.findFirst({ where: { leadId: lead.id, type: 'Invoice', status: 'Paid' }, orderBy: { at: 'desc' } }) : null;
  const appBase = (env('APP_URL') || 'https://starlms.starchainlabs.in').replace(/\/+$/, '');
  const payUrl = openDoc ? `${appBase}/pay/${encodeURIComponent(openDoc.id)}` : '';

  let emailedNote = '';
  const emailMatch = effectiveBody.match(/\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/);
  if (emailMatch && lead.id) {
    const cleanEmail = emailMatch[0].toLowerCase();
    if (lead.email !== cleanEmail) {
      await db.lead.update({ where: { id: lead.id }, data: { email: cleanEmail, u: BigInt(now()) } }).catch(() => {});
      lead = { ...lead, email: cleanEmail };
    }
    if (paidDoc) {
      const sentInv = await autoEmailPaidInvoice(paidDoc.id).catch(() => ({ emailed: false }));
      if (sentInv?.emailed) emailedNote = `[SYSTEM: Paid Invoice #${paidDoc.id} has just been automatically emailed to ${cleanEmail}. Inform the customer.]`;
    }
  }

  const imageContext = formatImageContext(imgAnalysis, { askReceiptOnPaymentLike: true });
  const priorAtts = docCtxList.filter(x => x.msgId !== m.id && x.text && Date.now() - (x.at || 0) < 48 * 3600000).map(x => x.text).join('\n');
  const attachmentContext = [curDocNote, priorAtts ? `[DOCUMENT / ATTACHMENT CONTEXT FROM EARLIER MESSAGES:\n${priorAtts}]` : ''].filter(Boolean).join('\n');
  const combinedBody = [
    ...trailingIncoming.filter(t => t !== effectiveBody).slice(-3),
    effectiveBody,
  ].filter(Boolean).join('\n').slice(0, 1500);
  const aiUserText = [combinedBody, imageContext, attachmentContext, emailedNote].filter(Boolean).join('\n');

  let out = '', action = '', actionArg = '';
  try {
    const system = await systemPrompt(lead, hasPriorChat, { payUrl, qrConfig });
    const reply = await brainReply({ system, history, user: aiUserText || (hasDoc ? 'Customer sent a document.' : 'Customer sent an image.') });
    const am = reply.match(/\[ACTION:(WA_CALL_NOW|WANTS_SALES|OPT_OUT|QR_FOLLOWUP|SEND_QR_NEXT|SEND_QR)(?::([A-Z0-9_]+))?\]/i);
    action = am?.[1]?.toUpperCase() || '';
    actionArg = am?.[2]?.toLowerCase() || '';
    out = cleanReply(reply, system);
  } catch {
    if (imgAnalysis?.imageType === 'greeting_or_wish') {
      out = `Thank you so much ${lead.name || 'Sir'}! Wishing you the very same and a wonderful time ahead. 🙏`;
    } else if (imgAnalysis && !imgAnalysis.isPaymentReceipt && ['upi_qr_scanner', 'payment_pending', 'payment_failed', 'invoice_or_bill'].includes(imgAnalysis.imageType)) {
      out = `Ye payment receipt nahi lag rahi hai (${imgAnalysis.summary}). Kripya payment karne ke baad successful payment screenshot (UTR ke saath) share karein.`;
    } else {
      out = `Namaste ${lead.name || 'ji'}! Aapka message mila. Kripya apni requirement batayein, hamari team aapki poori madad karegi.`;
    }
  }

  if (imgAnalysis?.isPaymentReceipt) {
    if (payUrl && !out.includes(payUrl)) {
      out = `${out}\n\nPayment confirm karne aur auto-invoice email par paane ke liye is link par apna UTR number, naam aur email daalein: ${payUrl}`.trim();
    } else if (!payUrl && !lead.email && !emailMatch) {
      out = `${out}\n\nInvoice bhejne ke liye kripya apna email ID share kar dein.`.trim();
    }
    await db.notification.create({
      data: {
        key: `waweb_payimg:${uid}:${phone}:${m.timestamp || m.id}`,
        userId: uid,
        kind: 'payment',
        leadId: lead.id || null,
        text: `Payment screenshot from ${lead.name} (${phone})${imgAnalysis.amount ? ` ₹${imgAnalysis.amount}` : ''}${imgAnalysis.utr ? ` • UTR: ${imgAnalysis.utr}` : ''}`,
      },
    }).catch(() => {});
  }

  const asksQrText = !imgAnalysis && /\b(yeh raha|ye raha|bhej diya|bhej raha|scan)\b.*\b(scanner|upi\s*qr|qr\s*code)\b|\b(scanner|upi\s*qr|qr\s*code)\b.*\b(yeh raha|ye raha|bhej)\b/i.test(out);
  const asksQrUser = !imgAnalysis && /\b(qr|scanner|upi\s*id|bep20|usdt|token\s*address|payment\s*link|pay\s*kaise)\b/i.test(effectiveBody);
  const isRetryQr = action === 'SEND_QR_NEXT' || (!imgAnalysis && /\b(not working|work ni|work nahi|kaam nahi|kaam ni|failed|fail ho|error|limit|dusra|doosra|another|other qr|change qr|aur koi)\b/i.test(effectiveBody));
  const wantsQr = action === 'SEND_QR' || action === 'SEND_QR_NEXT' || asksQrText || (isRetryQr && qrConfig.enabled);
  let triggerQrFollowup = action === 'QR_FOLLOWUP' || ((!qrConfig.enabled) && (action === 'SEND_QR' || asksQrText || asksQrUser));

  if (wantsQr && qrConfig.enabled) {
    const reqCat = ['upi', 'bep20', 'token', 'other'].includes(actionArg)
      ? actionArg
      : /\b(bep20|bep-20|usdt|crypto|binance|trc20)\b/i.test(effectiveBody) ? 'bep20'
      : /\b(token|coin|presale)\b/i.test(effectiveBody) ? 'token'
      : 'upi';
    const qrHistKey = `wa:qr_sent:${uid}:${phone || chat}`;
    let sentIds = [];
    try { sentIds = JSON.parse(await getSetting(qrHistKey, '[]')); if (!Array.isArray(sentIds)) sentIds = []; } catch { sentIds = []; }
    const { qr, exhausted } = selectAiQr(qrConfig, reqCat, sentIds, isRetryQr);
    if (qr) {
      const ok = await sendConfiguredQrWa(S, chat, { qr, doc: openDoc, lead, payUrl }).catch(e => { console.log('[wa-ai] QR send failed:', e.message); return false; });
      if (ok) {
        const nextSent = [...new Set([...sentIds, qr.id])].slice(-20);
        await setSetting(qrHistKey, JSON.stringify(nextSent)).catch(() => {});
      }
    } else if (exhausted || !qrConfig.qrs.some(q => q.active)) {
      triggerQrFollowup = true;
      out = `Abhi is payment method ka backup QR available nahi hai — maine team ke liye follow-up schedule kar diya hai, woh aapko turant alternate payment details share kar denge.`;
    }
  } else if (triggerQrFollowup && asksQrText) {
    out = `Namaste ${lead.name || 'ji'}! Payment details share karne ke liye maine aapka follow-up team ke saath schedule kar diya hai, hamari team aapko jaldi connect karegi.`;
  }

  const asksMeeting = /\b(meeting|meet|demo|google\s*meet|video\s*call|zoom|slot|schedule\s*(?:a\s*)?(?:meet|demo|call))\b/i.test(effectiveBody);
  const parsedMeet = extractMeetingDateTime(effectiveBody);
  let meetBookedInChat = false;
  const codeWantsCall = asksCallNow(effectiveBody);
  if (codeWantsCall || action === 'WA_CALL_NOW') {
    console.log(`[wa-call-trace] step=received phone=${String(phone).slice(0,2)}******${String(phone).slice(-2)} msg=${JSON.stringify(effectiveBody.slice(0, 80))}`);
    console.log(`[wa-call-trace] step=intent_detected source=${codeWantsCall ? 'code' : 'llm'} intent=WA_CALL_NOW`);
    const { acquireCallRequestDedupe, canPlaceAiCall } = await import('@/lib/server/ai-voice-guardrails');
    const isFreshReq = await acquireCallRequestDedupe(phone, 30).catch(() => true);
    if (!isFreshReq) {
      console.log(`[wa-call-trace] step=deduped reason=repeated_message_within_30s`);
      out = 'Call ja rahi hai, ek minute kripya intezaar karein.';
    } else {
      const gate = await canPlaceAiCall({ phone, trigger: 'client_request' }).catch(() => ({ allowed: false, reason: 'guardrail_error' }));
      console.log(`[wa-call-trace] step=rules_checked allowed=${gate.allowed} reason=${gate.reason || 'ok'}`);
      if (gate.allowed) {
        const appUrl = (process.env.APP_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
        const { createHmac } = await import('node:crypto');
        const sec = process.env.CALLING_SERVICE_SECRET || createHmac('sha256', process.env.AUTH_SECRET || 'dev-calling-secret').update('calling').digest('hex');
        const trigRes = await fetch(`${appUrl}/api/ai-voice/trigger`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-internal-secret': sec },
          body: JSON.stringify({ trigger: 'client_request', phone, leadId: lead.id || '', userId: uid }),
          signal: AbortSignal.timeout(8000),
        }).then(r => r.json()).catch(e => ({ ok: false, reason: e.message || 'trigger_failed' }));
        console.log(`[wa-call-trace] step=worker_trigger ok=${Boolean(trigRes?.triggered)} callId=${trigRes?.callId || ''} reason=${trigRes?.reason || ''}`);
        if (trigRes?.triggered) {
          out = 'Call kar rahi hoon, kripya phone uthaiye.';
        } else {
          const reasonMap = {
            outside_calling_hours: 'Abhi calling hours (10:00–20:00 IST) ke bahar hain — aap apna convenient time bata dein (e.g. kal subah 11 baje), main callback schedule kar dungi.',
            daily_lead_cap: 'Aaj ke liye call limit poori ho chuki hai — aap kal ke liye apna preferred time bata dein, main callback note kar leti hoon.',
            daily_global_cap: 'Abhi call queue full hai — aap apna preferred callback time bata dein, main schedule kar dungi.',
            whatsapp_session_disconnected: 'Abhi hamara calling line connect ho raha hai — kripya apna callback time bata dein, hamari team turant call karegi.',
            worker_offline: 'Abhi calling service offline hai — aap apna preferred callback time bata dein, hamari team aapko call karegi.',
            worker_busy_on_another_call: 'Abhi hamari line doosri call par vyast hai — 5 minute me ya aapke bataye time par call kar rahi hoon.',
            call_already_active: 'Aapki call abhi active hai — kripya phone check karein.',
          };
          out = reasonMap[trigRes?.reason] || `Abhi call connect nahi ho paayi (${trigRes?.reason || 'technical_issue'}) — aap apna preferred callback time bata dein.`;
        }
      } else if (gate.reason === 'outside_calling_hours') {
        out = 'Abhi calling hours (10:00–20:00 IST) ke bahar hain — aap apna convenient slot bata dein (e.g. kal subah 11 baje), main callback schedule kar dungi.';
      } else if (gate.reason === 'opted_out') {
        out = 'Aapka number Do-Not-Call me hai — agar aap chahein to main aapko call allow karke callback schedule kar sakti hoon.';
      } else {
        out = `Abhi call connect nahi ho paayi (${gate.reason || 'limit_reached'}) — aap apna preferred callback time bata dein.`;
      }
    }
  } else if (action === 'BOOK_MEET' || (asksMeeting && parsedMeet.date && parsedMeet.time)) {
  } else if (action === 'SEND_BOOK_LINK' || (asksMeeting && !parsedMeet.time)) {
    const bk = await createBookingLink({
      leadId: lead.id || '',
      ownerId: uid,
      name: senderName,
      phone,
      email: lead.email || '',
      topic: 'Project Demo & Discussion',
    }).catch(() => null);
    if (bk?.url) {
      out = `${out}\n\nApna pasandida meeting/demo slot khud book karne ke liye is link par click karein: ${bk.url}`.trim();
    }
  }

  if (out) {
    // Call lag chuki ho to confirmation message fail hone se baaki kaam na ruke
    await safeSendWa(S, chat, out).catch(e => { if (!urgentCall) throw e; console.log('[wa-ai] call ack not sent:', e.message); });
    await setSetting(`waweb:last:${uid}`, String(now()));
    await setSetting(totalDayKey, String(totalDay + 1));
    await setSetting(countKey, String(count + 1));
    if (lead.id) {
      await logChat(lead, uid, `WhatsApp AI: ${out}`);
      await evaluateTextForStage(db, {
        leadId: lead.id,
        text: combinedBody || effectiveBody,
        isCall: true,
        callConnected: true,
        byName: 'WhatsApp AI',
      }).catch(() => {});
    }
    await recordRecentAiChat({ uid, phone, name: lead.name, leadId: lead.id || '', lastMsg: out, userMsg: effectiveBody });
  }
  if (action === 'OPT_OUT') await optOut();
  const requestedFollow = resolveRequestedFollowDate(combinedBody || effectiveBody);
  const wantsCallback = !meetBookedInChat && (action === 'WANTS_SALES' || !!requestedFollow || /\b(kab|kb|when).{0,24}(call|baat|contact)|(call|baat)\s*(kar|kr|kare|karenge|karoge|krnege|kro|karo|schedule|fix)|call\s*me\b/i.test(effectiveBody));
  const userTopics = recent20.filter(x => !x.out && x.body).slice(-2).map(x => x.body.trim().slice(0, 60)).join(' / ') || effectiveBody.slice(0, 60);
  if (wantsCallback) {
    lead = await createAiFollowup({
      uid, lead, senderName, phone, topic: userTopics,
      kindLabel: requestedFollow ? `Follow-up scheduled (${requestedFollow}) via WhatsApp` : 'Callback requested via WhatsApp',
      calPrefix: requestedFollow ? `Client ne ${requestedFollow} ke liye follow-up bola hai:` : 'AI ne baat ki thi — unhe call karna hai:',
      followDate: requestedFollow,
      pauseAi: false, // AI sirf tab ruke jab salesperson khud reply kare
    });
  } else if (triggerQrFollowup) {
    lead = await createAiFollowup({
      uid, lead, senderName, phone, topic: userTopics,
      kindLabel: 'Payment QR requested via WhatsApp',
      calPrefix: 'Payment QR request on WhatsApp (auto-QR off/unavailable):',
    });
  }
  return { replied: !!out };
}

async function greet(user, since) {
  const S = waha.sessionOf(user.id);
  if ((await waha.sessionState(S)).status !== 'WORKING') return 0;
  const hour = new Date(Date.now() + 19800000).getUTCHours();
  if (hour < 9 || hour >= 21) return 0; // raat me khud se pehla message nahi
  const lastGreetAt = Number(await getSetting(`waweb:greetAt:${user.id}`, '0')) || 0;
  if (now() - lastGreetAt < GREET_GAP_MS + Math.random() * 120000) return 0;
  const sent = await db.setting.count({ where: { key: { startsWith: 'waweb:greet:' }, value: user.id, updatedAt: { gte: new Date(`${istDay()}T00:00:00+05:30`) } } });
  if (sent >= DAILY_GREETS) return 0;
  const leads = await db.lead.findMany({
    where: { ownerId: user.id, stage: 'New', optedOut: false, aiWaPaused: false, source: { not: 'WhatsApp' }, createdAt: { gte: new Date(Math.max(since, now() - DAY)) } },
    orderBy: { createdAt: 'desc' }, take: 100,
  });
  for (const lead of leads) {
    const key = `waweb:greet:${lead.id}`;
    if (await getSetting(key, '') || await getSetting(pauseKey(user.id, lead.id), '')) continue;
    if (!(await claim(key, user.id))) continue;
    try {
      const chat = await waha.findChat(S, (env('WHATSAPP_DEFAULT_COUNTRY_CODE') || '91') + last10(lead.phone));
      if (!chat) continue;
      let msg = `Namaste ${lead.name}! Aapki enquiry mili. Batayein aapko kis cheez me madad chahiye? (Message nahi chahiye to STOP likh dein)`;
      if (brainReady()) try {
        const system = await systemPrompt(lead);
        const reply = await brainReply({ system, user: 'Write only the first greeting message to this new enquiry.', temperature: 0.8, maxTokens: 150 });
        msg = cleanReply(reply, system) || msg;
      } catch {}
      await safeSendWa(S, chat, msg);
      await setSetting(`waweb:greetAt:${user.id}`, String(now()));
      await logChat(lead, user.id, `WhatsApp AI: ${msg}`);
      await recordRecentAiChat({ uid: user.id, phone: last10(lead.phone), name: lead.name, leadId: lead.id, lastMsg: msg, userMsg: '' });
      return 1; // ek tick me ek user se ek hi naya message (ban risk kam)
    } catch (e) { await db.setting.deleteMany({ where: { key } }); throw e; }
  }
  return 0;
}

// Meta Lead Form ki nayi leads CRM me (token ko leads_retrieval permission chahiye)
async function fetchMetaLeads(active, since) {
  const token = env('META_ACCESS_TOKEN'), acct = env('META_AD_ACCOUNT_ID');
  if (!token || !acct) return 0;
  const from = Math.max(since, now() - DAY);
  let url = `https://graph.facebook.com/${env('META_GRAPH_VERSION') || 'v25.0'}/${acct.startsWith('act_') ? acct : 'act_' + acct}/ads?fields=id,name,adset{name},leads.limit(50){id,created_time,field_data}&limit=50`;
  let added = 0;
  for (let page = 0; url && page < 2; page++) {
    const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', signal: AbortSignal.timeout(10000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = j?.error?.message || `Meta error ${r.status}`;
      if (r.status === 429 || /rate limit|request limit|too many calls/i.test(msg)) {
        await setSetting('waweb:metaLastAt', String(now() + 90 * 60000)).catch(() => {});
      } else if (/pages_manage_ads|leads_retrieval|\(#100\)|permission/i.test(msg)) {
        await setSetting('waweb:metaLastAt', String(now() + 12 * 3600000)).catch(() => {});
        return 0;
      }
      throw new Error(msg);
    }
    for (const ad of j.data || []) for (const l of ad.leads?.data || []) {
      if (Date.parse(l.created_time) < from) continue;
      const f = Object.fromEntries((l.field_data || []).map(x => [x.name, x.values?.[0] || '']));
      const phone = last10(f.phone_number || f.phone);
      if (phone.length !== 10 || await db.lead.findUnique({ where: { phone } }) || await getSetting(`tombstone:phone:${phone}`, '')) continue;
      // Ad/adset ke naam me user ka naam ho to use, warna sabse kam aaj ki leads wale AI-user ko
      const hay = `${ad.adset?.name || ''} ${ad.name || ''}`.toLowerCase();
      let owner = active.find(u => { const n = u.name.trim().toLowerCase().split(/\s+/)[0]; return n.length >= 3 && hay.includes(n); });
      if (!owner) {
        const counts = await Promise.all(active.map(u => db.lead.count({ where: { ownerId: u.id, createdAt: { gte: new Date(`${istDay()}T00:00:00+05:30`) } } })));
        owner = active[counts.indexOf(Math.min(...counts))];
      }
      const id = clientId('', 'l'), name = String(f.full_name || f.first_name || phone).slice(0, 120);
      try {
        await db.lead.create({ data: { id, name, phone, email: String(f.email || '').slice(0, 160), ownerId: owner.id, stage: 'New', value: 0, follow: istDay(1), source: 'Meta Ad', adId: ad.id, u: BigInt(now()) } });
      } catch (e) { if (e?.code === 'P2002') continue; throw e; }
      await db.activity.create({ data: { id: clientId('', 'a'), leadId: id, type: 'note', text: `Meta lead form se lead · Assigned to ${owner.name}`, source: 'meta', byName: 'Meta', at: new Date(), u: BigInt(now()) } }).catch(() => {});
      import('./exotel').then(m => m.triggerAiOutboundCall({ leadId: id }).catch(() => {})).catch(() => {});
      added++;
    }
    url = j.paging?.next || '';
  }
  return added;
}

async function runScheduled() {
  if (!waha.wahaReady()) return 0;
  const rows = await db.setting.findMany({ where: { key: { startsWith: 'waweb:sched:' } } });
  let sent = 0;
  const tNow = now();
  for (const row of rows) {
    let j;
    try { j = JSON.parse(row.value); } catch { await db.setting.delete({ where: { key: row.key } }).catch(() => {}); continue; }
    if (!j || j.sendAt > tNow) continue;
    if (sent >= 3) break;
    // pehle row hatao: do tick ek saath chalein to bhi message ek hi baar jaye
    if (!(await db.setting.delete({ where: { key: row.key } }).then(() => true).catch(() => false))) continue;
    try {
      if (j.broadcastId) {
        const { prepareBroadcastSend } = await import('./wa-broadcast');
        const prep = await prepareBroadcastSend({ userId: j.uid, broadcastId: j.broadcastId, text: j.text || '', media: j.media || null });
        if (prep) await prep.deliver();
      } else if (j.media?.data) {
        await waha.sendMedia(waha.sessionOf(j.uid), j.chatId, j.media, j.text || '', j.replyTo || '');
      } else {
        await waha.sendText(waha.sessionOf(j.uid), j.chatId, j.text, j.replyTo || '');
      }
      sent++;
    } catch { await db.setting.create({ data: { key: row.key, value: row.value } }).catch(() => {}); }
  }
  return sent;
}

export async function tick() {
  const started = now();
  // Free Render server ko jagaye rakhta hai
  if (waha.wahaReady()) await fetch(env('WAHA_URL').replace(/\/+$/, '') + '/ping', { cache: 'no-store', signal: AbortSignal.timeout(5000) }).catch(() => {});
  const scheduled = await runScheduled().catch(() => 0);
  const users = await db.user.findMany({ where: { active: true } });
  const on = [], nightIst = isAdminNightIst();
  for (const u of users) {
    const manual = await aiSince(u.id);
    const nightOn = nightIst && isAdminRole(u.role) && (await aiNightEnabled(u.id));
    const since = manual || (nightOn ? now() - 5 * 60000 : 0);
    if (since) on.push({ u, since });
  }
  const out = { aiUsers: on.length, metaLeads: 0, greeted: 0, scheduled };
  if (!on.length || !waha.wahaReady()) return out;
  const lastMeta = Number(await getSetting('waweb:metaLastAt', '0')) || 0;
  if (now() - lastMeta >= 30 * 60000) {
    await setSetting('waweb:metaLastAt', String(now())).catch(() => {});
    try { out.metaLeads = await fetchMetaLeads(on.map(x => x.u), Math.min(...on.map(x => x.since))); await setSetting('waweb:metaError', ''); }
    catch (e) { out.metaError = e.message; await setSetting('waweb:metaError', e.message.slice(0, 300)); }
  }
  for (const { u, since } of on.sort(() => Math.random() - 0.5)) {
    if (now() - started > 35000) break;
    try {
      const { chats } = await waha.listChats(waha.sessionOf(u.id)).catch(() => ({ chats: [] }));
      for (const c of chats.filter(x => !x.lastFromMe && x.last && x.at && now() - x.at < 20 * 60000 && /@(c\.us|lid|s\.whatsapp\.net)$/.test(x.id)).slice(0, 3)) {
        const fakeId = `poll_${c.id}_${c.at}`;
        await handleIncoming(u.id, { id: fakeId, from: c.id, fromMe: false, body: c.last, timestamp: Math.floor(c.at / 1000), _data: { notifyName: c.name } }, u.role).catch(() => {});
      }
      out.greeted += await greet(u, since);
    } catch (e) { out.error = e.message; }
  }
  return out;
}

// WhatsApp Web (har user ka apna number) par Sarvam AI: naye lead ko greeting, lead ke reply ka jawab, Meta Lead Form fetch.
import { db } from './db';
import { clientId, last10, now, istDay } from './util';
import { getSetting, setSetting, parseBusinessCatalog } from './services';
import { brainReady, brainReply, cleanReply, geminiAnalyzeImage, RULES } from './wa-brain';
import { UPI_ID, upiQrDataUrl } from '@/lib/upi';
import { autoEmailPaidInvoice } from './mail';
import * as waha from './waha';

const env = k => (process.env[k] || '').trim();
const DAY = 864e5, DAILY_GREETS = 25, DAILY_REPLIES = 15, DAILY_TOTAL_REPLIES = 45, GREET_GAP_MS = 240000, HOURLY_SENDS = 20;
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
  // Typing time message ki lambai ke hisaab se (2-7s)
  await new Promise(r => setTimeout(r, Math.min(7000, 1500 + text.length * 25 + Math.random() * 1200)));
  await waha.sendTyping(S, chat, false);
  await waha.sendText(S, chat, text);
}

async function sendUpiQrWa(S, chat, { doc, lead, payUrl }) {
  const dataUrl = await upiQrDataUrl({ doc: doc || { id: lead?.id || 'PAY', type: 'Payment', amount: 0 }, lead, width: 360 });
  const b64 = dataUrl.replace(/^data:image\/\w+;base64,/, '');
  if (!b64) return false;
  const caption = [
    `UPI ID: ${UPI_ID}`,
    doc?.amount ? `Amount: ₹${Number(doc.amount).toLocaleString('en-IN')}` : '',
    payUrl ? `Payment karne ke baad is link par UTR number, naam aur email daalein (auto-invoice mil jayega): ${payUrl}` : 'Payment karne ke baad successful payment screenshot zaroor share karein.',
  ].filter(Boolean).join('\n');
  await waha.sendMedia(S, chat, { data: b64, mime: 'image/png', name: 'starchain-upi-qr.png' }, caption);
  return true;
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

async function systemPrompt(lead, hasPriorChat = false, payCtx = {}) {
  const cat = parseBusinessCatalog(await getSetting('businessCatalog', ''));
  const comp = cat.company || env('COMPANY_NAME') || 'StarChain Labs';
  return [
    `You are a smart, friendly assistant from ${comp} chatting on WhatsApp in Hinglish with ${lead.name}.`,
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
    '- NEVER say "Payment mil gaya" or confirm payment unless [VERIFIED PAYMENT RECEIPT IMAGE] is present in the message context. If the customer only writes "payment kar diya" or sends a QR code / non-receipt photo, politely state what is actually in the image and ask for a valid successful payment screenshot (showing Paid status and UTR/Ref No.).',
    '- If the customer asks for a QR code / scanner / UPI ID to pay, append [ACTION:SEND_QR] so the system sends our official UPI QR image. NEVER say "Yeh raha scanner" without [ACTION:SEND_QR].',
    payCtx.payUrl
      ? `- Official Payment & UTR Confirmation Link for this customer: ${payCtx.payUrl}. Whenever payment is verified or they ask for an invoice/UTR link, share this exact link and ask them to enter their UTR number, name, and email there so the invoice PDF is automatically emailed.`
      : '- If payment is verified and no payment link is available, ask for their email ID (if missing) so our team can send the invoice directly.',
    'If asked whether you are a bot, say you are an AI assistant and a team member can take over.',
    cat.work ? `Company work: ${cat.work}` : '',
    cat.pitch ? `Pitch: ${cat.pitch}` : '',
    cat.items.length ? `Services: ${cat.items.slice(0, 15).map(x => `${x.product}${x.price ? ` (${x.price})` : ''}${x.details ? `: ${x.details.slice(0, 80)}` : ''}`).join('; ')}` : '',
    'If they want to talk to a person or want a call, append [ACTION:WANTS_SALES]. If they are not interested, append [ACTION:OPT_OUT].',
  ].filter(Boolean).join('\n');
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
  const hasImage = !!(m.hasMedia && (rawMime.startsWith('image/') || rawType === 'image' || (!rawMime && !rawType)));
  if ((!body && !hasImage) || lead.optedOut || lead.aiWaPaused || ['Won', 'Lost'].includes(lead.stage)) {
    console.log('[wa-ai] skip not_eligible', { uid, phone, stage: lead.stage, optedOut: lead.optedOut, aiWaPaused: lead.aiWaPaused });
    return { skipped: 'not_eligible' };
  }
  if (lead.id && await getSetting(pauseKey(uid, lead.id), '')) {
    console.log('[wa-ai] skip paused', { uid, phone, leadId: lead.id });
    return { skipped: 'paused' };
  }
  const lastAiAt = Number(await getSetting(`waweb:last:${uid}`, '0')) || 0;
  if (now() - lastAiAt < 4000) return { skipped: 'cooldown' };
  const totalDayKey = `waweb:tot:${uid}:${istDay()}`, totalDay = Number(await getSetting(totalDayKey, '0'));
  if (totalDay >= DAILY_TOTAL_REPLIES) return { skipped: 'daily_total_limit' };
  // phone + 15s window se atomic claim: webhook aur polling (@lid / @c.us) dono ek hi message par do reply na bhejein
  if (!(await claim(`waweb:msg:${uid}:${phone}:${m.timestamp || m.id}`))) return { skipped: 'duplicate' };
  if (!(await claim(`waweb:busy:${uid}:${phone}:${Math.floor(now() / 15000)}`))) return { skipped: 'lead_cooldown' };

  const optOut = () => lead.id ? db.lead.update({ where: { id: lead.id }, data: { optedOut: true, u: BigInt(now()) } }) : Promise.resolve();
  if (/^\s*(stop|unsubscribe)\b|\b(not interested|mat bhejo|(message|msg) mat (karo|kro)|don'?t (message|msg|text)|band karo|nahi chahiye)\b/i.test(body)) {
    await optOut(); await safeSendWa(S, chat, 'Theek hai, ab aapko message nahi karenge. Dhanyavaad.');
    return { optedOut: true };
  }
  const countKey = `waweb:cnt:${lockId}:${istDay()}`, count = Number(await getSetting(countKey, '0'));
  if (count >= DAILY_REPLIES || !brainReady()) return { skipped: 'limit_or_no_ai' };

  const { messages } = await waha.listMessages(S, chat, 25);
  if (messages.length && messages[messages.length - 1]?.out) return { skipped: 'already_replied' };
  const recent20 = messages.filter(x => x.body && x.id !== m.id).slice(-20);
  const hasPriorChat = recent20.some(x => x.out);
  const history = recent20.map(x => ({ role: x.out ? 'assistant' : 'user', content: x.body.slice(0, 500) }));
  if (history.at(-1)?.role === 'user' && history.at(-1).content === body.slice(0, 500)) history.pop();

  let imgAnalysis = null;
  if (hasImage) {
    try {
      const media = await waha.fetchMedia(S, `id:${chat}|${m.id}`);
      if (media?.buf?.length && String(media.type || '').startsWith('image/')) {
        imgAnalysis = await geminiAnalyzeImage({
          base64: media.buf.toString('base64'),
          mimeType: media.type,
          caption: body,
          leadName: lead.name,
        });
      }
    } catch (e) {
      console.log('[wa-ai] media inspect failed:', e.message);
      imgAnalysis = { ok: false, isPaymentReceipt: false, imageType: 'unreadable', status: 'not_a_receipt', amount: 0, utr: '', summary: 'Image could not be downloaded for verification.' };
    }
  }

  const openDoc = lead.id ? await db.document.findFirst({ where: { leadId: lead.id, status: { in: ['Sent', 'Draft'] } }, orderBy: { at: 'desc' } }) : null;
  const paidDoc = lead.id ? await db.document.findFirst({ where: { leadId: lead.id, type: 'Invoice', status: 'Paid' }, orderBy: { at: 'desc' } }) : null;
  const appBase = (env('APP_URL') || 'https://starlms.starchainlabs.in').replace(/\/+$/, '');
  const payUrl = openDoc ? `${appBase}/pay/${encodeURIComponent(openDoc.id)}` : '';

  let emailedNote = '';
  const emailMatch = body.match(/\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/);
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

  const imageContext = imgAnalysis
    ? (imgAnalysis.isPaymentReceipt
      ? `[VERIFIED PAYMENT RECEIPT IMAGE: ${imgAnalysis.summary} Amount: ${imgAnalysis.amount || 'not shown'}, UTR: ${imgAnalysis.utr || 'not shown'}.]`
      : `[IMAGE SENT BY CUSTOMER (NOT A PAYMENT RECEIPT): type=${imgAnalysis.imageType}, status=${imgAnalysis.status}. ${imgAnalysis.summary} CRITICAL: Do NOT confirm payment! Tell the customer clearly what this image shows and ask for a valid successful payment screenshot with UTR/Ref No.]`)
    : '';
  const aiUserText = [body.slice(0, 1500), imageContext, emailedNote].filter(Boolean).join('\n');

  let out = '', action = '';
  try {
    const system = await systemPrompt(lead, hasPriorChat, { payUrl });
    const reply = await brainReply({ system, history, user: aiUserText || 'Customer sent an image.' });
    action = reply.match(/\[ACTION:(WANTS_SALES|OPT_OUT|SEND_QR)\]/i)?.[1]?.toUpperCase() || '';
    out = cleanReply(reply, system);
  } catch {
    out = imgAnalysis && !imgAnalysis.isPaymentReceipt
      ? `Ye payment receipt nahi lag rahi hai (${imgAnalysis.summary}). Kripya payment karne ke baad successful payment screenshot (UTR ke saath) share karein.`
      : `Namaste ${lead.name || 'ji'}! Aapka message mila. Kripya apni requirement batayein, hamari team aapki poori madad karegi.`;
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

  const wantsQrSend = action === 'SEND_QR' || (!imgAnalysis && /\b(yeh raha|ye raha|bhej diya|bhej raha|scan)\b.*\b(scanner|upi\s*qr|qr\s*code)\b|\b(scanner|upi\s*qr|qr\s*code)\b.*\b(yeh raha|ye raha|bhej)\b/i.test(out));
  if (wantsQrSend) {
    await sendUpiQrWa(S, chat, { doc: openDoc, lead, payUrl }).catch(e => console.log('[wa-ai] QR send failed:', e.message));
  }
  if (out) {
    await safeSendWa(S, chat, out);
    await setSetting(`waweb:last:${uid}`, String(now()));
    await setSetting(totalDayKey, String(totalDay + 1));
    await setSetting(countKey, String(count + 1));
    if (lead.id) await logChat(lead, uid, `WhatsApp AI: ${out}`);
    await recordRecentAiChat({ uid, phone, name: lead.name, leadId: lead.id || '', lastMsg: out, userMsg: body });
  }
  if (action === 'OPT_OUT') await optOut();
  const wantsCallback = action === 'WANTS_SALES' || /\b(kab|kb|when).{0,24}(call|baat|contact)|(call|baat)\s*(kar|kr|kare|karenge|karoge|krnege|kro|karo|schedule|fix)|call\s*me\b/i.test(body);
  if (wantsCallback) {
    const istHr = new Date(Date.now() + 19800000).getUTCHours();
    const followDate = istHr < 18 ? istDay() : istDay(1);
    if (!lead.id) {
      try {
        lead = await db.lead.create({
          data: { id: clientId('', 'l'), name: senderName, phone, ownerId: uid, stage: 'New', value: 0, follow: followDate, source: 'WhatsApp', u: BigInt(now()) },
        });
      } catch (e) {
        if (e?.code === 'P2002') lead = await db.lead.findUnique({ where: { phone } }) || lead;
      }
    }
    if (lead.id) {
      await claim(pauseKey(uid, lead.id));
      const updLead = await db.lead.update({
        where: { id: lead.id },
        data: { follow: followDate, u: BigInt(now()) },
      }).catch(() => lead);
      const userTopics = recent20.filter(x => !x.out && x.body).slice(-2).map(x => x.body.trim().slice(0, 60)).join(' / ') || body.slice(0, 60);
      const calNote = `AI ne baat ki thi ${lead.name} (${lead.phone}) se aur unhe call karna hai "${userTopics}" ke regarding.`;
      await db.activity.create({
        data: {
          id: clientId('', 'a'),
          leadId: lead.id,
          type: 'call',
          text: `Callback requested via WhatsApp (${userTopics}) · Follow-up: ${followDate}`,
          source: 'wa_ai_callback',
          byId: uid,
          byName: 'WhatsApp AI',
          u: BigInt(now()),
        },
      }).catch(() => {});
      import('./gmail').then(gm => gm.syncFollowupCalendar(uid, { ...updLead, follow: followDate }, calNote).catch(() => {})).catch(() => {});
      await db.notification.create({
        data: { key: `waweb:${uid}:${lead.id}:${now()}`, userId: uid, kind: 'wa_sales', leadId: lead.id, text: `Callback: ${lead.name} (${lead.phone}) — "${userTopics}" · Follow-up ${followDate}` },
      }).catch(() => {});
    }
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

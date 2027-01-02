import crypto from 'crypto';
import { db } from './db';
import { getSetting, setSetting } from './services';
import { createGoogleMeetEvent, syncFollowupCalendar, sendMail } from './gmail';
import { clientId, last10, now } from './util';
import * as waha from './waha';

const BOOKING_PREFIX = 'booking:';
const SCHED_PREFIX = 'waweb:sched:';

const isLocalUrl = u => /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?(\/|$)/i.test(String(u || '').trim());

export function getPublicBaseUrl() {
  const candidates = [
    process.env.PUBLIC_BASE_URL,
    process.env.APP_URL,
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.NEXTAUTH_URL,
    process.env.SITE_URL,
    ...(String(process.env.ALLOWED_ORIGINS || '').split(',')),
    globalThis.__scl_public_origin,
  ].map(v => String(v || '').trim().replace(/\/+$/, '')).filter(v => /^https?:\/\//i.test(v));

  const live = candidates.find(v => !isLocalUrl(v));
  if (live) return live;
  return candidates[0] || 'http://localhost:3000';
}

function istNowDate() {
  return new Date(Date.now() + 19800000);
}

function skipSundayForward(d) {
  if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}

export function extractMeetingDateTime(txt = '') {
  const s = String(txt || '').trim();
  if (!s) return { date: '', time: '' };
  const lower = s.toLowerCase();
  const ist = istNowDate();
  const todayStr = ist.toISOString().slice(0, 10);

  let date = '';
  const isoMatch = s.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  const dmyMatch = s.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](20\d{2}|\d{2}))?\b/);

  if (isoMatch) {
    date = isoMatch[1];
  } else if (dmyMatch) {
    const dd = String(dmyMatch[1]).padStart(2, '0');
    const mm = String(dmyMatch[2]).padStart(2, '0');
    const yrRaw = dmyMatch[3] || String(ist.getUTCFullYear());
    const yyyy = yrRaw.length === 2 ? `20${yrRaw}` : yrRaw;
    date = `${yyyy}-${mm}-${dd}`;
  } else if (/\b(aaj|today)\b/i.test(lower)) {
    date = todayStr;
  } else if (/\b(kal|tomorrow)\b/i.test(lower)) {
    const d = skipSundayForward(new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + 1)));
    date = d.toISOString().slice(0, 10);
  } else if (/\b(parso|day\s+after\s+tomorrow)\b/i.test(lower)) {
    const d = skipSundayForward(new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + 2)));
    date = d.toISOString().slice(0, 10);
  } else {
    const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    for (let i = 0; i < days.length; i++) {
      if (new RegExp(`\\b${days[i]}\\b`, 'i').test(lower)) {
        const diff = (i - ist.getUTCDay() + 7) % 7 || 7;
        const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + diff));
        date = d.toISOString().slice(0, 10);
        break;
      }
    }
  }

  let time = '';
  const t12 = lower.match(/\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)\b/);
  const tBaje = lower.match(/\b(?:(subah|morning|dopahar|afternoon|sham|shaam|evening)\s*)?(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(?:baje|bj|o'clock)\b/);
  const t24 = lower.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);

  if (t12) {
    let h = Number(t12[1]);
    const m = t12[2] ? Number(t12[2]) : 0;
    if (t12[3] === 'pm' && h < 12) h += 12;
    if (t12[3] === 'am' && h === 12) h = 0;
    time = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  } else if (tBaje) {
    const period = tBaje[1] || '';
    let h = Number(tBaje[2]);
    const m = tBaje[3] ? Number(tBaje[3]) : 0;
    if (/sham|shaam|evening|dopahar|afternoon/.test(period) && h < 12) h += 12;
    else if (!period && h >= 1 && h <= 8) h += 12; // 1-8 baje defaults to afternoon/evening business hours
    time = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  } else if (t24) {
    time = `${String(Number(t24[1])).padStart(2, '0')}:${t24[2]}`;
  }

  return { date, time };
}

export async function createBookingLink({ leadId = '', ownerId = '', name = '', phone = '', email = '', topic = 'Project Demo & Discussion' } = {}) {
  const token = `bk_${crypto.randomBytes(12).toString('hex')}`;
  const rec = {
    token,
    leadId: String(leadId || ''),
    ownerId: String(ownerId || ''),
    name: String(name || '').trim().slice(0, 100),
    phone: last10(phone || ''),
    email: String(email || '').trim().toLowerCase().slice(0, 140),
    topic: String(topic || 'Project Demo & Discussion').trim().slice(0, 140),
    status: 'pending',
    bookedDate: '',
    bookedTime: '',
    meetLink: '',
    eventId: '',
    createdAt: now(),
  };
  await setSetting(`${BOOKING_PREFIX}${token}`, JSON.stringify(rec));
  return { ...rec, url: `${getPublicBaseUrl()}/book/${token}` };
}

export async function getBookingByToken(token) {
  const clean = String(token || '').trim();
  if (!/^bk_[a-f0-9]{16,32}$/i.test(clean)) return null;
  const raw = await getSetting(`${BOOKING_PREFIX}${clean}`, '');
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function getAvailableSlots(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) return [];
  const dtCheck = new Date(`${dateStr}T00:00:00+05:30`);
  if (Number.isNaN(dtCheck.getTime())) return [];
  // Skip Sundays (0)
  const istDayOfWeek = new Date(dtCheck.getTime() + 19800000).getUTCDay();
  if (istDayOfWeek === 0) return [];

  const allSlots = [];
  for (let h = 10; h <= 18; h++) {
    allSlots.push(`${String(h).padStart(2, '0')}:00`);
    if (h < 18) allSlots.push(`${String(h).padStart(2, '0')}:30`);
  }

  const bookedRows = await db.setting.findMany({ where: { key: { startsWith: BOOKING_PREFIX } } });
  const taken = new Set();
  for (const r of bookedRows) {
    try {
      const b = JSON.parse(r.value);
      if (b?.status === 'booked' && b.bookedDate === dateStr && b.bookedTime) {
        taken.add(b.bookedTime);
      }
    } catch {}
  }

  const tNow = Date.now() + 15 * 60000;
  return allSlots.map((slot) => {
    const slotMs = new Date(`${dateStr}T${slot}:00+05:30`).getTime();
    const available = slotMs > tNow && !taken.has(slot);
    return {
      time: slot,
      label: new Date(slotMs).toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }),
      available,
    };
  });
}

export async function scheduleMeetingReminders({ uid, phone, chatId, name, topic, date, time, meetLink }) {
  const startMs = new Date(`${date}T${time || '11:00'}:00+05:30`).getTime();
  if (Number.isNaN(startMs)) return 0;
  const p = last10(phone || '');
  const targetChat = chatId || (p.length === 10 ? `91${p}@c.us` : '');
  if (!uid || !targetChat) return 0;

  let count = 0;
  const reminders = [
    { offsetMs: 30 * 60000, tag: '30m', text: `Reminder: Namaste ${name || 'ji'}, aapki StarChain Labs ke saath meeting (${topic}) 30 minute me (${time} IST) start hogi.\nJoin Link: ${meetLink}` },
    { offsetMs: 24 * 3600000, tag: '24h', text: `Reminder: Namaste ${name || 'ji'}, kal ${time} IST par aapki StarChain Labs ke saath meeting (${topic}) scheduled hai.\nJoin Link: ${meetLink}` },
  ];
  const tNow = now();
  for (const rem of reminders) {
    const sendAt = startMs - rem.offsetMs;
    if (sendAt <= tNow + 60000) continue;
    const key = `${SCHED_PREFIX}meet_${rem.tag}_${p || 'c'}_${startMs}`;
    await setSetting(key, JSON.stringify({
      uid,
      chatId: targetChat,
      text: rem.text,
      sendAt,
    })).catch(() => {});
    count++;
  }
  return count;
}

export async function finalizeMeetingSchedule({
  uid,
  lead,
  name,
  phone,
  email = '',
  date,
  time = '11:00',
  durationMin = 30,
  title = '',
  note = '',
  chatId = '',
  sendNotifications = true,
}) {
  const cleanPhone = last10(phone || lead?.phone || '');
  const cleanName = String(name || lead?.name || cleanPhone || 'Client').trim();
  const cleanEmail = String(email || lead?.email || '').trim().toLowerCase();
  const topic = String(title || `Demo & Discussion — ${cleanName}`).trim();

  let meet = null;
  let meetError = '';
  try {
    meet = await createGoogleMeetEvent(uid, {
      title: topic,
      date,
      time,
      durationMin,
      email: cleanEmail,
      phone: cleanPhone,
      name: cleanName,
      note,
    });
  } catch (e) {
    meetError = e?.message || 'Google Calendar not connected';
  }

  let savedLead = lead;
  if (!savedLead?.id && cleanPhone.length === 10) {
    savedLead = await db.lead.findUnique({ where: { phone: cleanPhone } }).catch(() => null);
    if (!savedLead) {
      savedLead = await db.lead.create({
        data: {
          id: clientId('', 'l'),
          name: cleanName,
          phone: cleanPhone,
          email: cleanEmail,
          ownerId: uid,
          stage: 'Interested',
          value: 0,
          follow: date,
          source: 'WhatsApp',
          u: BigInt(now()),
        },
      }).catch(() => null);
    }
  }

  if (savedLead?.id) {
    savedLead = await db.lead.update({
      where: { id: savedLead.id },
      data: {
        follow: date,
        ...(cleanEmail && !savedLead.email ? { email: cleanEmail } : {}),
        u: BigInt(now()),
      },
    }).catch(() => savedLead);

    await db.activity.create({
      data: {
        id: clientId('', 'a'),
        leadId: savedLead.id,
        type: 'call',
        text: `Meeting Scheduled (${date} ${time} IST)${meet?.meetLink ? ` · Meet: ${meet.meetLink}` : ''}`,
        source: 'meeting_scheduler',
        byId: uid,
        byName: 'Meeting Scheduler',
        u: BigInt(now()),
      },
    }).catch(() => {});

    const calNote = `Google Meet Scheduled: ${topic} at ${time} IST${meet?.meetLink ? ` — ${meet.meetLink}` : ''}`;
    await syncFollowupCalendar(uid, { ...savedLead, follow: date }, calNote).catch(() => {});

    await db.notification.create({
      data: {
        key: `meet_sched:${savedLead.id}:${date}:${time}`,
        userId: uid,
        kind: 'meeting',
        leadId: savedLead.id,
        text: `Meeting scheduled with ${cleanName} on ${date} at ${time} IST`,
      },
    }).catch(() => {});
  }

  let remindersScheduled = 0;
  if (meet?.meetLink) {
    remindersScheduled = await scheduleMeetingReminders({
      uid,
      phone: cleanPhone,
      chatId,
      name: cleanName,
      topic,
      date,
      time,
      meetLink: meet.meetLink,
    });
  }

  if (sendNotifications && cleanPhone.length === 10 && meet?.meetLink) {
    const waText = [
      `Hello ${cleanName},`,
      '',
      `Aapki StarChain Labs ke saath Google Meet schedule ho gayi hai:`,
      `🗓️ Date & Time: ${date} at ${time} IST (${durationMin} min)`,
      `🔗 Meet Link: ${meet.meetLink}`,
      '',
      `Meeting se 30 minute pehle aapko reminder mil jaayega.`,
    ].join('\n');
    try {
      const S = waha.sessionOf(uid);
      const target = chatId || (await waha.findChat(S, `91${cleanPhone}`).catch(() => '')) || `91${cleanPhone}@c.us`;
      await waha.sendText(S, target, waText);
    } catch {}
  }

  if (sendNotifications && cleanEmail && meet?.meetLink) {
    await sendMail(uid, {
      to: cleanEmail,
      subject: `Meeting Confirmed: ${topic} (${date} ${time} IST)`,
      html: `<p>Hello ${cleanName},</p><p>Your Google Meet with StarChain Labs is confirmed for <b>${date} at ${time} IST</b>.</p><p><a href="${meet.meetLink}">Join Google Meet</a></p>`,
    }).catch(() => {});
  }

  return {
    ok: true,
    lead: savedLead,
    meetLink: meet?.meetLink || '',
    eventId: meet?.eventId || '',
    meetError,
    remindersScheduled,
  };
}

export async function bookSlotByToken(token, { date, time, name, email = '', note = '' } = {}) {
  const rec = await getBookingByToken(token);
  if (!rec) throw new Error('Booking link not found or expired');
  if (rec.status === 'booked') throw new Error('This booking link has already been used');

  const slots = await getAvailableSlots(date);
  const chosen = slots.find(s => s.time === time && s.available);
  if (!chosen) throw new Error('Selected slot is no longer available');

  const lead = rec.leadId ? await db.lead.findUnique({ where: { id: rec.leadId } }).catch(() => null) : null;
  const ownerId = rec.ownerId || lead?.ownerId || '';
  const res = await finalizeMeetingSchedule({
    uid: ownerId,
    lead,
    name: name || rec.name,
    phone: rec.phone,
    email: email || rec.email,
    date,
    time,
    title: rec.topic,
    note,
    sendNotifications: true,
  });

  const updated = {
    ...rec,
    name: String(name || rec.name || '').trim() || rec.name,
    email: String(email || rec.email || '').trim().toLowerCase() || rec.email,
    status: 'booked',
    bookedDate: date,
    bookedTime: time,
    meetLink: res.meetLink,
    eventId: res.eventId,
    bookedAt: now(),
  };
  await setSetting(`${BOOKING_PREFIX}${token}`, JSON.stringify(updated));
  return updated;
}

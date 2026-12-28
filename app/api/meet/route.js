import { route } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { scope, getSetting, setSetting } from '@/lib/server/services';
import { createGoogleMeetEvent, sendMail, syncFollowupCalendar } from '@/lib/server/gmail';
import { scheduleMeetingReminders } from '@/lib/server/meeting-scheduler';
import { ApiError, last10, now, uid, isOpenStage } from '@/lib/server/util';
import * as waha from '@/lib/server/waha';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function fmtMeetDateTime(dateStr, timeStr) {
  try {
    const dt = new Date(`${dateStr}T${timeStr || '11:00'}:00+05:30`);
    return dt.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return `${dateStr} ${timeStr || ''}`.trim();
  }
}

export const POST = route(async ({ user, body }) => {
  const leadId = String(body?.leadId || '').trim();
  let phone = last10(body?.phone || '');
  let name = String(body?.name || '').trim();
  let email = String(body?.email || '').trim().toLowerCase();
  const date = String(body?.date || '').trim();
  const time = String(body?.time || '11:00').trim();
  const durationMin = Number(body?.durationMin || 30) || 30;
  const note = String(body?.note || '').trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ApiError(400, 'Valid meeting date (YYYY-MM-DD) is required');
  if (!/^\d{2}:\d{2}$/.test(time)) throw new ApiError(400, 'Valid meeting time (HH:MM) is required');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(400, 'Enter a valid email address or leave email blank');

  let lead = null;
  if (leadId) {
    lead = await db.lead.findFirst({ where: { id: leadId, ...scope(user) }, select: { id: true, name: true, phone: true, email: true, stage: true } });
    if (!lead) throw new ApiError(404, 'Lead not found');
  } else if (phone.length === 10) {
    lead = await db.lead.findFirst({ where: { phone, ...scope(user) }, select: { id: true, name: true, phone: true, email: true, stage: true } });
  }

  if (lead) {
    if (!phone) phone = last10(lead.phone);
    if (!name) name = lead.name;
    if (!email && lead.email) email = lead.email;
  }

  const title = String(body?.title || '').trim() || `Project Discussion — ${name || phone || 'Client'}`;
  const meet = await createGoogleMeetEvent(user.id, {
    title,
    date,
    time,
    durationMin,
    email,
    phone,
    name: name || phone || 'Client',
    note,
  });

  const whenLabel = fmtMeetDateTime(date, time);
  const clientName = name || 'Sir/Ma\'am';
  const waText = [
    `Hello ${clientName},`,
    '',
    `Your Google Meet with *StarChain Labs* has been scheduled. Please find the details below:`,
    '',
    `📌 *Topic:* ${title}`,
    `🗓️ *Date & Time:* ${whenLabel} IST (${durationMin} min)`,
    `🔗 *Join Link:* ${meet.meetLink}`,
    ...(note ? [`📝 *Agenda:* ${note}`] : []),
    '',
    `Please click the link above at the scheduled time to join. We look forward to speaking with you.`,
    '',
    `Best regards,`,
    `*StarChain Labs*`,
  ].join('\n');

  let waSent = false;
  let waError = '';
  if (phone.length === 10) {
    try {
      const S = waha.sessionOf(user.id);
      const chatId = (await waha.findChat(S, `91${phone}`).catch(() => '')) || `91${phone}@c.us`;
      await waha.sendText(S, chatId, waText);
      waSent = true;
    } catch (e) {
      waError = e?.message || 'WhatsApp Web not connected';
    }
  } else {
    waError = 'No 10-digit WhatsApp number';
  }

  let emailed = false;
  let emailError = '';
  if (email) {
    try {
      const html = `
        <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
          <h2 style="margin:0 0 8px;color:#0f172a;">Google Meet Invitation</h2>
          <p style="color:#475569;margin:0 0 16px;">Hello ${clientName}, your Google Meet with StarChain Labs has been scheduled. Please find the meeting details below:</p>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px;margin-bottom:16px;">
            <div><strong>Topic:</strong> ${title}</div>
            <div style="margin-top:6px;"><strong>Date &amp; Time:</strong> ${whenLabel} IST (${durationMin} min)</div>
            ${note ? `<div style="margin-top:6px;"><strong>Agenda:</strong> ${note}</div>` : ''}
          </div>
          <a href="${meet.meetLink}" style="display:inline-block;background:#1a73e8;color:#ffffff;text-decoration:none;padding:11px 20px;border-radius:8px;font-weight:600;">Join Google Meet</a>
          <p style="color:#64748b;font-size:12px;margin-top:16px;">Link: <a href="${meet.meetLink}">${meet.meetLink}</a></p>
        </div>
      `;
      await sendMail(user.id, {
        to: email,
        subject: `Google Meet Invitation: ${title} (${whenLabel} IST)`,
        body: `Hello ${clientName},\n\nYour Google Meet with StarChain Labs has been scheduled.\n\nTopic: ${title}\nDate & Time: ${whenLabel} IST (${durationMin} min)\nJoin Link: ${meet.meetLink}${note ? `\nAgenda: ${note}` : ''}\n\nPlease click the link above at the scheduled time to join.\n\nBest regards,\nStarChain Labs`,
        html,
      });
      emailed = true;
    } catch (e) {
      emailError = e?.message || 'Email failed';
    }
  }

  if (lead?.id) {
    const t = BigInt(now());
    const patch = { u: t };
    if (isOpenStage(lead.stage)) {
      patch.follow = date;
      syncFollowupCalendar(user.id, { ...lead, follow: date }, `Google Meet: ${title} at ${time} IST`).catch(() => {});
    }
    if (email && !lead.email) patch.email = email;
    await db.lead.update({ where: { id: lead.id }, data: patch }).catch(() => {});
    await setSetting(`cal:lead:${lead.id}`, JSON.stringify({
      eventId: meet.eventId,
      htmlLink: meet.htmlLink,
      meetLink: meet.meetLink,
      follow: date,
      email: meet.senderEmail,
      at: Date.now(),
    })).catch(() => {});
    await db.activity.create({
      data: {
        id: uid('a'),
        leadId: lead.id,
        type: 'note',
        text: `Google Meet scheduled: ${title} on ${whenLabel} (${meet.meetLink})${waSent ? ' · Sent on WhatsApp' : ''}${emailed ? ` · Sent on Email (${email})` : ''}`,
        source: 'google_meet',
        byId: user.id,
        byName: user.name || user.email,
        at: new Date(),
        u: t,
      },
    }).catch(() => {});
  }

  let remindersScheduled = 0;
  if (phone.length === 10 && meet.meetLink) {
    remindersScheduled = await scheduleMeetingReminders({
      uid: user.id,
      phone,
      name: clientName,
      topic: title,
      date,
      time,
      meetLink: meet.meetLink,
    }).catch(() => 0);
  }

  return {
    ok: true,
    meetLink: meet.meetLink,
    htmlLink: meet.htmlLink,
    eventId: meet.eventId,
    remindersScheduled,
    waSent,
    waError,
    emailed,
    emailError,
  };
});

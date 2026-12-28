import { NextResponse } from 'next/server';
import { createHmac } from 'node:crypto';
import { db as prisma } from '@/lib/server/db';
import { currentUser } from '@/lib/server/auth';
import { last10, now } from '@/lib/server/util';
import { extractMeetingDateTime, finalizeMeetingSchedule } from '@/lib/server/meeting-scheduler';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function internalSecret() {
  return process.env.CALLING_SERVICE_SECRET || createHmac('sha256', process.env.AUTH_SECRET || 'dev-calling-secret').update('calling').digest('hex');
}

function parseRelativeCallbackIst(rawText) {
  const low = String(rawText || '').toLowerCase();
  const istNow = new Date(Date.now() + 19800000);
  const addMins = (mins) => {
    const d = new Date(istNow.getTime() + mins * 60000);
    return {
      date: d.toISOString().slice(0, 10),
      time: `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`,
    };
  };
  if (/aadhe?\s*ghant|half\s*hour|30\s*min|आधे\s*घंटे|30\s*मिनट/i.test(low)) return addMins(30);
  if (/1\s*ghant|ek\s*ghant|1\s*hour|एक\s*घंटे/i.test(low)) return addMins(60);
  if (/15\s*min|15\s*मिनट/i.test(low)) return addMins(15);
  const parsed = extractMeetingDateTime(rawText || '');
  if (parsed?.date && parsed?.time) return { date: parsed.date, time: parsed.time };
  if (parsed?.date) return { date: parsed.date, time: '11:00' };
  if (parsed?.time) return { date: istNow.toISOString().slice(0, 10), time: parsed.time };
  return addMins(30);
}

export async function POST(req) {
  try {
    const body = await req.json().catch(() => ({}));
    const hdrSecret = req.headers.get('x-internal-secret') || '';
    const isInternal = hdrSecret && hdrSecret === internalSecret();
    const session = isInternal ? null : await currentUser(req);
    if (!isInternal && !session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const p10 = last10(body.phone);
    if (p10.length !== 10) return NextResponse.json({ error: 'Valid phone required' }, { status: 400 });

    const lead = body.leadId
      ? await prisma.lead.findUnique({ where: { id: String(body.leadId) } }).catch(() => null)
      : await prisma.lead.findUnique({ where: { phone: p10 } }).catch(() => null);

    const slot = parseRelativeCallbackIst(body.callbackTimeText || '');
    const uid = String(body.userId || lead?.ownerId || session?.id || 'admin');
    const reqText = String(body.requirement || 'Software / Project discussion').slice(0, 200);
    const note = `AI Call Callback (${slot.date} ${slot.time} IST): ${reqText}`;

    const sched = await finalizeMeetingSchedule({
      uid,
      lead,
      name: body.clientName || lead?.name || p10,
      phone: p10,
      date: slot.date,
      time: slot.time,
      note,
      sendNotifications: false,
    }).catch((e) => ({ ok: false, error: e.message }));

    await prisma.$runCommandRaw({
      insert: 'commitments',
      documents: [{
        call_id: String(body.callId || ''),
        lead_id: lead?.id || sched?.lead?.id || null,
        promised: `Senior callback scheduled for ${slot.date} ${slot.time} IST (${reqText})`,
        tool_name: 'schedule_callback',
        tool_result: sched?.ok ? 'calendar_followup_created' : (sched?.error || 'failed'),
        status: sched?.ok ? 'fulfilled' : 'pending',
        owner: 'senior',
        created_at: new Date(),
        updated_at: new Date(),
      }],
    }).catch(() => {});

    return NextResponse.json({
      ok: true,
      date: slot.date,
      time: slot.time,
      calendarSaved: Boolean(sched?.ok),
      meetLink: sched?.meetLink || '',
    });
  } catch (e) {
    return NextResponse.json({ error: e.message || 'Internal error' }, { status: 500 });
  }
}

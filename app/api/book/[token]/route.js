import { route } from '@/lib/server/auth';
import { ApiError } from '@/lib/server/util';
import { getBookingByToken, getAvailableSlots, bookSlotByToken } from '@/lib/server/meeting-scheduler';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function defaultDateIst() {
  const ist = new Date(Date.now() + 19800000);
  if (ist.getUTCHours() >= 18) ist.setUTCDate(ist.getUTCDate() + 1);
  if (ist.getUTCDay() === 0) ist.setUTCDate(ist.getUTCDate() + 1);
  return ist.toISOString().slice(0, 10);
}

export const GET = route(
  async ({ url, params }) => {
    const token = params?.token;
    const rec = await getBookingByToken(token);
    if (!rec) throw new ApiError(404, 'Booking link not found');
    const date = url.searchParams.get('date') || rec.bookedDate || defaultDateIst();
    const slots = rec.status === 'booked' ? [] : await getAvailableSlots(date);
    return {
      booking: {
        token: rec.token,
        topic: rec.topic,
        name: rec.name,
        status: rec.status,
        bookedDate: rec.bookedDate,
        bookedTime: rec.bookedTime,
        meetLink: rec.meetLink,
      },
      date,
      slots,
    };
  },
  { public: true },
);

export const POST = route(
  async ({ body, params }) => {
    const token = params?.token;
    const date = String(body?.date || '').trim();
    const time = String(body?.time || '').trim();
    const name = String(body?.name || '').trim();
    const email = String(body?.email || '').trim();
    const note = String(body?.note || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ApiError(400, 'Select a valid date');
    if (!/^\d{2}:\d{2}$/.test(time)) throw new ApiError(400, 'Select a valid time slot');
    if (!name) throw new ApiError(400, 'Please enter your name');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(400, 'Enter a valid email address');
    try {
      const booked = await bookSlotByToken(token, { date, time, name, email, note });
      return {
        ok: true,
        booking: {
          token: booked.token,
          topic: booked.topic,
          name: booked.name,
          status: booked.status,
          bookedDate: booked.bookedDate,
          bookedTime: booked.bookedTime,
          meetLink: booked.meetLink,
        },
      };
    } catch (e) {
      throw new ApiError(400, e?.message || 'Booking failed');
    }
  },
  { public: true },
);

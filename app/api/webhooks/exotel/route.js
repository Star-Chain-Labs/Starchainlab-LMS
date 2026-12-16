import { NextResponse } from 'next/server';
import { processExotelWebhook } from '@/lib/server/exotel';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req) {
  try {
    const ct = req.headers.get('content-type') || '';
    let params = {};
    if (ct.includes('application/x-www-form-urlencoded') || ct.includes('multipart/form-data')) {
      const fd = await req.formData().catch(() => null);
      if (fd) params = Object.fromEntries(fd.entries());
    } else if (ct.includes('application/json')) {
      params = (await req.json().catch(() => ({}))) || {};
    } else {
      const txt = await req.text().catch(() => '');
      params = Object.fromEntries(new URLSearchParams(txt).entries());
    }
    const out = await processExotelWebhook(params);
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json({ ok: false, error: e?.message || 'Exotel webhook error' }, { status: 500 });
  }
}

import { NextResponse } from 'next/server';
import { getConnectSalesDestinations } from '@/lib/server/exotel';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Exotel Dynamic Connect Applet calls this with GET (?CallSid=...&CustomField=...)
export async function GET(req) {
  try {
    const u = new URL(req.url);
    const out = await getConnectSalesDestinations({
      callSid: u.searchParams.get('CallSid') || '',
      customField: u.searchParams.get('CustomField') || '',
    });
    return NextResponse.json(out);
  } catch {
    return NextResponse.json({ fetch_after_attempt: false, destination: { numbers: [] } });
  }
}

export async function POST(req) {
  return GET(req);
}

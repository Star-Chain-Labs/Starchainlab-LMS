import { NextResponse } from 'next/server';
import { checkRateLimit, clientIp } from '@/lib/server/rate-limit';
import { getPhonePeConfig, getUpipayClient, verifyAndFinalizeAttempt } from '@/lib/server/upipay';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req) {
  try {
    const rl = checkRateLimit(`upi_webhook:${clientIp(req)}`, { limit: 120, windowMs: 60_000 });
    if (!rl.allowed) {
      return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
    }

    const rawBody = await req.text();
    const authHeader = req.headers.get('authorization') || '';
    const cfg = getPhonePeConfig();
    if (!cfg.webhookUsername || !cfg.webhookPassword) {
      return NextResponse.json({ error: 'Webhook credentials are not configured' }, { status: 500 });
    }
    if (!authHeader) {
      return NextResponse.json({ error: 'Missing Authorization header' }, { status: 401 });
    }

    const client = getUpipayClient();
    let event;
    try {
      event = client.verifyWebhook(rawBody, authHeader);
    } catch {
      return NextResponse.json({ error: 'Invalid webhook Authorization' }, { status: 401 });
    }
    if (!event?.verified) {
      return NextResponse.json({ error: 'Webhook signature verification failed' }, { status: 401 });
    }

    // Never trust webhook body amounts or statuses — only use orderId as a lookup hint
    // and confirm via checkStatus(orderId, { expectedAmount }).
    const orderId = String(event.orderId || '').trim();
    if (!orderId) {
      return NextResponse.json({ error: 'Missing orderId in webhook' }, { status: 400 });
    }

    const res = await verifyAndFinalizeAttempt(orderId);
    return NextResponse.json({ ok: true, ...res });
  } catch (e) {
    console.error('PhonePe V2 webhook error:', e);
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
  }
}

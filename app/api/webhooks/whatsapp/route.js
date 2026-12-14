import { NextResponse } from 'next/server';
import { verifySig } from '@/lib/server/wa-parse';
import { processWebhook } from '@/lib/server/whatsapp';
export const dynamic = 'force-dynamic'; export const runtime = 'nodejs';
// Meta webhook verify (GET)
export async function GET(req) {
  const t = (process.env.META_VERIFY_TOKEN || '').trim();
  if (!t) return NextResponse.json({ error: 'Not connected: META_VERIFY_TOKEN is not set' }, { status: 503 });
  const q = new URL(req.url).searchParams;
  if (q.get('hub.mode') === 'subscribe' && q.get('hub.verify_token') === t) return new Response(q.get('hub.challenge') || '', { status: 200 });
  return NextResponse.json({ error: 'Invalid verify token' }, { status: 403 });
}
// Messages (POST): pehle X-Hub-Signature-256, phir process. Raw body chahiye isliye route() wrapper nahi.
export async function POST(req) {
  const secret = (process.env.META_APP_SECRET || '').trim();
  if (!secret) return NextResponse.json({ error: 'Not connected: META_APP_SECRET is not set' }, { status: 503 });
  const raw = await req.text();
  if (!verifySig(raw, req.headers.get('x-hub-signature-256'), secret)) return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  let body; try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }); }
  try { return NextResponse.json({ ok: true, ...(await processWebhook(body)) }); }
  catch (e) { console.error('WA webhook error:', e); return NextResponse.json({ error: 'Failed to process webhook' }, { status: 500 }); } // 500 => Meta will retry; duplicates are ignored
}

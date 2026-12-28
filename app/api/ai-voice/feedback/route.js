import { NextResponse } from 'next/server';
import { db as prisma } from '@/lib/server/db';
import { currentUser } from '@/lib/server/auth';
import { vectorUpsertData } from '@/lib/server/upstash';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FEEDBACK_KEY = 'ai_voice_feedback';
const UNANSWERED_KEY = 'ai_voice_unanswered_q';

function parseList(raw) {
  if (Array.isArray(raw)) return raw;
  if (!raw) return [];
  try { const p = JSON.parse(raw); return Array.isArray(p) ? p : []; } catch { return []; }
}

export async function GET(req) {
  const session = await currentUser(req);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const [fb, uq] = await Promise.all([
    prisma.setting.findUnique({ where: { key: FEEDBACK_KEY } }).catch(() => null),
    prisma.setting.findUnique({ where: { key: UNANSWERED_KEY } }).catch(() => null),
  ]);
  return NextResponse.json({
    ok: true,
    feedback: parseList(fb?.value).slice(0, 50),
    unanswered: parseList(uq?.value).slice(0, 50),
  });
}

export async function POST(req) {
  const session = await currentUser(req);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => ({}));

  const entry = {
    id: `fb_${Date.now()}`,
    callId: String(body.callId || ''),
    rating: Number(body.rating || 0), // 1-5 or good/bad
    goodExample: Boolean(body.goodExample),
    question: String(body.question || '').trim(),
    aiReply: String(body.aiReply || '').trim(),
    correction: String(body.correction || '').trim(),
    by: session.name || session.id,
    at: new Date().toISOString(),
  };

  const row = await prisma.setting.findUnique({ where: { key: FEEDBACK_KEY } }).catch(() => null);
  const list = [entry, ...parseList(row?.value)].slice(0, 200);
  const encoded = JSON.stringify(list);
  await prisma.setting.upsert({
    where: { key: FEEDBACK_KEY },
    create: { key: FEEDBACK_KEY, value: encoded },
    update: { value: encoded },
  });

  // Corrections take effect immediately as admin-approved knowledge
  if (entry.correction) {
    await vectorUpsertData({
      id: `know_${Date.now()}`,
      data: `Q: ${entry.question}\nApproved Answer: ${entry.correction}`.trim(),
      metadata: { client_id: 'global_knowledge', source: 'admin_correction', approved_by: entry.by },
    });
  }

  return NextResponse.json({ ok: true, entry });
}

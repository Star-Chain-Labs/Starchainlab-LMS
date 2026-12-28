import { NextResponse } from 'next/server';
import { db as prisma } from '@/lib/server/db';
import { currentUser } from '@/lib/server/auth';
import { redisDel, vectorDeleteByPrefix, vectorQueryData, vectorUpsertData } from '@/lib/server/upstash';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req) {
  const session = await currentUser(req);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const clientId = String(searchParams.get('clientId') || '').trim();
  const q = String(searchParams.get('q') || '').trim();
  if (!clientId || !q) return NextResponse.json({ error: 'clientId and q required' }, { status: 400 });

  const t0 = performance.now();
  // Strict DB/Vector filter by client_id — never in prompt!
  const matches = await vectorQueryData({
    data: q,
    filter: `client_id = '${clientId.replace(/'/g, '')}'`,
    topK: 5,
  });
  return NextResponse.json({
    ok: true,
    latencyMs: Number((performance.now() - t0).toFixed(1)),
    matches,
  });
}

export async function POST(req) {
  const session = await currentUser(req);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const clientId = String(body.clientId || '').trim();
  const fact = String(body.fact || '').trim();
  const speakerType = String(body.speakerType || 'client'); // client | ai | human
  const source = String(body.source || 'chat');
  const confidence = Number(body.confidence ?? (speakerType === 'human' ? 0.95 : 0.75));
  if (!clientId || !fact) return NextResponse.json({ error: 'clientId and fact required' }, { status: 400 });

  const id = `mem_${clientId}_${Date.now()}`;
  await vectorUpsertData({
    id,
    data: fact,
    metadata: {
      client_id: clientId,
      speaker_type: speakerType,
      source,
      confidence,
      valid_from: new Date().toISOString(),
      superseded_by: '',
    },
  });

  await prisma.activity.create({
    data: {
      leadId: clientId,
      type: 'ai_memory',
      text: `[${speakerType}/${source}] ${fact}`,
      u: BigInt(Date.now()),
    },
  }).catch(() => {});

  return NextResponse.json({ ok: true, id });
}

export async function DELETE(req) {
  const session = await currentUser(req);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const clientId = String(searchParams.get('clientId') || '').trim();
  if (!clientId) return NextResponse.json({ error: 'clientId required' }, { status: 400 });

  await Promise.all([
    vectorDeleteByPrefix(`mem_${clientId}_`),
    vectorDeleteByPrefix(`ep_${clientId}_`),
    prisma.lead.update({ where: { id: clientId }, data: { optedOut: true, u: BigInt(Date.now()) } }).catch(() => {}),
    prisma.activity.deleteMany({ where: { leadId: clientId, type: 'ai_memory' } }).catch(() => {}),
    redisDel(`ai_call:ctx_id:${clientId}`),
  ]);

  return NextResponse.json({ ok: true, deletedFor: clientId });
}

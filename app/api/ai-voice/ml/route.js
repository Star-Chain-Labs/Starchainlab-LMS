import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/server/auth';
import { getMlReadiness, scoreLeadForAiCall } from '@/lib/server/ai-voice-ml';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req) {
  const session = await currentUser(req);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const leadId = String(searchParams.get('leadId') || '').trim();
  if (leadId) {
    const scored = await scoreLeadForAiCall(leadId);
    if (!scored) return NextResponse.json({ error: 'Lead not found' }, { status: 404 });
    return NextResponse.json({ ok: true, ...scored });
  }
  const readiness = await getMlReadiness();
  return NextResponse.json({ ok: true, readiness });
}

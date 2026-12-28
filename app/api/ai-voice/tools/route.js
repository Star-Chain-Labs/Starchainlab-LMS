import { NextResponse } from 'next/server';
import { createHmac } from 'node:crypto';
import { currentUser } from '@/lib/server/auth';
import { executeAiVoiceTool } from '@/lib/server/ai-voice-context';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function internalSecret() {
  return process.env.CALLING_SERVICE_SECRET || createHmac('sha256', process.env.AUTH_SECRET || 'dev-calling-secret').update('calling').digest('hex');
}

export async function POST(req) {
  try {
    const hdrSecret = req.headers.get('x-internal-secret') || '';
    const isInternal = hdrSecret && hdrSecret === internalSecret();
    const session = isInternal ? null : await currentUser(req);
    if (!isInternal && !session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const body = await req.json().catch(() => ({}));
    const result = await executeAiVoiceTool(String(body.tool || ''), body.args || {});
    return NextResponse.json({ ok: true, result });
  } catch (e) {
    return NextResponse.json({ error: e.message || 'Tool execution error' }, { status: 500 });
  }
}

import { route } from '@/lib/server/auth';
import { transcribeCall } from '@/lib/server/calls';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = route(({ user, body, params }) =>
  transcribeCall(user, params.id, {
    force: !!body?.force,
    mode: String(body?.mode || 'transcribe'),
    languageCode: String(body?.languageCode || 'unknown'),
  })
);

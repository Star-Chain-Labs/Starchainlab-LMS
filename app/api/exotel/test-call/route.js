import { route } from '@/lib/server/auth';
import { startTestCall } from '@/lib/server/exotel';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = route(({ user, body }) => startTestCall(user, body?.phone));

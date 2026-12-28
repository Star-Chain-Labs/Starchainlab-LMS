import { route } from '@/lib/server/auth';
import { listCalls } from '@/lib/server/calls';
import { dispatchUnifiedCall } from '@/lib/server/call-transport';
export const dynamic = 'force-dynamic'; export const runtime = 'nodejs';
export const GET = route(({ user, url }) => listCalls(user, Object.fromEntries(url.searchParams)));
export const POST = route(({ user, body }) => dispatchUnifiedCall(user, body || {}));

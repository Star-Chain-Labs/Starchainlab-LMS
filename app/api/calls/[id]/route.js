import { route } from '@/lib/server/auth';
import { confirmSummary } from '@/lib/server/calls';
export const dynamic = 'force-dynamic'; export const runtime = 'nodejs';
// {summary?: edited text}  => final + lead history me
export const POST = route(({ user, body, params }) => confirmSummary(user, params.id, body));

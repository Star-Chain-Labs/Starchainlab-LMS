import { route } from '@/lib/server/auth';
import { snoozeDealAlert } from '@/lib/server/pipeline-queries';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = route(async ({ user, body, params }) => {
  const alert = await snoozeDealAlert(user, params?.id, {
    until: body?.until,
    reason: body?.reason,
  });
  return { ok: true, alert };
});

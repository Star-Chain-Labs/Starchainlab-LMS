import { route, currentImpersonator } from '@/lib/server/auth';
import { fullState } from '@/lib/server/services';
import { autoSyncCallyzer } from '@/lib/server/calls';
import { autoSheet } from '@/lib/server/sheet';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = route(async ({ req, user }) => {
  await Promise.all([autoSyncCallyzer(15000), autoSheet().catch(() => {})]);
  const [state, imp] = await Promise.all([fullState(user), currentImpersonator(req)]);
  return {
    ...state,
    impersonatingBy: imp && imp.id !== user.id ? { id: imp.id, name: imp.name } : null,
  };
});

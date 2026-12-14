import { route } from '@/lib/server/auth';
import { listNotifications, markRead, dismissNotifications } from '@/lib/server/calls';
import { syncBankAlertEmails } from '@/lib/server/bank-mail';
export const dynamic = 'force-dynamic'; export const runtime = 'nodejs';
export const GET = route(async ({ user }) => {
  await syncBankAlertEmails().catch(() => {});
  return listNotifications(user);
});
export const POST = route(({ user }) => markRead(user));
export const DELETE = route(({ user, url }) => dismissNotifications(user, url.searchParams.get('id') || ''));

import { route } from '@/lib/server/auth';
import { listNotifications, markRead, dismissNotifications } from '@/lib/server/calls';
import { syncBankAlertEmails } from '@/lib/server/bank-mail';
import { syncGmailNotifications } from '@/lib/server/gmail';
export const dynamic = 'force-dynamic'; export const runtime = 'nodejs';
export const GET = route(async ({ user, url }) => {
  const all = url.searchParams.get('all') === '1';
  await Promise.all([syncBankAlertEmails().catch(() => {}), syncGmailNotifications(user.id).catch(() => {})]);
  return listNotifications(user, { all });
});
export const POST = route(({ user, body }) => markRead(user, body?.id || ''));
export const DELETE = route(({ user, url }) => dismissNotifications(user, url.searchParams.get('id') || ''));

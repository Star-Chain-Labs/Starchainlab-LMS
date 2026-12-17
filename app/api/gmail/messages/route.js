import { route } from '@/lib/server/auth';
import { gmailConfigured, getGmailTokens, disconnectGmail, listMail, readMail, sendMail, modifyMail } from '@/lib/server/gmail';
import { bad } from '@/lib/server/util';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = route(async ({ user, url }) => {
  const action = url.searchParams.get('action');
  if (action === 'status') {
    const t = await getGmailTokens(user.id);
    return { configured: gmailConfigured(), connected: !!(t?.access_token || t?.refresh_token), email: t?.email || '' };
  }
  const id = url.searchParams.get('id');
  if (id) return readMail(user.id, id);
  return listMail(user.id, {
    folder: url.searchParams.get('folder') || 'INBOX',
    q: url.searchParams.get('q') || '',
    pageToken: url.searchParams.get('pageToken') || '',
  });
});

export const POST = route(async ({ user, body }) => {
  if (body.action === 'disconnect') return disconnectGmail(user.id);
  if (body.action === 'send' || body.action === 'draft') return sendMail(user.id, { ...body, draft: body.action === 'draft' });
  if (body.action === 'modify') return modifyMail(user.id, body);
  throw bad('Unknown action');
});

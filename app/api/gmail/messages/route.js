import { route } from '@/lib/server/auth';
import { gmailConfigured, getGmailTokens, saveGmailTokens, disconnectGmail, listMail, readMail, getAttachment, sendMail, modifyMail, listLabels, createLabel } from '@/lib/server/gmail';
import { getSetting } from '@/lib/server/services';
import { bad } from '@/lib/server/util';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = route(async ({ user, url }) => {
  const action = url.searchParams.get('action');
  if (action === 'status') {
    let t = await getGmailTokens(user.id);
    if (t?.access_token && !t.pic) {
      try {
        const r = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', { headers: { Authorization: `Bearer ${t.access_token}` } });
        const p = await r.json().catch(() => ({}));
        if (p?.picture || p?.name) t = await saveGmailTokens(user.id, { email: t.email, name: p.name || '', pic: p.picture || '', tokens: t });
      } catch {}
    }
    const calError = await getSetting(`cal:error:${user.id}`, '');
    const hasCalScope = t?.scope ? String(t.scope).includes('calendar') : !calError;
    return { configured: gmailConfigured(), connected: !!(t?.access_token || t?.refresh_token), email: t?.email || '', name: t?.name || '', pic: t?.pic || '', calError, hasCalScope };
  }
  if (action === 'labels') return listLabels(user.id);
  if (action === 'attachment') {
    const messageId = url.searchParams.get('messageId') || '';
    const attachmentId = url.searchParams.get('attachmentId') || '';
    const name = (url.searchParams.get('name') || 'attachment').replace(/[\r\n"\\/]/g, '_');
    const mime = url.searchParams.get('mime') || 'application/octet-stream';
    if (!messageId || !attachmentId) throw bad('messageId and attachmentId required');
    const buf = await getAttachment(user.id, messageId, attachmentId);
    const disp = (mime === 'application/pdf' || mime.startsWith('image/')) ? 'inline' : 'attachment';
    return new Response(buf, { headers: { 'Content-Type': mime, 'Content-Disposition': `${disp}; filename="${name}"` } });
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
  if (body.action === 'create_label') return createLabel(user.id, body.name);
  throw bad('Unknown action');
});

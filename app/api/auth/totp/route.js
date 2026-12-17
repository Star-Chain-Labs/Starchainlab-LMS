import QRCode from 'qrcode';
import { route } from '@/lib/server/auth';
import { getSetting, setSetting } from '@/lib/server/services';
import { generateSecret, verifyTotp, totpUri } from '@/lib/server/totp';
import { bad } from '@/lib/server/util';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = route(async ({ user }) => {
  const active = await getSetting(`totp:${user.id}`, '');
  if (active) return { enabled: true };
  let pending = await getSetting(`totp_pending:${user.id}`, '');
  if (!pending) {
    pending = generateSecret();
    await setSetting(`totp_pending:${user.id}`, pending);
  }
  const uri = totpUri(pending, user.email);
  const qr = await QRCode.toDataURL(uri, { width: 220, margin: 1 });
  return { enabled: false, secret: pending, qr };
});

export const POST = route(async ({ user, body }) => {
  if (body.action === 'disable') {
    await setSetting(`totp:${user.id}`, '');
    await setSetting(`totp_pending:${user.id}`, '');
    return { ok: true, enabled: false };
  }
  if (body.action === 'enable') {
    const pending = await getSetting(`totp_pending:${user.id}`, '');
    if (!pending) throw bad('Generate QR code first');
    if (!verifyTotp(pending, body.code)) throw bad('Invalid 6-digit Microsoft Authenticator code');
    await setSetting(`totp:${user.id}`, pending);
    await setSetting(`totp_pending:${user.id}`, '');
    return { ok: true, enabled: true };
  }
  throw bad('Unknown action');
});

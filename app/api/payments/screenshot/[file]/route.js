import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { route } from '@/lib/server/auth';
import { driveDownloadAny } from '@/lib/server/ext';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const DIR = path.resolve(process.cwd(), 'data', 'payment-screenshots');

export const GET = route(async ({ params, url }) => {
  const raw = String(params?.file || '').replace(/[^a-zA-Z0-9._-]/g, '');
  const driveId = String(url.searchParams.get('driveId') || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const fp = raw ? path.join(DIR, path.basename(raw)) : '';
  let buf = null;
  if (fp && fs.existsSync(fp)) {
    buf = fs.readFileSync(fp);
  } else if (driveId) {
    try { buf = await driveDownloadAny(driveId); } catch {}
  }
  if (!buf) return NextResponse.json({ error: 'Screenshot not found' }, { status: 404 });
  const ext = path.extname(raw).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  return new NextResponse(buf, {
    status: 200,
    headers: { 'Content-Type': mime, 'Cache-Control': 'private, max-age=3600' },
  });
});

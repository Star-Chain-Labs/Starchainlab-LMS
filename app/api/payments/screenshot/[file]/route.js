import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { route } from '@/lib/server/auth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const DIR = path.resolve(process.cwd(), 'data', 'payment-screenshots');

export const GET = route(async ({ params }) => {
  const raw = String(params?.file || '').replace(/[^a-zA-Z0-9._-]/g, '');
  if (!raw) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const fp = path.join(DIR, path.basename(raw));
  if (!fs.existsSync(fp)) return NextResponse.json({ error: 'Screenshot not found' }, { status: 404 });
  const buf = fs.readFileSync(fp);
  const ext = path.extname(fp).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  return new NextResponse(buf, {
    status: 200,
    headers: { 'Content-Type': mime, 'Cache-Control': 'private, max-age=3600' },
  });
});

import { NextResponse } from 'next/server';
import { route } from '@/lib/server/auth';
import { fetchMedia } from '@/lib/server/waha';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const GET = route(async ({ url }) => {
  const { buf, type } = await fetchMedia(url.searchParams.get('path') || '');
  return new NextResponse(buf, {
    status: 200,
    headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=3600' },
  });
});

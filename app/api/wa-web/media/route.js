import { NextResponse } from 'next/server';
import { route } from '@/lib/server/auth';
import { sessionOf, fetchMedia } from '@/lib/server/waha';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const GET = route(async ({ user, url }) => {
  const { buf, type } = await fetchMedia(sessionOf(user.id), url.searchParams.get('path') || '');
  return new NextResponse(buf, {
    status: 200,
    headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=3600' },
  });
});

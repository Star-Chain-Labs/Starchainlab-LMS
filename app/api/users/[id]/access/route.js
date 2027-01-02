import { NextResponse } from 'next/server';
import { route, setSession, setImpersonator, pubUser } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { ApiError, bad } from '@/lib/server/util';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = route(async ({ params, user }) => {
  const id = String(params?.id || '').trim();
  if (!id) throw bad('User ID is required');

  const u = await db.user.findUnique({ where: { id } });
  if (!u) throw new ApiError(404, 'User not found');
  if (!u.active) throw bad('Cannot access an inactive user. Activate the user first.');

  const res = NextResponse.json({ user: pubUser(u) });
  setSession(res, u);
  setImpersonator(res, user);
  return res;
}, { role: 'admin' });

import { route } from '@/lib/server/auth';
import { ApiError } from '@/lib/server/util';
import { runAll } from '@/lib/server/calls';
export const dynamic = 'force-dynamic'; export const runtime = 'nodejs'; export const maxDuration = 300;
// Bearer CRON_SECRET. Apne server par scripts/worker.mjs har minute isi ko bulata hai (ya Vercel Cron)
export const GET = route(async ({ req, url }) => { const s = (process.env.CRON_SECRET || '').trim(); if (!s || req.headers.get('authorization') !== 'Bearer ' + s) throw new ApiError(401, 'Invalid cron secret'); return runAll(url.searchParams.get('task') || 'all'); }, { public: true });

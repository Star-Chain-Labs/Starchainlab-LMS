import { route } from '@/lib/server/auth';
import { runAll } from '@/lib/server/calls';
export const dynamic = 'force-dynamic'; export const runtime = 'nodejs'; export const maxDuration = 300;
// Admin ke button se: {task: 'callyzer' | 'drive' | 'jobs' | 'reminders' | 'meta' | 'sheet' | 'all'}
export const POST = route(({ body }) => runAll(['callyzer', 'drive', 'jobs', 'reminders', 'meta', 'sheet'].includes(body.task) ? body.task : 'all'), { role: 'admin' });

import { route } from '@/lib/server/auth';
import { getForecastTrend } from '@/lib/server/pipeline-queries';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = route(async ({ user, url }) => {
  return getForecastTrend(user, {
    month: url.searchParams.get('month') || '',
  });
});

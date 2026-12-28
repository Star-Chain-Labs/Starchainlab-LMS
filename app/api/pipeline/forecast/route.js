import { route } from '@/lib/server/auth';
import { getPipelineForecast } from '@/lib/server/pipeline-queries';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = route(async ({ user, url }) => {
  return getPipelineForecast(user, {
    month: url.searchParams.get('month') || '',
    owner: url.searchParams.get('owner') || '',
  });
});

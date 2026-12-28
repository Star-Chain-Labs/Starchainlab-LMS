import { route } from '@/lib/server/auth';
import { getPipelineAgeing } from '@/lib/server/pipeline-queries';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = route(async ({ user, url }) => {
  return getPipelineAgeing(user, {
    owner: url.searchParams.get('owner') || '',
    stage: url.searchParams.get('stage') || '',
    status: url.searchParams.get('status') || '',
    sort: url.searchParams.get('sort') || 'priority',
    page: Number(url.searchParams.get('page') || 1),
    pageSize: Number(url.searchParams.get('pageSize') || 20),
  });
});

import { route } from '@/lib/server/auth';
import { ApiError } from '@/lib/server/util';
import { loadPipelineConfig, savePipelineConfig, getCalibrationSuggestions } from '@/lib/server/pipeline-queries';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = route(async () => {
  const [config, calibration] = await Promise.all([
    loadPipelineConfig(),
    getCalibrationSuggestions().catch(() => []),
  ]);
  return { ...config, calibration };
}, { role: 'admin' });

export const PUT = route(async ({ body }) => {
  try {
    const saved = await savePipelineConfig(body);
    return { ok: true, ...saved };
  } catch (e) {
    throw new ApiError(400, e?.message || 'Invalid stage configuration');
  }
}, { role: 'admin' });

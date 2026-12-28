import { route } from '@/lib/server/auth';
import { getAiVoiceConfig, saveAiVoiceConfig } from '@/lib/server/ai-voice-config';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = route(async () => {
  const config = await getAiVoiceConfig();
  return { config };
}, { role: 'admin' });

export const PUT = route(async ({ body }) => {
  const config = await saveAiVoiceConfig(body || {});
  return { ok: true, config };
}, { role: 'admin' });

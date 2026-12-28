import { route } from '@/lib/server/auth';
import { bad } from '@/lib/server/util';
import { testWaAiPlaybook } from '@/lib/server/wa-ai';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = route(
  async ({ body }) => {
    const message = String(body?.message || '').trim();
    if (!message) throw bad('Sample customer message is required');
    return testWaAiPlaybook({
      message,
      leadName: String(body?.leadName || 'Rahul').trim().slice(0, 80),
      stage: String(body?.stage || 'New').trim().slice(0, 40),
      hasPriorChat: body?.hasPriorChat !== false,
      playbook: body?.playbook || null,
    });
  },
  { role: 'admin' },
);

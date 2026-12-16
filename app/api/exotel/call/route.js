import { route } from '@/lib/server/auth';
import { startExotelCall } from '@/lib/server/exotel';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = route(({ user, body }) =>
  startExotelCall(user, {
    leadId: body?.leadId,
    agentPhone: body?.agentPhone,
  })
);

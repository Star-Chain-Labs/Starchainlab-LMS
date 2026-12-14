import { route } from '@/lib/server/auth';
import { syncBankAlertEmails } from '@/lib/server/bank-mail';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = route(async () => syncBankAlertEmails({ force: true }));

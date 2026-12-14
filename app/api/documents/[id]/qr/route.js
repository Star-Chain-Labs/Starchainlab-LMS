import { route } from '@/lib/server/auth';
import { ApiError } from '@/lib/server/util';
import { db } from '@/lib/server/db';
import { scope } from '@/lib/server/services';
import { createRazorpayUpiQr, razorpayReady } from '@/lib/server/razorpay';
import { upiPayUrl, upiQrDataUrl } from '@/lib/upi';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = route(async ({ user, params }) => {
  const doc = await db.document.findFirst({
    where: { id: String(params.id || ''), lead: scope(user) },
    include: { lead: { select: { id: true, name: true, phone: true } } },
  });
  if (!doc) throw new ApiError(404, 'Document not found');

  if (doc.type === 'Estimate' && razorpayReady()) {
    try {
      const rzp = await createRazorpayUpiQr({ doc, lead: doc.lead });
      if (rzp?.qrDataUrl) {
        return { tracked: true, provider: 'razorpay', qrId: rzp.qrId, qrDataUrl: rzp.qrDataUrl, payUrl: rzp.imageUrl };
      }
    } catch {}
  }

  const qrDataUrl = await upiQrDataUrl({ doc, lead: doc.lead, width: 220 });
  return { tracked: false, provider: 'upi', qrDataUrl, payUrl: upiPayUrl({ doc, lead: doc.lead }) };
});

import { ApiError } from './util';

const env = k => (process.env[k] || '').trim();

export function razorpayReady() {
  return !!(env('RAZORPAY_KEY_ID') && env('RAZORPAY_KEY_SECRET'));
}

export async function createRazorpayUpiQr({ doc, lead }) {
  const keyId = env('RAZORPAY_KEY_ID');
  const keySecret = env('RAZORPAY_KEY_SECRET');
  if (!keyId || !keySecret) return null;

  const amountPaise = Math.max(100, Math.round(Number(doc?.amount || 0) * 100));
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  const closeBy = Math.floor(Date.now() / 1000) + 15 * 24 * 60 * 60; // 15 days

  const res = await fetch('https://api.razorpay.com/v1/payments/qr_codes', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      type: 'upi_qr',
      name: `${doc?.type || 'Estimate'} ${doc?.id || ''}`.trim(),
      usage: 'single_use',
      fixed_amount: true,
      payment_amount: amountPaise,
      description: `${doc?.type || 'Estimate'} #${doc?.id || ''} for ${lead?.name || 'Client'}`.slice(0, 250),
      close_by: closeBy,
      notes: {
        documentId: String(doc?.id || ''),
        leadId: String(lead?.id || ''),
        payerName: String(lead?.name || ''),
      },
    }),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.id) {
    throw new ApiError(502, data?.error?.description || `Razorpay QR error (${res.status})`);
  }

  let qrDataUrl = '';
  let qrBuffer = null;
  if (data.image_url) {
    try {
      const imgRes = await fetch(data.image_url);
      if (imgRes.ok) {
        const ab = await imgRes.arrayBuffer();
        qrBuffer = Buffer.from(ab);
        qrDataUrl = 'data:image/png;base64,' + qrBuffer.toString('base64');
      }
    } catch {}
  }

  return {
    tracked: true,
    provider: 'razorpay',
    qrId: data.id,
    imageUrl: data.image_url || '',
    qrDataUrl,
    qrBuffer,
  };
}

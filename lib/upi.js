import QRCode from 'qrcode';

export const UPI_ID = (process.env.NEXT_PUBLIC_UPI_ID || 'starchainlab@indianbk').trim();
export const UPI_NAME = (process.env.NEXT_PUBLIC_UPI_NAME || 'StarChain Labs').trim();

export function upiPayUrl({ doc, lead, amount, upiId }) {
  const amt = Number(amount ?? doc?.amount ?? 0);
  const ref = String(doc?.id || 'PAY').replace(/[^a-zA-Z0-9_-]/g, '');
  const note = `${doc?.type || 'Invoice'}-${ref}${lead?.name ? ' ' + lead.name : ''}`.slice(0, 60);
  const p = new URLSearchParams({
    pa: String(upiId || '').trim() || UPI_ID,
    pn: UPI_NAME,
    cu: 'INR',
    tr: ref,
    tn: note,
  });
  if (amt > 0) p.set('am', amt.toFixed(2));
  return `upi://pay?${p.toString()}`;
}

export async function upiQrDataUrl({ doc, lead, amount, upiId, width = 220 }) {
  try {
    return await QRCode.toDataURL(upiPayUrl({ doc, lead, amount, upiId }), {
      width,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#111827', light: '#ffffff' },
    });
  } catch {
    return '';
  }
}

export function parseUpiAlert(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return null;
  // Amount: Rs. 5,000.00 | INR 5000 | ₹5000
  const amtMatch = text.match(/(?:rs\.?|inr|₹)\s*([0-9,]+(?:\.[0-9]{1,2})?)/i);
  const amount = amtMatch ? Math.round(Number(amtMatch[1].replace(/,/g, ''))) : 0;
  // UTR / Ref / RRN (10-16 digits)
  const utrMatch = text.match(/(?:utr|ref(?:\s*no)?|rrn|upi\s*ref|txn(?:\s*id)?)\s*[:#\-]?\s*([A-Z0-9]{8,22})/i)
    || text.match(/\b(\d{12})\b/);
  const utr = utrMatch ? utrMatch[1] : '';
  // Payer name or VPA
  const vpaMatch = text.match(/\b([a-z0-9._-]+@[a-z0-9]+)\b/i);
  const fromMatch = text.match(/(?:from|by)\s+([A-Za-z][A-Za-z0-9 ._-]{1,40}?)(?=\s+(?:on|via|ref|utr|upi|to|a\/c|credited|\d)|[.,;]|$)/i);
  const docMatch = text.match(/\b(d[a-z0-9]{4,24})\b/i);
  return {
    amount,
    utr,
    payerVpa: vpaMatch ? vpaMatch[1] : '',
    payerName: fromMatch ? fromMatch[1].trim() : (vpaMatch ? vpaMatch[1] : ''),
    documentId: docMatch ? docMatch[1] : '',
  };
}

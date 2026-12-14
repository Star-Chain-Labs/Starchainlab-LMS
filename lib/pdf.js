import { jsPDF } from 'jspdf';
import { UPI_ID, upiQrDataUrl } from './upi.js';

const last10 = s => String(s || '').replace(/\D/g, '').slice(-10);
const fmtPhone = v => { const d = last10(v); return d.length === 10 ? `+91 ${d.slice(0, 5)} ${d.slice(5)}` : String(v || '-'); };
const fmtInr = n => 'INR ' + Number(n || 0).toLocaleString('en-IN');

let _cachedLogo = null;
function getServerLogo() {
  if (_cachedLogo !== null) return _cachedLogo;
  if (typeof window !== 'undefined') return null;
  try {
    const req = eval('require');
    const fs = req('fs');
    const path = req('path');
    const p = path.join(process.cwd(), 'public', 'logo.png');
    if (fs.existsSync(p)) {
      _cachedLogo = 'data:image/png;base64,' + fs.readFileSync(p).toString('base64');
      return _cachedLogo;
    }
  } catch {}
  _cachedLogo = '';
  return '';
}

async function getBrowserLogo() {
  if (_cachedLogo) return _cachedLogo;
  try {
    const res = await fetch('/logo.png');
    if (!res.ok) return '';
    const blob = await res.blob();
    const dataUrl = await new Promise((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(typeof fr.result === 'string' ? fr.result : '');
      fr.onerror = () => resolve('');
      fr.readAsDataURL(blob);
    });
    if (dataUrl) _cachedLogo = dataUrl;
    return dataUrl;
  } catch { return ''; }
}

export function buildDocPdf({ doc, lead, ownerName, items, taxPct = 0, logoData, qrData, payments = [] }) {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const w = pdf.internal.pageSize.getWidth();
  const list = Array.isArray(items) && items.length
    ? items
    : [{ name: `${doc.type || 'Estimate'} — ${lead?.name || 'Client'}`, desc: 'CRM Services & Consultation', price: Number(doc.amount || 0), qty: 1 }];
  const sub = list.reduce((s, it) => s + (+it.price || 0) * (+it.qty || 1), 0);
  const tax = Math.round(sub * (+taxPct || 0) / 100);
  const grand = sub + tax;

  // Top dark charcoal banner + wave accent (reference design)
  pdf.setFillColor(43, 45, 48);
  pdf.rect(0, 0, w, 108, 'F');
  pdf.setFillColor(156, 163, 175);
  pdf.triangle(0, 108, w, 92, w, 122, 'F');

  const logo = logoData || getServerLogo();
  if (logo) {
    pdf.setFillColor(255, 255, 255);
    pdf.roundedRect(44, 24, 96, 44, 6, 6, 'F');
    pdf.addImage(logo, 'PNG', 50, 28, 84, 36);
  } else {
    pdf.setFillColor(245, 185, 53);
    pdf.rect(44, 34, 16, 26, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(20);
    pdf.setTextColor(255, 255, 255);
    pdf.text('StarChain Labs', 68, 54);
  }

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(245, 185, 53);
  pdf.text('Phone:', 280, 36);
  pdf.text('Web:', 390, 36);
  pdf.text('Location:', 490, 36);
  pdf.setFont('helvetica', 'normal');
  pdf.setTextColor(229, 231, 235);
  pdf.text('+91 84190 73042', 280, 50);
  pdf.text('starchainlabs.com', 390, 50);
  pdf.text('India', 490, 50);

  // To + Document Heading
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.setTextColor(107, 114, 128);
  pdf.text('To:', 44, 152);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.setTextColor(31, 32, 32);
  pdf.text(String(lead?.name || 'Client').toUpperCase(), 44, 170);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.setTextColor(75, 85, 99);
  pdf.text(`Phone: ${fmtPhone(lead?.phone)}`, 44, 186);
  if (lead?.email) pdf.text(`Email: ${lead.email}`, 44, 200);

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(24);
  pdf.setTextColor(43, 45, 48);
  pdf.text(String(doc.type || 'Estimate').toUpperCase(), 320, 160);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.setTextColor(75, 85, 99);
  pdf.text(`${doc.type || 'Doc'} No : ${doc.id || '-'}`, 320, 180);
  pdf.text(`Status       : ${doc.status || 'Draft'}`, 320, 195);
  pdf.text(`Date         : ${new Date(doc.at || Date.now()).toLocaleDateString('en-IN')}`, 320, 210);

  // Dual-tone Table Header (Gold + Dark Charcoal)
  let y = 242;
  pdf.setFillColor(245, 185, 53);
  pdf.rect(44, y, 276, 30, 'F');
  pdf.setFillColor(43, 45, 48);
  pdf.rect(320, y, w - 364, 30, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.setTextColor(31, 32, 32);
  pdf.text('ITEM DESCRIPTION', 56, y + 19);
  pdf.setTextColor(255, 255, 255);
  pdf.text('PRICE', 370, y + 19, { align: 'right' });
  pdf.text('QTY', 435, y + 19, { align: 'right' });
  pdf.text('TOTAL', w - 56, y + 19, { align: 'right' });

  y += 30;
  list.forEach((it, idx) => {
    pdf.setFillColor(idx % 2 === 0 ? 249 : 241, idx % 2 === 0 ? 250 : 243, idx % 2 === 0 ? 251 : 245);
    pdf.rect(44, y, w - 88, 44, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10.5);
    pdf.setTextColor(31, 32, 32);
    pdf.text(String(it.name || 'Item'), 56, y + 18);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(107, 114, 128);
    pdf.text(String(it.desc || ''), 56, y + 33);
    pdf.setFontSize(10.5);
    pdf.setTextColor(31, 32, 32);
    pdf.text(fmtInr(it.price), 370, y + 25, { align: 'right' });
    pdf.text(String(it.qty || 1), 435, y + 25, { align: 'right' });
    pdf.setFont('helvetica', 'bold');
    pdf.text(fmtInr((+it.price || 0) * (+it.qty || 1)), w - 56, y + 25, { align: 'right' });
    y += 44;
  });

  const paid = Array.isArray(payments) ? payments.reduce((s, p) => s + (+p.amount || 0), 0) : 0;
  const due = Math.max(0, grand - paid);

  // Totals + Payment Info + Scannable UPI QR (Estimate or Due balance)
  y += 18;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10.5);
  pdf.setTextColor(31, 32, 32);
  const isEst = doc.type === 'Estimate';
  const showQr = (isEst || due > 0) && doc.status !== 'Paid';
  pdf.text(showQr ? 'PAYMENT INFO (SCAN & PAY)' : 'PAYMENT INFO', 44, y + 14);
  if (showQr && qrData) {
    pdf.setDrawColor(229, 231, 235);
    pdf.roundedRect(44, y + 22, 76, 76, 6, 6, 'S');
    pdf.addImage(qrData, 'PNG', 47, y + 25, 70, 70);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.5);
    pdf.setTextColor(31, 32, 32);
    pdf.text('UPI ID: ' + UPI_ID, 128, y + 36);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(75, 85, 99);
    pdf.text('GPay • PhonePe • Paytm • BHIM', 128, y + 51);
    pdf.text('Ref: ' + (doc.id || '-'), 128, y + 66);
    pdf.text('Amount pre-filled automatically', 128, y + 81);
  } else {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9.5);
    pdf.setTextColor(75, 85, 99);
    pdf.text('UPI ID: ' + UPI_ID, 44, y + 30);
    pdf.text('Reference: ' + (doc.id || '-'), 44, y + 44);
  }

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10.5);
  pdf.text('Sub Total', 420, y + 12, { align: 'right' });
  pdf.text(fmtInr(sub), w - 56, y + 12, { align: 'right' });
  pdf.text(paid > 0 ? 'Already Paid' : `Tax (${taxPct || 0}%)`, 420, y + 30, { align: 'right' });
  pdf.text(paid > 0 ? ('-' + fmtInr(paid)) : fmtInr(tax), w - 56, y + 30, { align: 'right' });

  pdf.setFillColor(245, 185, 53);
  pdf.rect(320, y + 42, w - 364, 30, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11.5);
  pdf.setTextColor(31, 32, 32);
  pdf.text(paid > 0 ? 'BALANCE DUE' : 'GRAND TOTAL', 420, y + 61, { align: 'right' });
  pdf.text(fmtInr(paid > 0 ? due : grand), w - 56, y + 61, { align: 'right' });

  if (Array.isArray(payments) && payments.length) {
    let py = y + 114;
    pdf.setFillColor(236, 253, 245);
    pdf.setDrawColor(167, 243, 208);
    const boxH = 26 + payments.slice(0, 4).length * 16;
    pdf.roundedRect(44, py, w - 88, boxH, 4, 4, 'FD');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.5);
    pdf.setTextColor(6, 95, 70);
    pdf.text('PAYMENT RECEIPT DETAILS', 54, py + 16);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(31, 41, 55);
    payments.slice(0, 4).forEach((p, idx) => {
      const line = `${fmtInr(p.amount)} via ${p.method || 'UPI'}${p.note ? ' — ' + p.note : ''} (${new Date(p.at || Date.now()).toLocaleString('en-IN')})`;
      pdf.text(line.slice(0, 95), 54, py + 32 + idx * 15);
    });
  }

  // Footer
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text('Thank you for your business!', 44, 745);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(107, 114, 128);
  pdf.text('TERMS: Valid for 15 days from the date of issue. All payments subject to StarChain Labs terms.', 44, 762);

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.setTextColor(31, 32, 32);
  pdf.text(ownerName || lead?.owner || 'Authorized Signatory', w - 44, 745, { align: 'right' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(107, 114, 128);
  pdf.text('StarChain Labs CRM', w - 44, 760, { align: 'right' });

  return pdf;
}

export async function downloadDocPdf({ doc, lead, ownerName, items, taxPct, payments }) {
  const paid = Array.isArray(payments) ? payments.reduce((s, p) => s + (+p.amount || 0), 0) : 0;
  const due = Math.max(0, Number(doc?.amount || 0) - paid);
  const needQr = (doc.type === 'Estimate' || due > 0) && doc.status !== 'Paid';
  const [logoData, qrData] = await Promise.all([getBrowserLogo(), needQr ? upiQrDataUrl({ doc, lead, amount: due || doc.amount }) : Promise.resolve('')]);
  const pdf = buildDocPdf({ doc, lead, ownerName, items, taxPct, logoData, qrData, payments });
  const safe = String(lead?.name || doc.id || 'document').replace(/[^a-z0-9_-]+/gi, '_');
  pdf.save(`${doc.type || 'Estimate'}_${safe}.pdf`);
}

export async function docPdfBuffer({ doc, lead, ownerName, items, taxPct, payments, qrData: qrOverride }) {
  const paid = Array.isArray(payments) ? payments.reduce((s, p) => s + (+p.amount || 0), 0) : 0;
  const due = Math.max(0, Number(doc?.amount || 0) - paid);
  const needQr = (doc.type === 'Estimate' || due > 0) && doc.status !== 'Paid';
  const qrData = qrOverride || (needQr ? await upiQrDataUrl({ doc, lead, amount: due || doc.amount }) : '');
  const pdf = buildDocPdf({ doc, lead, ownerName, items, taxPct, qrData, payments });
  return Buffer.from(pdf.output('arraybuffer'));
}

export function waDocUrl({ doc, lead }) {
  const p = last10(lead?.phone);
  if (p.length !== 10) return '';
  const isEst = doc.type === 'Estimate';
  const status = doc.status === 'Draft' ? 'Sent' : (doc.status || 'Sent');
  const amt = '₹' + Number(doc.amount || 0).toLocaleString('en-IN');
  const mailNote = lead?.email ? ` (${lead.email})` : '';
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const payLink = origin && doc?.id ? `${origin}/pay/${encodeURIComponent(doc.id)}` : '';
  const msg = isEst
    ? [
        `Hello *${lead?.name || 'there'}*, 👋`,
        ``,
        `Thank you for connecting with *StarChain Labs*!`,
        `Here are your *Estimate* details:`,
        ``,
        `📄 *Ref:* ${doc.id || '-'}`,
        `💰 *Amount:* *${amt}*`,
        `📌 *Status:* ${status}`,
        `📅 *Date:* ${new Date(doc.at || Date.now()).toLocaleDateString('en-IN')}`,
        ``,
        `💳 *Pay via UPI:* \`${UPI_ID}\``,
        `_(GPay • PhonePe • Paytm • BHIM)_`,
        ...(payLink ? [`🔗 *Pay & Confirm Online:* ${payLink}`] : []),
        ``,
        `📎 We have also sent the official *Estimate PDF* with a scannable UPI QR code to your email${mailNote}.`,
        ``,
        `Warm regards,`,
        `*StarChain Labs* • +91 84190 73042`,
      ].join('\n')
    : [
        `Hello *${lead?.name || 'there'}*, 👋`,
        ``,
        status === 'Paid'
          ? `Thank you for your payment! Your *Invoice & Payment Receipt* from *StarChain Labs* is ready:`
          : `Here are your *Invoice* details from *StarChain Labs*:`,
        ``,
        `🧾 *Invoice No:* ${doc.id || '-'}`,
        `💰 *Amount:* *${amt}*`,
        `✅ *Status:* *${status}*`,
        `📅 *Date:* ${new Date(doc.at || Date.now()).toLocaleDateString('en-IN')}`,
        ``,
        `📎 Your official *Invoice PDF*${status === 'Paid' ? ' with Payment Receipt' : ''} has been sent to your email${mailNote}.`,
        ``,
        `Warm regards,`,
        `*StarChain Labs* • +91 84190 73042`,
      ].join('\n');
  return `https://wa.me/91${p}?text=${encodeURIComponent(msg)}`;
}

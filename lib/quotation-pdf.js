import { jsPDF } from 'jspdf';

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
  } catch {
    return '';
  }
}

const decodeEntities = (s) => String(s || '')
  .replace(/&nbsp;/gi, ' ')
  .replace(/&amp;/gi, '&')
  .replace(/&lt;/gi, '<')
  .replace(/&gt;/gi, '>')
  .replace(/&quot;/gi, '"')
  .replace(/&#39;|&apos;/gi, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/[^\x09\x0A\x0D\x20-\x7E\u20B9]/g, (ch) => (ch === '•' || ch === '–' || ch === '—' ? (ch === '•' ? '-' : '-') : ' '));

const stripTags = (html) => decodeEntities(String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').trim());

/** Parse pasted/edited HTML (from ChatGPT or Google Docs) into structured PDF blocks. */
export function parseQuotationHtml(html, fallbackText = '') {
  const raw = String(html || '').trim();
  if (!raw) {
    return String(fallbackText || '').split(/\r?\n/).map(t => t.trim()).filter(Boolean).map(t => ({ kind: 'p', text: decodeEntities(t) }));
  }
  const blocks = [];
  const norm = raw
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\r/g, '');

  const blockRe = /<(h[1-4]|p|li|tr|div|blockquote)([^>]*)>([\s\S]*?)<\/\1>/gi;
  let lastIdx = 0;
  let m;
  while ((m = blockRe.exec(norm)) !== null) {
    const between = stripTags(norm.slice(lastIdx, m.index));
    if (between) blocks.push({ kind: 'p', text: between });
    lastIdx = blockRe.lastIndex;

    const tag = m[1].toLowerCase();
    const inner = m[3];
    if (tag === 'div' && /<(h[1-4]|p|li|tr|ul|ol|table|div)\b/i.test(inner)) {
      blocks.push(...parseQuotationHtml(inner));
      continue;
    }
    if (tag === 'tr') {
      const cells = [...inner.matchAll(/<(t[dh])[^>]*>([\s\S]*?)<\/\1>/gi)].map(c => stripTags(c[2])).filter(Boolean);
      if (cells.length) blocks.push({ kind: 'row', cells, isHeader: /<th\b/i.test(inner) });
      continue;
    }
    const txt = stripTags(inner);
    if (!txt) continue;
    if (tag === 'h1') blocks.push({ kind: 'h1', text: txt });
    else if (tag === 'h2' || tag === 'h3' || tag === 'h4') blocks.push({ kind: 'h2', text: txt });
    else if (tag === 'li') blocks.push({ kind: 'li', text: txt });
    else blocks.push({ kind: 'p', text: txt });
  }
  const tail = stripTags(norm.slice(lastIdx));
  if (tail) blocks.push({ kind: 'p', text: tail });
  if (!blocks.length && fallbackText) {
    return String(fallbackText).split(/\r?\n/).map(t => t.trim()).filter(Boolean).map(t => ({ kind: 'p', text: decodeEntities(t) }));
  }
  return blocks;
}

function drawLetterheadPage(pdf, logoData) {
  const w = pdf.internal.pageSize.getWidth();   // 595.28
  const h = pdf.internal.pageSize.getHeight();  // 841.89

  // Top blue geometric ribbon
  pdf.setFillColor(37, 99, 235);
  pdf.triangle(200, 0, w, 0, w, 24, 'F');
  pdf.setFillColor(29, 78, 216);
  pdf.triangle(360, 0, w, 0, w, 46, 'F');

  // Subtle circuit lines at top
  pdf.setDrawColor(147, 197, 253);
  pdf.setLineWidth(0.8);
  pdf.line(235, 22, 415, 22);
  pdf.line(270, 32, 455, 32);
  pdf.setFillColor(59, 130, 246);
  pdf.circle(415, 22, 2.2, 'F');
  pdf.circle(455, 32, 2.2, 'F');

  // Right-side diagonal blue accent strip
  pdf.setFillColor(37, 99, 235);
  pdf.triangle(w - 18, 120, w, 90, w, h - 80, 'F');
  pdf.setFillColor(59, 130, 246);
  pdf.triangle(w - 10, 260, w, 230, w, h - 120, 'F');

  // Faint dot grid top-left & top-right
  pdf.setFillColor(203, 213, 225);
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 3; c++) {
      pdf.circle(18 + c * 7, 108 + r * 7, 0.9, 'F');
      pdf.circle(w - 34 + c * 7, 48 + r * 7, 0.9, 'F');
    }
  }

  // Faint watermark circle/star in center
  pdf.setDrawColor(238, 242, 255);
  pdf.setLineWidth(18);
  pdf.circle(w / 2 + 45, h / 2 + 10, 120, 'S');

  // Logo top-left
  if (logoData) {
    try { pdf.addImage(logoData, 'PNG', 42, 22, 138, 48); } catch {}
  } else {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(22);
    pdf.setTextColor(49, 46, 129);
    pdf.text('StarChain Labs', 42, 54);
  }

  // Bottom dark blue bar + footer pill
  pdf.setFillColor(30, 27, 75);
  pdf.rect(0, h - 22, w, 22, 'F');
  pdf.setFillColor(37, 99, 235);
  pdf.triangle(0, h - 22, 230, h - 22, 210, h, 'F');

  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(226, 232, 240);
  pdf.setLineWidth(0.8);
  pdf.roundedRect(36, h - 76, w - 72, 44, 8, 8, 'FD');

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.2);
  pdf.setTextColor(51, 65, 85);
  pdf.text('Akriti Eco Business Park, 2nd Floor, S-17,', 52, h - 59);
  pdf.text('Bhopal, MP • Near Apollo Sage Hospital', 52, h - 48);
  pdf.text('+91 7974653513', 228, h - 54);
  pdf.text('info@starchainlabs.com', 322, h - 54);
  pdf.text('www.starchainlabs.com', 442, h - 54);

  pdf.setDrawColor(203, 213, 225);
  pdf.setLineWidth(0.6);
  pdf.line(214, h - 68, 214, h - 40);
  pdf.line(308, h - 68, 308, h - 40);
  pdf.line(428, h - 68, 428, h - 40);
}

/** Group parsed blocks into A4 pages so headings and lines never split awkwardly across pages. */
export function paginateQuotationBlocks({ title = '', amount = 0, leadName = '', html = '', plainText = '' }) {
  const maxW = 595.28 - 104;
  const topY = 92;
  const maxY = 841.89 - 96;
  const approxLines = (txt, charsPerLine = 82) => {
    const words = String(txt || '').split(/\s+/).filter(Boolean);
    let lines = 1, cur = 0;
    for (const w of words) {
      if (cur + w.length + 1 > charsPerLine) { lines++; cur = w.length; }
      else cur += w.length + 1;
    }
    return Math.max(1, lines);
  };
  const blocks = parseQuotationHtml(html, plainText);
  const pages = [[]];
  let y = topY;
  if (title) y += approxLines(title, 50) * 22 + 4;
  if (leadName || Number(amount) > 0) y += 20;

  for (const b of blocks) {
    let hNeed = 16;
    if (b.kind === 'h1') hNeed = approxLines(b.text, 56) * 18 + 26; // keep heading + at least 1 line together
    else if (b.kind === 'h2') hNeed = approxLines(b.text, 66) * 16 + 22;
    else if (b.kind === 'li') hNeed = approxLines(b.text, 78) * 14 + 2;
    else if (b.kind === 'row') hNeed = Math.max(1, ...(b.cells || []).map(c => approxLines(c, Math.floor(80 / Math.max(1, b.cells.length))))) * 13 + 8;
    else hNeed = approxLines(b.text, 82) * 14 + 6;

    if (y + Math.min(hNeed, 220) > maxY && pages[pages.length - 1].length > 0) {
      pages.push([]);
      y = topY;
    }
    pages[pages.length - 1].push(b);
    y += hNeed;
  }
  return pages;
}

export function buildQuotationPdf({ title = 'QUOTATION', amount = 0, leadName = '', html = '', plainText = '', logoData = '' }) {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const w = pdf.internal.pageSize.getWidth();
  const h = pdf.internal.pageSize.getHeight();
  const left = 52;
  const maxW = w - 104;
  const topY = 92;
  const maxY = h - 94;

  drawLetterheadPage(pdf, logoData);
  let y = topY;

  const ensureSpace = (need = 18) => {
    if (y + need > maxY) {
      pdf.addPage();
      drawLetterheadPage(pdf, logoData);
      y = topY;
    }
  };

  if (title) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(17);
    pdf.setTextColor(88, 76, 175);
    const tLines = pdf.splitTextToSize(decodeEntities(title), maxW);
    for (const ln of tLines) {
      ensureSpace(22);
      pdf.text(ln, left, y);
      y += 22;
    }
    y += 2;
  }

  if (leadName || Number(amount) > 0) {
    ensureSpace(22);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.5);
    pdf.setTextColor(51, 65, 85);
    const meta = [
      leadName ? `Prepared For: ${decodeEntities(leadName)}` : '',
      Number(amount) > 0 ? `Quotation Value: INR ${Number(amount).toLocaleString('en-IN')}` : '',
    ].filter(Boolean).join('   |   ');
    pdf.text(meta, left, y);
    y += 18;
  }

  const blocks = parseQuotationHtml(html, plainText);
  for (const b of blocks) {
    if (b.kind === 'h1') {
      const lines = pdf.splitTextToSize(b.text, maxW);
      ensureSpace(lines.length * 18 + 24);
      y += 6;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(13.5);
      pdf.setTextColor(88, 76, 175);
      for (const ln of lines) { pdf.text(ln, left, y); y += 18; }
      y += 2;
    } else if (b.kind === 'h2') {
      const lines = pdf.splitTextToSize(b.text, maxW);
      ensureSpace(lines.length * 16 + 20);
      y += 4;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(11.5);
      pdf.setTextColor(30, 41, 59);
      for (const ln of lines) { pdf.text(ln, left, y); y += 16; }
      y += 2;
    } else if (b.kind === 'li') {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(10);
      pdf.setTextColor(30, 41, 59);
      const lines = pdf.splitTextToSize(b.text, maxW - 18);
      if (lines.length <= 4) ensureSpace(lines.length * 14);
      for (let i = 0; i < lines.length; i++) {
        ensureSpace(14);
        if (i === 0) pdf.text('-', left + 6, y);
        pdf.text(lines[i], left + 18, y);
        y += 14;
      }
    } else if (b.kind === 'row') {
      const cols = b.cells;
      const colW = maxW / Math.max(1, cols.length);
      pdf.setFont('helvetica', b.isHeader ? 'bold' : 'normal');
      pdf.setFontSize(9.5);
      pdf.setTextColor(30, 41, 59);
      const wrapped = cols.map(c => pdf.splitTextToSize(c, colW - 8));
      const rowH = Math.max(1, ...wrapped.map(a => a.length)) * 13 + 6;
      ensureSpace(rowH);
      cols.forEach((_, ci) => {
        const x = left + ci * colW;
        wrapped[ci].forEach((ln, li) => pdf.text(ln, x + 4, y + li * 13));
      });
      y += rowH;
    } else {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(10);
      pdf.setTextColor(30, 41, 59);
      const lines = pdf.splitTextToSize(b.text, maxW);
      if (lines.length <= 4) ensureSpace(lines.length * 14);
      for (const ln of lines) {
        ensureSpace(14);
        pdf.text(ln, left, y);
        y += 14;
      }
      y += 4;
    }
  }

  return pdf;
}

export async function downloadQuotationPdf(opts) {
  const logoData = await getBrowserLogo();
  const pdf = buildQuotationPdf({ ...opts, logoData });
  const slug = String(opts?.title || 'Quotation').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40) || 'Quotation';
  pdf.save(`${slug}.pdf`);
}

export function quotationPdfBuffer(opts) {
  const logoData = getServerLogo();
  const pdf = buildQuotationPdf({ ...opts, logoData });
  return Buffer.from(pdf.output('arraybuffer'));
}

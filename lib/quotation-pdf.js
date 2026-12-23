import { jsPDF } from 'jspdf';

let _cachedLogo = null;
function getServerLogo() {
  if (_cachedLogo !== null) return _cachedLogo;
  if (typeof window !== 'undefined') return null;
  try {
    const req = eval('require');
    const fs = req('fs');
    const path = req('path');
    const qPath = path.join(process.cwd(), 'public', 'quotation-logo.png');
    const p = fs.existsSync(qPath) ? qPath : path.join(process.cwd(), 'public', 'logo.png');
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
    let res = await fetch('/quotation-logo.png');
    if (!res.ok) res = await fetch('/logo.png');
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

  const blockRe = /<(h[1-4]|p|ul|ol|li|tr|div|blockquote)([^>]*)>([\s\S]*?)<\/\1>/gi;
  let lastIdx = 0;
  let m;
  while ((m = blockRe.exec(norm)) !== null) {
    const between = stripTags(norm.slice(lastIdx, m.index));
    if (between) blocks.push({ kind: 'p', text: between });
    lastIdx = blockRe.lastIndex;

    const tag = m[1].toLowerCase();
    const inner = m[3];
    if (tag === 'ol' || tag === 'ul') {
      let n = 1;
      for (const lm of inner.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
        const txt = stripTags(lm[1]);
        if (txt) blocks.push(tag === 'ol' ? { kind: 'oli', num: n++, text: txt } : { kind: 'li', text: txt });
      }
      continue;
    }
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

function drawStarLogo(pdf, x, y, logoData = '') {
  if (logoData) {
    try { pdf.addImage(logoData, 'PNG', x, y, 148, 54); return; } catch {}
  }
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(36);
  pdf.setTextColor(53, 21, 122);
  pdf.text('star', x, y + 31);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10.5);
  pdf.setTextColor(46, 16, 101);
  pdf.text('C h a i n   L a b s', x + 3, y + 47);
}

function drawLetterheadPage(pdf, logoData = '') {
  const w = pdf.internal.pageSize.getWidth();   // 595.28
  const h = pdf.internal.pageSize.getHeight();  // 841.89

  // Top thin purple-blue bar
  pdf.setFillColor(67, 37, 156);
  pdf.rect(0, 0, w * 0.6, 5, 'F');
  pdf.setFillColor(37, 99, 235);
  pdf.rect(w * 0.6, 0, w * 0.4, 5, 'F');

  // Top stepped geometric polygon (purple -> blue)
  pdf.setFillColor(59, 29, 138);
  pdf.triangle(238, 0, 412, 0, 396, 26, 'F');
  pdf.triangle(238, 0, 254, 26, 396, 26, 'F');
  pdf.setFillColor(37, 99, 235);
  pdf.triangle(412, 0, w, 0, w, 15, 'F');
  pdf.triangle(412, 0, 396, 26, w, 15, 'F');

  // Circuit lines & dots below top banner
  pdf.setDrawColor(100, 116, 139);
  pdf.setLineWidth(0.7);
  pdf.line(268, 32, 420, 32);
  pdf.line(420, 32, 434, 22);
  pdf.line(434, 22, 545, 22);
  pdf.line(310, 40, 480, 40);
  pdf.line(480, 40, 492, 32);
  pdf.line(492, 32, 526, 32);
  pdf.setFillColor(59, 29, 138);
  pdf.circle(545, 22, 2.1, 'F');
  pdf.circle(526, 32, 2.1, 'F');

  // Dot grids (top-right 4x5 & left 3x6)
  pdf.setFillColor(203, 213, 225);
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 3; c++) {
      pdf.circle(26 + c * 6.5, 112 + r * 6.5, 0.95, 'F');
    }
  }
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 4; c++) {
      pdf.circle(w - 40 + c * 6.5, 36 + r * 6.5, 0.95, 'F');
    }
  }

  // Right-side diagonal blue-purple ribbon
  pdf.setFillColor(37, 99, 235);
  pdf.triangle(w, 305, w, 560, w - 28, 560, 'F');
  pdf.triangle(w - 28, 560, w, 305, w - 14, 345, 'F');
  pdf.setFillColor(67, 37, 156);
  pdf.triangle(w, 560, w, h - 18, w - 125, h - 18, 'F');
  pdf.triangle(w, 560, w - 28, 560, w - 125, h - 18, 'F');
  pdf.setDrawColor(191, 219, 254);
  pdf.setLineWidth(0.9);
  pdf.line(w - 18, 370, w - 34, 575);
  pdf.line(w - 34, 575, w - 98, h - 22);

  // Subtle center 5-point sharp tilted star-only watermark (matches StarChain logo star)
  const wcx = w * 0.66, wcy = h * 0.56, wrOut = 136, wrIn = 50, wRot = 0.21;
  const wPts = [];
  for (let i = 0; i < 10; i++) {
    const a = wRot + (i * Math.PI) / 5 - Math.PI / 2;
    const r = i % 2 === 0 ? wrOut : wrIn;
    wPts.push([wcx + Math.cos(a) * r, wcy + Math.sin(a) * r]);
  }
  pdf.setDrawColor(241, 245, 249);
  pdf.setLineWidth(14);
  for (let i = 0; i < 10; i++) {
    const [x1, y1] = wPts[i];
    const [x2, y2] = wPts[(i + 1) % 10];
    pdf.line(x1, y1, x2, y2);
  }

  // Exact StarChain Labs purple logo
  drawStarLogo(pdf, 48, 22, logoData);

  // Bottom dark-purple to blue stepped bar + dots
  pdf.setFillColor(61, 30, 141);
  pdf.rect(0, h - 22, w * 0.55, 22, 'F');
  pdf.setFillColor(37, 99, 235);
  pdf.rect(w * 0.55, h - 22, w * 0.45, 22, 'F');
  pdf.setFillColor(129, 140, 248);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 8; c++) {
      pdf.circle(26 + c * 6, h - 16 + r * 5.5, 0.85, 'F');
    }
  }

  // White rounded footer pill
  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(226, 232, 240);
  pdf.setLineWidth(0.8);
  pdf.roundedRect(36, h - 78, w - 72, 46, 10, 10, 'FD');

  // 4 purple circle icon badges inside footer pill
  const icons = [52, 212, 314, 434];
  for (const ix of icons) {
    pdf.setFillColor(67, 37, 156);
    pdf.circle(ix, h - 55, 8.5, 'F');
  }
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7.5);
  pdf.setTextColor(255, 255, 255);
  pdf.text('A', 49.4, h - 52.5);
  pdf.text('P', 209.6, h - 52.5);
  pdf.text('@', 310.4, h - 52.5);
  pdf.text('W', 430.3, h - 52.5);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7);
  pdf.setTextColor(51, 65, 85);
  pdf.text('Akriti Eco Business Park, 2nd Floor, S-17,', 66, h - 62);
  pdf.text('Bhopal, Madhya Pradesh', 66, h - 53);
  pdf.text('Landmark: Near Apollo Sage Hospital', 66, h - 44);
  pdf.text('+91 7974653513', 226, h - 53);
  pdf.text('info@starchainlabs.com', 328, h - 53);
  pdf.text('www.starchainlabs.com', 448, h - 53);

  pdf.setDrawColor(203, 213, 225);
  pdf.setLineWidth(0.6);
  pdf.line(196, h - 70, 196, h - 40);
  pdf.line(298, h - 70, 298, h - 40);
  pdf.line(418, h - 70, 418, h - 40);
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
    else if (b.kind === 'li' || b.kind === 'oli') hNeed = approxLines(b.text, 78) * 14 + 2;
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
    } else if (b.kind === 'li' || b.kind === 'oli') {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(10);
      pdf.setTextColor(30, 41, 59);
      const lines = pdf.splitTextToSize(b.text, maxW - 22);
      if (lines.length <= 4) ensureSpace(lines.length * 14);
      for (let i = 0; i < lines.length; i++) {
        ensureSpace(14);
        if (i === 0) pdf.text(b.kind === 'oli' ? `${b.num || 1}.` : '-', left + 4, y);
        pdf.text(lines[i], left + 20, y);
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

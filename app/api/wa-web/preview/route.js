import { route } from '@/lib/server/auth';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const CACHE = globalThis.__scl_og || (globalThis.__scl_og = new Map());
const meta = (html, prop) => {
  const r = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, 'i');
  const m = html.match(r);
  return (m?.[1] || m?.[2] || '').replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').trim();
};

export const GET = route(async ({ url }) => {
  const raw = String(url.searchParams.get('url') || '').trim();
  let u;
  try { u = new URL(raw); } catch { return { ok: false }; }
  if (!['http:', 'https:'].includes(u.protocol) || /^(localhost|127\.|10\.|192\.168\.|169\.254\.)/i.test(u.hostname)) return { ok: false };
  const key = u.toString();
  if (CACHE.has(key)) return CACHE.get(key);
  try {
    const r = await fetch(key, {
      redirect: 'follow',
      signal: AbortSignal.timeout(4500),
      headers: { 'User-Agent': 'WhatsApp/2.23.20.0' },
    });
    const ct = r.headers.get('content-type') || '';
    if (!r.ok || !ct.includes('text/html')) return { ok: false };
    const html = (await r.text()).slice(0, 60000);
    const title = meta(html, 'og:title') || (html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || '').trim() || u.hostname;
    const desc = meta(html, 'og:description') || meta(html, 'description');
    const img = meta(html, 'og:image');
    const data = { ok: true, url: key, host: u.hostname.replace(/^www\./, ''), title: title.slice(0, 120), desc: desc.slice(0, 180), img };
    if (CACHE.size > 200) CACHE.clear();
    CACHE.set(key, data);
    return data;
  } catch {
    return { ok: false, host: u.hostname.replace(/^www\./, ''), url: key };
  }
});

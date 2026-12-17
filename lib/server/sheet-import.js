import { db } from './db';
import { ApiError, bad, clientId, now, istDay } from './util';
import { googleToken, sheetsReady } from './ext';
import { TABS } from './sheet-logic';
import { parseLeadRows } from './sheet-parse';

// link khaali ho to .env wali connected sheet
function sheetId(link) {
  const s = String(link || '').trim();
  if (!s) return (process.env.GOOGLE_SHEET_ID || '').trim();
  const id = s.match(/\/d\/([\w-]{20,})/)?.[1] || (/^[\w-]{20,}$/.test(s) ? s : '');
  if (!id) throw bad('Invalid Google Sheet link');
  return id;
}
async function get(id, path) {
  if (!sheetsReady()) throw new ApiError(503, 'Google Sheet is not connected');
  const r = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${id}${path}`, { headers: { Authorization: 'Bearer ' + (await googleToken('https://www.googleapis.com/auth/spreadsheets')) }, cache: 'no-store', signal: AbortSignal.timeout(30000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(502, r.status === 403 || r.status === 404 ? 'Unable to open this sheet. Share it with your service account email.' : j?.error?.message || `Sheets error ${r.status}`);
  return j;
}
export async function sheetTabs(link) {
  const j = await get(sheetId(link), '?fields=sheets.properties.title');
  return { tabs: (j.sheets || []).map(s => s.properties.title).filter(t => !TABS[t]) };
}
export async function importSheet({ link, tab, whatsapp }) {
  if (!tab || TABS[tab]) throw bad('Choose the tab that has your leads');
  const j = await get(sheetId(link), `/values/${encodeURIComponent(`'${String(tab).replace(/'/g, "''")}'`)}`);
  const parsed = parseLeadRows(j.values);
  if (!parsed) throw bad('The first row must have a Phone or phone_number column');
  const users = await db.user.findMany({ where: { active: true }, orderBy: { createdAt: 'asc' } });
  const sales = users.filter(u => u.role === 'sales'), pool = sales.length ? sales : users;
  const have = new Set((await db.lead.findMany({ where: { phone: { in: parsed.rows.map(r => r.phone) } }, select: { phone: true } })).map(l => l.phone));
  const fresh = parsed.rows.filter(r => !have.has(r.phone)).slice(0, 2000);
  let turn = 0;
  const data = fresh.map(r => ({ id: clientId('', 'l'), name: r.name, phone: r.phone, email: r.email, ownerId: (users.find(u => u.name.toLowerCase() === r.owner.toLowerCase()) || pool[turn++ % pool.length]).id, stage: 'New', value: 0, follow: istDay(1), source: 'Meta Ad', u: BigInt(now()) }));
  if (data.length) {
    // AI greeting sirf tab jab admin ne tick kiya ho
    if (!whatsapp) for (let i = 0; i < data.length; i += 100) await Promise.all(data.slice(i, i + 100).map(l => db.setting.upsert({ where: { key: `waweb:greet:${l.id}` }, update: {}, create: { key: `waweb:greet:${l.id}`, value: 'import' } })));
    await db.lead.createMany({ data });
    await db.activity.createMany({ data: data.map(l => ({ id: clientId('', 'a'), leadId: l.id, type: 'note', text: 'Imported from Google Sheet', source: 'sheet', byName: 'Import', at: new Date(), u: BigInt(now()) })) });
  }
  return { added: data.length, duplicate: have.size, invalid: parsed.invalid, remaining: parsed.rows.length - have.size - data.length };
}

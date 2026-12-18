import { db } from './db';
import { STAGES, isOpenStage, last10, SOURCES } from './util';
import { getSetting, setSetting, serLead, serAct, serDoc, incL } from './services';
import { sheetRead, sheetWrite, sheetsReady } from './ext';
import { decide, TABS, EDITABLE, toValues, fromValues } from './sheet-logic';
const isoOk = s => { const d = new Date(s); return isNaN(d) ? null : d; };
const dateOk = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T00:00:00Z'));
const normDate = s => {
  s = clean(s, 30); if (!s) return '';
  if (/^\d{4}\/\d{2}\/\d{2}$/.test(s)) s = s.replace(/\//g, '-');
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) s = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return dateOk(s) ? s : null;
};
const httpOk = s => { try { const u = new URL(s); return u.protocol === 'http:' || u.protocol === 'https:'; } catch { return false; } };
const CTRL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const clean = (s, n = 2000) => String(s ?? '').replace(CTRL, '').trim().slice(0, n);
const bump = () => BigInt(Date.now());

// Google Sheets API (service account) se two-way sync. Public Apps Script "Anyone" link ab nahi.
// Rules wahi: DB ke rules todne wali sheet rows import nahi hoti (sheet me waise hi rehti hain).
export async function syncSheet() {
  if (!sheetsReady()) throw Object.assign(new Error('Not connected: Add GOOGLE_SERVICE_ACCOUNT_JSON and GOOGLE_SHEET_ID to .env'), { status: 503 });
  const raw = await sheetRead(Object.keys(TABS)), remote = Object.fromEntries(Object.keys(TABS).map(t => [t, fromValues(t, raw[t])]));
  const skipped = [], skipRows = { leads: [], acts: [], inv: [] }; let pulled = 0;
  const skip = (k, row, why) => { skipped.push(`${k} ${row.id || '?'}: ${why}`); skipRows[k].push(row); };
  const users = await db.user.findMany({ where: { active: true } }), byName = n => users.find(u => u.name.toLowerCase() === clean(n, 120).toLowerCase());
  const maxLine = (await db.waNumber.count()) - 1;
  const dbLeads = (await db.lead.findMany({ include: incL })).map(serLead), L = new Map(dbLeads.map(l => [l.id, l])), phones = new Map(dbLeads.map(l => [l.phone, l.id]));
  const tombs = new Set((await db.setting.findMany({ where: { key: { startsWith: 'tombstone:lead:' } }, select: { key: true } })).map(x => x.key.slice(15)));

  for (const r of remote.leads) {
    if (!r.id) { skip('leads', r, 'id is empty (fill id in sheet, e.g. l123)'); continue; }
    if (tombs.has(r.id)) continue;
    const ex = L.get(r.id), act = decide({ ...r, phone: last10(r.phone) }, ex, EDITABLE.leads); if (act === 'skip') continue;
    const name = clean(r.name, 120), phone = last10(r.phone), owner = byName(r.owner), stage = clean(r.stage), followRaw = clean(r.follow), follow = followRaw ? normDate(followRaw) : '';
    const line = Math.round(+r.line || 0), value = Math.round(+r.value || 0), src = SOURCES.find(s => s.toLowerCase() === clean(r.source, 40).toLowerCase()) || ex?.source || 'Manual';
    if (!name) { skip('leads', r, 'name is empty'); continue; }
    if (phone.length !== 10) { skip('leads', r, 'phone must be 10 digits'); continue; }
    if (!owner) { skip('leads', r, `owner "${clean(r.owner, 40)}" not found in system`); continue; }
    if (!STAGES.includes(stage)) { skip('leads', r, 'invalid stage'); continue; }
    if (isOpenStage(stage) && followRaw && !follow) { skip('leads', r, 'invalid follow-up date (YYYY-MM-DD)'); continue; }
    if (line < 0 || line > maxLine || value < 0 || value > 1e9) { skip('leads', r, 'invalid line or value'); continue; }
    const pOwner = phones.get(phone); if (pOwner && pOwner !== r.id) { skip('leads', r, 'duplicate phone'); continue; }
    const data = { name, phone, ownerId: owner.id, stage, value, follow: isOpenStage(stage) ? follow : '', source: src, waNumberIndex: line, u: bump() };
    await db.lead.upsert({ where: { id: r.id }, update: data, create: { id: r.id, ...data } });
    L.set(r.id, { id: r.id, phone, stage }); phones.set(phone, r.id); pulled++;
  }
  const dbActs = new Map((await db.activity.findMany()).map(a => [a.id, serAct(a)]));
  for (const r of remote.acts) {
    if (!r.id) { skip('acts', r, 'id is empty'); continue; }
    const ex = dbActs.get(r.id); if (decide(r, ex, EDITABLE.acts) === 'skip') continue;
    const t = clean(r.text), at = isoOk(r.at), rec = clean(r.rec, 500);
    if (!L.has(r.leadId)) { skip('acts', r, 'lead not found'); continue; }
    if (!['call', 'chat', 'note', 'stage'].includes(r.type)) { skip('acts', r, 'invalid type'); continue; }
    if (!t) { skip('acts', r, 'note text is empty'); continue; }
    if (rec && !httpOk(rec)) { skip('acts', r, 'recording link must use http(s)'); continue; }
    const by = byName(r.by), data = { leadId: r.leadId, type: r.type, text: t, recordingUrl: rec, source: 'sheet', byId: by?.id || null, byName: clean(r.by, 120), at: at || new Date(), u: bump() };
    await db.activity.upsert({ where: { id: r.id }, update: data, create: { id: r.id, ...data } }); pulled++;
  }
  const dbDocs = new Map((await db.document.findMany()).map(d => [d.id, serDoc(d)]));
  for (const r of remote.inv) {
    if (!r.id) { skip('inv', r, 'id is empty'); continue; }
    const ex = dbDocs.get(r.id); if (decide(r, ex, EDITABLE.inv) === 'skip') continue;
    const amount = Math.round(+r.amount || 0), l = L.get(r.leadId);
    if (!l) { skip('inv', r, 'lead not found'); continue; }
    if (!['Estimate', 'Invoice'].includes(r.type)) { skip('inv', r, 'invalid type'); continue; }
    if (!['Draft', 'Sent', 'Converted', 'Paid'].includes(r.status)) { skip('inv', r, 'invalid status'); continue; }
    if (!(amount > 0 && amount <= 1e9)) { skip('inv', r, 'invalid amount'); continue; }
    if (r.type === 'Invoice' && l.stage !== 'Won') { skip('inv', r, 'Invoice only allowed on Won lead'); continue; }
    const data = { leadId: r.leadId, type: r.type, amount, status: r.status, at: isoOk(r.at) || new Date(), paidAt: r.paidAt ? isoOk(r.paidAt) : (r.status === 'Paid' ? new Date() : null), u: bump() };
    await db.document.upsert({ where: { id: r.id }, update: data, create: { id: r.id, ...data } }); pulled++;
  }
  // merged DB state sheet me wapas (+ skip hui rows waise hi, taaki sheet se data na ude)
  const [leads, acts, docs] = await Promise.all([db.lead.findMany({ include: incL }), db.activity.findMany(), db.document.findMany()]);
  await sheetWrite({ leads: toValues('leads', [...leads.map(serLead), ...skipRows.leads]), acts: toValues('acts', [...acts.map(serAct), ...skipRows.acts]), inv: toValues('inv', [...docs.map(serDoc), ...skipRows.inv]) });
  const last = new Date().toISOString(); await setSetting('sheetLast', last);
  return { ok: true, pulled, pushed: leads.length + acts.length + docs.length, skipped: skipped.slice(0, 20), skippedCount: skipped.length, last };
}
let sheetAutoBusy = false;
// Worker / UI poll se: auto ON ho to 5 second me ek baar
export async function autoSheet() {
  if (sheetAutoBusy || (await getSetting('sheetAuto')) !== '1' || !sheetsReady()) return { ok: true, skipped: 'auto-sync off or not connected' };
  const last = Date.parse(await getSetting('sheetLast')) || 0; if (Date.now() - last < 5000) return { ok: true, skipped: 'within 5 sec cooldown' };
  sheetAutoBusy = true;
  try { return await syncSheet(); } finally { sheetAutoBusy = false; }
}

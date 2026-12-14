// Pure: Apps Script ke bina sync ka fesla. Server sheet me apna `u` likhta hai, isliye:
//  sheet.u > db.u            => sheet naya (kisi ne u badhaya)    => apply
//  sheet.u < db.u            => DB naya                           => skip
//  sheet.u == db.u + values alag => sheet me haath se edit hua    => apply (u ab badhega)
//  sheet.u == db.u + same    => kuch nahi badla                   => skip
export function decide(remote, db, fields) {
  if (!db) return 'create';
  const ru = +remote.u || 0, du = Number(db.u) || 0;
  if (ru > du) return 'apply';
  if (ru < du) return 'skip';
  return fields.some(f => String(remote[f] ?? '').trim() !== String(db[f] ?? '').trim()) ? 'apply' : 'skip';
}
export const TABS = { leads: ['id', 'name', 'phone', 'line', 'owner', 'stage', 'value', 'follow', 'source', 'u'], acts: ['id', 'leadId', 'type', 'text', 'rec', 'by', 'at', 'u'], inv: ['id', 'leadId', 'type', 'amount', 'status', 'at', 'paidAt', 'u'] };
export const EDITABLE = { leads: ['name', 'phone', 'line', 'owner', 'stage', 'value', 'follow', 'source'], acts: ['type', 'text', 'rec'], inv: ['type', 'amount', 'status'] };
// Sheets API values (2D) <-> rows
export const toValues = (tab, rows) => [TABS[tab], ...rows.map(r => TABS[tab].map(c => (r[c] == null ? '' : String(r[c]))))];
export function fromValues(tab, values = []) {
  const h = TABS[tab], head = (values[0] || []).map(String); const idx = h.map(c => head.indexOf(c));
  return values.slice(1).map(v => Object.fromEntries(h.map((c, i) => [c, idx[i] < 0 ? '' : String(v[idx[i]] ?? '')]))).filter(r => r.id || r.name || r.text || r.amount);
}

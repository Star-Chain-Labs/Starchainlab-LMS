// Kisi bhi lead sheet (Meta export samet) ki rows ko {name, phone, email, owner} me badalta hai
const norm = s => String(s ?? '').toLowerCase().replace(/[_\s]+/g, ' ').trim();
function col(head, exact, loose, not) {
  for (const k of exact) { const i = head.indexOf(k); if (i >= 0) return i; }
  return head.findIndex(h => loose.some(k => h.includes(k)) && !not?.test(h));
}
export function parseLeadRows(values = []) {
  const head = (values[0] || []).map(norm);
  const n = col(head, ['full name', 'name', 'customer name', 'lead name', 'client name', 'first name'], ['name', 'naam'], /\b(ad|adset|campaign|form|page|user ?owner|owner)\b/);
  const p = col(head, ['phone number', 'phone', 'mobile number', 'mobile', 'whatsapp number', 'contact number'], ['phone', 'mobile', 'whatsapp', 'contact']);
  if (p < 0) return null;
  const e = col(head, ['email'], ['email']), o = col(head, ['owner', 'assigned to'], ['owner']);
  const get = (r, i) => i < 0 ? '' : String(r[i] ?? '').trim();
  let invalid = 0; const rows = [], seen = new Set();
  for (const r of values.slice(1)) {
    if (!r.some(x => String(x ?? '').trim())) continue;
    const phone = get(r, p).replace(/\.0$/, '').replace(/\D/g, '').slice(-10);
    if (phone.length !== 10 || seen.has(phone)) { invalid++; continue; }
    seen.add(phone);
    rows.push({ phone, name: (get(r, n) || phone).slice(0, 120), email: get(r, e).slice(0, 160), owner: get(r, o) });
  }
  return { rows, invalid };
}

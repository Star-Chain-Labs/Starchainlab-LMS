export const DRAG_TYPES = ['lead', 'contact', 'call', 'quotation', 'email', 'member', 'file', 'text_phone', 'stat_filter', 'payment_link'];

export function normalizePhone91(raw = '') {
  const digits = String(raw || '').replace(/\D/g, '');
  const phone10 = digits.length >= 10 ? digits.slice(-10) : '';
  return {
    phone10,
    formatted: phone10 ? `+91 ${phone10.slice(0, 5)} ${phone10.slice(5)}` : '',
  };
}

export function createDragItem(raw = {}) {
  const type = DRAG_TYPES.includes(raw.type) || raw.type === 'nav_widget'
    ? raw.type
    : (raw.leadId || raw.id ? 'lead' : 'contact');
  const { phone10, formatted } = normalizePhone91(raw.phone || '');
  const email = String(raw.email || '').trim().toLowerCase();
  return {
    type,
    leadId: String(raw.leadId || (type === 'lead' ? raw.id : '') || ''),
    name: String(raw.name || '').trim() || formatted || email || 'Item',
    phone: formatted || String(raw.phone || '').trim(),
    phone10,
    email,
    stage: String(raw.stage || ''),
    source: String(raw.source || 'WhatsApp'),
    meta: raw.meta && typeof raw.meta === 'object' ? raw.meta : {},
    ...(raw.navKey ? { navKey: String(raw.navKey) } : {}),
    ...(raw.icon ? { icon: String(raw.icon) } : {}),
    items: Array.isArray(raw.items) ? raw.items : null,
  };
}

export function findDuplicateLead(leads = [], item) {
  if (!item || !Array.isArray(leads)) return null;
  if (item.leadId) {
    const byId = leads.find((l) => l.id === item.leadId);
    if (byId) return byId;
  }
  if (item.phone10 && item.phone10.length === 10) {
    const byPhone = leads.find((l) => normalizePhone91(l.phone).phone10 === item.phone10);
    if (byPhone) return byPhone;
  }
  if (item.email) {
    const em = item.email.toLowerCase();
    const byEmail = leads.find((l) => String(l.email || '').trim().toLowerCase() === em);
    if (byEmail) return byEmail;
  }
  return null;
}

const listeners = new Set();
let currentDrag = null;

function notifyDrag() {
  for (const fn of listeners) {
    try { fn(currentDrag); } catch {}
  }
}

export function subscribeDragState(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function startCrmDrag(e, payload) {
  if (!payload || !e?.dataTransfer) return;
  const item = createDragItem(payload);
  try {
    e.dataTransfer.setData('application/x-crm-entity', JSON.stringify(item));
    e.dataTransfer.setData('text/plain', item.name || item.phone || 'CRM Item');
    e.dataTransfer.effectAllowed = 'copyMove';
  } catch {}
  currentDrag = item;
  if (typeof window !== 'undefined') window.__crmDrag = item;
  notifyDrag();
}

export function readCrmDrag(e) {
  try {
    const raw = e?.dataTransfer?.getData?.('application/x-crm-entity');
    if (raw) return createDragItem(JSON.parse(raw));
  } catch {}
  if (currentDrag) return currentDrag;
  if (typeof window !== 'undefined' && window.__crmDrag) return createDragItem(window.__crmDrag);
  return null;
}

export function clearCrmDrag() {
  currentDrag = null;
  if (typeof window !== 'undefined') window.__crmDrag = null;
  notifyDrag();
}

export function extractPhoneFromText(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return '';
  const m = s.match(/(?:\+?91[\s-]*)?[6-9]\d{4}[\s-]?\d{5}|\b\d{10}\b/);
  if (!m) return '';
  return normalizePhone91(m[0]).phone10;
}

const PIN_KEY = 'crm_pinned_leads';
export function getPinnedLeadIds() {
  if (typeof window === 'undefined') return [];
  try {
    const arr = JSON.parse(localStorage.getItem(PIN_KEY) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function togglePinLeadId(leadId, forcePin = null) {
  if (typeof window === 'undefined' || !leadId) return { pinned: false, list: [] };
  const cur = getPinnedLeadIds();
  const exists = cur.includes(leadId);
  const nextPin = forcePin === null ? !exists : !!forcePin;
  const list = nextPin
    ? [leadId, ...cur.filter((x) => x !== leadId)].slice(0, 12)
    : cur.filter((x) => x !== leadId);
  try { localStorage.setItem(PIN_KEY, JSON.stringify(list)); } catch {}
  window.dispatchEvent(new CustomEvent('crm-pins-changed', { detail: { list } }));
  return { pinned: nextPin, list };
}

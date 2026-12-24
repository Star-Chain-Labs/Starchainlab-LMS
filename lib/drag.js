export const DRAG_TYPES = ['lead', 'contact', 'call', 'quotation', 'email', 'member', 'file', 'text_phone'];

export function normalizePhone91(raw = '') {
  const digits = String(raw || '').replace(/\D/g, '');
  const phone10 = digits.length >= 10 ? digits.slice(-10) : '';
  return {
    phone10,
    formatted: phone10 ? `+91 ${phone10.slice(0, 5)} ${phone10.slice(5)}` : '',
  };
}

export function createDragItem(raw = {}) {
  const type = DRAG_TYPES.includes(raw.type) ? raw.type : (raw.leadId || raw.id ? 'lead' : 'contact');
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

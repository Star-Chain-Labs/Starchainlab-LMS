import { findDuplicateLead } from './drag.js';

const ENTITY_TYPES = ['lead', 'contact', 'call', 'quotation', 'email', 'text_phone'];

export const DND_ACTIONS = {
  leads: {
    label: 'Add / Open Lead',
    icon: 'chart-arcs',
    accepts: ENTITY_TYPES,
    requiresConfirm: false,
    allowedRoles: null,
  },
  follow: {
    label: 'Schedule Follow-up',
    icon: 'calendar-time',
    accepts: ENTITY_TYPES,
    requiresConfirm: true,
    allowedRoles: null,
  },
  quotations: {
    label: 'Create Quotation Draft',
    icon: 'file-report',
    accepts: ENTITY_TYPES,
    requiresConfirm: false,
    allowedRoles: null,
  },
  waweb: {
    label: 'Open WhatsApp Chat',
    icon: 'brand-whatsapp',
    accepts: ENTITY_TYPES,
    requiresConfirm: false,
    allowedRoles: null,
  },
  gmail: {
    label: 'Compose Email',
    icon: 'mail',
    accepts: ENTITY_TYPES,
    requiresConfirm: true,
    allowedRoles: null,
  },
  pipeline: {
    label: 'Open in Pipeline',
    icon: 'timeline-event-exclamation',
    accepts: ENTITY_TYPES,
    requiresConfirm: false,
    allowedRoles: null,
  },
  calls: {
    label: 'Start / Log Call',
    icon: 'phone-call',
    accepts: ENTITY_TYPES,
    requiresConfirm: true,
    allowedRoles: null,
  },
  billing: {
    label: 'Create Estimate / Invoice',
    icon: 'file-invoice',
    accepts: ENTITY_TYPES,
    requiresConfirm: true,
    allowedRoles: null,
  },
  trash: {
    label: 'Move to Trash',
    icon: 'trash',
    accepts: ['lead', 'quotation'],
    requiresConfirm: true,
    allowedRoles: null,
  },
};

export function isTargetValid(item, targetId, role = '') {
  if (!item) return false;
  const spec = DND_ACTIONS[targetId];
  if (!spec) return false;
  if (spec.allowedRoles && !spec.allowedRoles.includes(String(role || '').toLowerCase())) return false;
  if (targetId === 'trash' && !item.leadId) return false;
  if (targetId === 'waweb' && !item.phone10 && !item.leadId) return false;
  return spec.accepts.includes(item.type);
}

export function resolveOrCreateLead(item, { leads = [], addLead, nextDay }) {
  const existing = findDuplicateLead(leads, item);
  if (existing) return { lead: existing, created: false };
  if (!item?.phone10 || item.phone10.length !== 10 || typeof addLead !== 'function') {
    return { lead: null, created: false };
  }
  const created = addLead({
    name: item.name || item.phone10,
    phone: item.phone10,
    email: item.email || '',
    source: item.source || 'WhatsApp',
    value: 0,
    follow: typeof nextDay === 'function' ? nextDay(1) : '',
  });
  return { lead: created || null, created: !!created };
}

export function executeDropAction(item, targetId, ctx) {
  if (!item || !isTargetValid(item, targetId, ctx?.role)) return { ok: false, reason: 'Invalid target' };
  const { crm, go, openLead, setDropEst, setDropAct, toast, nextDay } = ctx;

  if (targetId === 'waweb') {
    const existing = findDuplicateLead(crm.leads, item);
    const phone = item.phone10 || (existing ? String(existing.phone || '').replace(/\D/g, '').slice(-10) : '');
    if (!phone) { toast?.error?.('Phone number missing for WhatsApp'); return { ok: false }; }
    go?.('waweb', { waPhone: phone, waName: existing?.name || item.name });
    toast?.success?.(`Opened WhatsApp for ${existing?.name || item.name || phone}`);
    return { ok: true };
  }

  if (targetId === 'gmail') {
    const existing = findDuplicateLead(crm.leads, item);
    const email = item.email || existing?.email || '';
    go?.('gmail', email ? { composeTo: email, composeName: existing?.name || item.name } : {});
    return { ok: true };
  }

  const { lead: L, created } = resolveOrCreateLead(item, { leads: crm.leads, addLead: crm.addLead, nextDay });
  if (!L) {
    toast?.error?.('Valid 10-digit phone number required to create lead');
    return { ok: false };
  }
  if (created) toast?.success?.(`Added to Leads: ${L.name} (${item.phone || L.phone})`);

  if (targetId === 'leads') {
    if (!created) openLead?.(L.id);
    return { ok: true, lead: L, created };
  }
  if (targetId === 'follow') {
    setDropAct?.(L);
    return { ok: true, lead: L, created };
  }
  if (targetId === 'quotations') {
    go?.('quotations', { quotLeadId: L.id });
    return { ok: true, lead: L, created };
  }
  if (targetId === 'billing') {
    setDropEst?.(L);
    return { ok: true, lead: L, created };
  }
  if (targetId === 'pipeline') {
    go?.('pipeline');
    return { ok: true, lead: L, created };
  }
  if (targetId === 'calls') {
    if (typeof window !== 'undefined' && window.confirm(`Start call with ${L.name} (${L.phone})?`)) {
      crm.startCall?.(L);
      go?.('calls');
    }
    return { ok: true, lead: L, created };
  }
  if (targetId === 'trash') {
    if (created) return { ok: false };
    if (typeof window !== 'undefined' && window.confirm(`Move lead "${L.name}" to Trash?`)) {
      crm.delLead?.(L.id);
    }
    return { ok: true, lead: L };
  }
  return { ok: false };
}

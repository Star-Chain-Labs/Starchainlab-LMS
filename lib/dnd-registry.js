import { createDragItem, findDuplicateLead, togglePinLeadId } from './drag.js';

const ENTITY_TYPES = ['lead', 'contact', 'call', 'quotation', 'email', 'text_phone'];
const FILTER_TARGETS = new Set(['leads', 'waweb', 'follow', 'pipeline', 'billing', 'adreport']);
const ADMIN_ROLES = ['admin', 'super_admin', 'super-admin'];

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
  tree: {
    label: 'Assign WhatsApp Line',
    icon: 'hierarchy',
    accepts: ENTITY_TYPES,
    requiresConfirm: true,
    allowedRoles: null,
  },
  users: {
    label: 'Assign Team Member',
    icon: 'user-shield',
    accepts: ENTITY_TYPES,
    requiresConfirm: true,
    allowedRoles: ADMIN_ROLES,
  },
  adreport: {
    label: 'Set Ad Source / Open Report',
    icon: 'chart-bar',
    accepts: ENTITY_TYPES,
    requiresConfirm: true,
    allowedRoles: ADMIN_ROLES,
  },
  dashboard: {
    label: 'Pin Lead to Dashboard',
    icon: 'dashboard',
    accepts: ENTITY_TYPES,
    requiresConfirm: false,
    allowedRoles: null,
  },
  integrations: {
    label: 'Sync Lead to Calendar / Sheet',
    icon: 'settings',
    accepts: ENTITY_TYPES,
    requiresConfirm: true,
    allowedRoles: ADMIN_ROLES,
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
  if (item.type === 'stat_filter') return FILTER_TARGETS.has(targetId);
  if (item.type === 'payment_link') return targetId === 'waweb';
  return spec.accepts.includes(item.type);
}

export function resolveOrCreateLead(item, { leads = [], addLead, nextDay }) {
  const existing = findDuplicateLead(leads, item);
  if (existing) return { lead: existing, created: false };
  if (!item?.phone10 || item.phone10.length !== 10 || typeof addLead !== 'function') {
    return { lead: null, created: false };
  }
  const payload = {
    name: item.name || item.phone10,
    phone: item.phone10,
    email: item.email || '',
    source: item.source || 'WhatsApp',
    value: 0,
    follow: typeof nextDay === 'function' ? nextDay(1) : '',
    _silent: true,
  };
  const created = addLead(payload);
  if (!created) return { lead: null, created: false };
  const leadObj = typeof created === 'object' ? created : { id: '', ...payload };
  return { lead: leadObj, created: true };
}

export function executeDropAction(item, targetId, ctx) {
  if (!item || !isTargetValid(item, targetId, ctx?.role)) return { ok: false, reason: 'Invalid target' };
  const { crm, go, openLead, setDropEst, setDropAct, setDropPayShare, toast, nextDay } = ctx;

  if (item.type === 'payment_link' && targetId === 'waweb') {
    setDropPayShare?.({
      payUrl: item.meta?.payUrl || '',
      amountPaise: item.meta?.amountPaise || 0,
      course: item.meta?.course || '',
      studentName: item.meta?.studentName || item.name || '',
      phone: item.phone10 || item.phone || '',
      token: item.meta?.token || '',
    });
    return { ok: true };
  }

  if (item.type === 'stat_filter') {
    const m = item.meta || {};
    if (targetId === 'waweb') {
      go?.('waweb', { waTab: m.waTab || 'leads' });
      toast?.success?.(`WhatsApp filtered: ${item.name}`);
      return { ok: true };
    }
    if (targetId === 'leads') {
      go?.('leads', { ...(m.leadFilter || {}), filterLabel: item.name, filterKey: Date.now() });
      toast?.success?.(`Leads filtered: ${item.name}`);
      return { ok: true };
    }
    if (targetId === 'follow') {
      go?.('follow', { followTab: m.followTab || 'all' });
      toast?.success?.(`Follow-ups filtered: ${item.name}`);
      return { ok: true };
    }
    if (targetId === 'pipeline') {
      go?.('pipeline', {
        ...(m.pipelineHighlight || {}),
        leadFilter: m.leadFilter || null,
        filterLabel: item.name,
        filterKey: Date.now(),
      });
      toast?.success?.(`Pipeline highlighted: ${item.name}`);
      return { ok: true };
    }
    go?.(targetId);
    toast?.success?.(`Opened ${targetId} (${item.name})`);
    return { ok: true };
  }

  if (targetId === 'waweb') {
    if (Array.isArray(item.items) && item.items.length > 1) {
      const members = item.items
        .map(createDragItem)
        .filter((x) => x.phone10)
        .map((x) => ({ phone: x.phone10, name: x.name || x.phone10 }));
      if (!members.length) { toast?.error?.('No valid 10-digit phone numbers in selection'); return { ok: false }; }
      go?.('waweb', { waBroadcastMembers: members, waBroadcastKey: Date.now() });
      toast?.success?.(`Create Broadcast / List for ${members.length} leads`);
      return { ok: true };
    }
    const existing = findDuplicateLead(crm.leads, item);
    const phone = item.phone10 || (existing ? String(existing.phone || '').replace(/\D/g, '').slice(-10) : '');
    if (!phone) { toast?.error?.('Phone number missing for WhatsApp'); return { ok: false }; }
    go?.('waweb', { waPhone: phone, waName: existing?.name || item.name });
    toast?.success?.(`Opened WhatsApp for ${existing?.name || item.name || phone}`);
    return { ok: true };
  }

  if (targetId === 'gmail') {
    if (Array.isArray(item.items) && item.items.length > 1) {
      const emails = [...new Set(
        item.items
          .map(createDragItem)
          .map((x) => x.email || findDuplicateLead(crm.leads, x)?.email || '')
          .filter(Boolean)
      )];
      go?.('gmail', {
        composeOpen: true,
        composeKey: Date.now(),
        composeTo: emails[0] || '',
        composeBcc: emails.slice(1).join(', '),
        composeName: `${item.items.length} Selected Leads`,
      });
      toast?.success?.(emails.length ? `Compose ready for ${emails.length} email(s)` : 'Opened Compose (selected leads have no saved email)');
      return { ok: true };
    }
    const existing = findDuplicateLead(crm.leads, item);
    const email = String(existing?.email || item.email || '').trim();
    go?.('gmail', {
      composeOpen: true,
      composeKey: Date.now(),
      composeTo: email,
      composeName: existing?.name || item.name || item.phone10 || '',
    });
    return { ok: true };
  }

  if (Array.isArray(item.items) && item.items.length > 1) {
    const batch = item.items.map(createDragItem);
    if (targetId === 'trash') {
      const ids = batch.map((x) => x.leadId).filter(Boolean);
      if (ids.length && typeof window !== 'undefined' && window.confirm(`Move ${ids.length} selected lead(s) to Trash?`)) {
        for (const id of ids) crm.delLead?.(id);
        toast?.success?.(`Moved ${ids.length} lead(s) to Trash`);
      }
      return { ok: true };
    }
    if (targetId === 'quotations') {
      const first = resolveOrCreateLead(batch[0], { leads: crm.leads, addLead: crm.addLead, nextDay }).lead;
      ctx.addToDock?.(batch);
      if (first) go?.('quotations', { quotLeadId: first.id });
      toast?.info?.(`Opened Quotation for ${first?.name || 'lead'} (${batch.length} leads queued in Drop Dock)`);
      return { ok: true };
    }
    if (['follow', 'users', 'pipeline', 'billing', 'tree'].includes(targetId)) {
      ctx.addToDock?.(batch);
      toast?.success?.(`${batch.length} selected leads added to Drop Dock — pick bulk action below!`);
      return { ok: true };
    }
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
  if (targetId === 'dashboard') {
    const { pinned } = togglePinLeadId(L.id, true);
    toast?.success?.(pinned ? `Pinned "${L.name}" to Dashboard` : `Unpinned "${L.name}"`);
    ctx.setUndo?.({ label: `Pinned "${L.name}"`, undo: () => togglePinLeadId(L.id, false) });
    go?.('dashboard');
    return { ok: true, lead: L, created };
  }
  if (targetId === 'tree') {
    ctx.setDropLine?.(L);
    return { ok: true, lead: L, created };
  }
  if (targetId === 'users') {
    ctx.setDropOwner?.(L);
    return { ok: true, lead: L, created };
  }
  if (targetId === 'adreport') {
    const src = typeof window !== 'undefined'
      ? window.prompt(`Update source for "${L.name}" (e.g. Meta Ad, Referral, Website, WhatsApp):`, L.source || 'Meta Ad')
      : null;
    if (src && src.trim()) {
      crm.updateLead?.(L.id, { source: src.trim() });
      toast?.success?.(`Updated source to "${src.trim()}"`);
    }
    go?.('adreport');
    return { ok: true, lead: L, created };
  }
  if (targetId === 'integrations') {
    if (typeof window !== 'undefined' && window.confirm(`Sync "${L.name}" & trigger Google Sheet / Calendar sync?`)) {
      crm.sync?.();
      go?.('integrations');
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

export function executeSubDropAction(item, targetId, subValue, ctx) {
  if (!item || !isTargetValid(item, targetId, ctx?.role)) return { ok: false };
  const { crm, setDropStage, setDropAct, toast, nextDay } = ctx;
  const { lead: L, created } = resolveOrCreateLead(item, { leads: crm.leads, addLead: crm.addLead, nextDay });
  if (!L) {
    toast?.error?.('Valid 10-digit phone number required');
    return { ok: false };
  }
  if (created) toast?.success?.(`Added to Leads: ${L.name}`);

  if (targetId === 'pipeline') {
    if (L.stage === subValue) { toast?.info?.(`${L.name} is already in ${subValue}`); return { ok: true, lead: L }; }
    setDropStage?.({ lead: L, to: subValue });
    return { ok: true, lead: L };
  }
  if (targetId === 'follow') {
    setDropAct?.({ lead: L, follow: subValue });
    return { ok: true, lead: L };
  }
  if (targetId === 'users') {
    const prevOwner = L.owner;
    if (typeof window !== 'undefined' && window.confirm(`Assign "${L.name}" to ${subValue}?`)) {
      crm.updateLead?.(L.id, { owner: subValue });
      toast?.success?.(`Assigned "${L.name}" to ${subValue}`);
      if (prevOwner) ctx.setUndo?.({ label: `Assigned "${L.name}" to ${subValue}`, undo: () => crm.updateLead?.(L.id, { owner: prevOwner }) });
    }
    return { ok: true, lead: L };
  }
  if (targetId === 'tree') {
    const idx = Number(subValue);
    const prevLine = L.line ?? 0;
    if (typeof window !== 'undefined' && window.confirm(`Assign "${L.name}" to WhatsApp Line ${idx + 1}?`)) {
      crm.updateLead?.(L.id, { line: idx });
      toast?.success?.(`Assigned "${L.name}" to Line ${idx + 1}`);
      ctx.setUndo?.({ label: `Assigned "${L.name}" to Line ${idx + 1}`, undo: () => crm.updateLead?.(L.id, { line: prevLine }) });
    }
    return { ok: true, lead: L };
  }
  return { ok: false };
}

export function suggestNextAction(item, acts = []) {
  if (!item) return null;
  const leadActs = item.leadId ? (acts || []).filter((a) => a.leadId === item.leadId).slice(0, 6) : [];
  const joined = leadActs.map((a) => String(a.text || '')).join('\n');
  if (/\b(not answered|no answer|missed|busy|failed|call back|callback)\b/i.test(joined)) {
    return { targetId: 'follow', reason: 'Recent call not answered — schedule callback follow-up' };
  }
  if (/\b(price|pricing|quote|quotation|proposal|demo|budget|cost)\b/i.test(joined)) {
    return { targetId: 'quotations', reason: 'Pricing / quote discussed — send Quotation' };
  }
  if (/\b(payment|upi|qr|scanner|invoice|utr)\b/i.test(joined)) {
    return { targetId: 'billing', reason: 'Payment discussed — create Estimate / Invoice' };
  }
  if (!item.leadId && item.phone10) {
    return { targetId: 'leads', reason: 'New contact — add to Leads' };
  }
  return { targetId: 'waweb', reason: 'Quick follow-up on WhatsApp' };
}

export const DEFAULT_RECIPES = [
  { id: 'r_lead_follow_wa', name: 'Lead + Follow-up (Tomorrow) + WhatsApp', steps: ['leads', 'follow_tomorrow', 'waweb'] },
  { id: 'r_lead_quote', name: 'Lead + Quotation Draft', steps: ['leads', 'quotations'] },
  { id: 'r_lead_est', name: 'Lead + Estimate Draft', steps: ['leads', 'billing'] },
];

const RECIPE_KEY = 'crm_dnd_recipes';
export function getDndRecipes() {
  if (typeof window === 'undefined') return DEFAULT_RECIPES;
  try {
    const custom = JSON.parse(localStorage.getItem(RECIPE_KEY) || '[]');
    return Array.isArray(custom) && custom.length ? [...DEFAULT_RECIPES, ...custom] : DEFAULT_RECIPES;
  } catch {
    return DEFAULT_RECIPES;
  }
}

export function saveCustomRecipe(recipe) {
  if (typeof window === 'undefined' || !recipe?.name || !Array.isArray(recipe?.steps) || !recipe.steps.length) return [];
  try {
    const cur = JSON.parse(localStorage.getItem(RECIPE_KEY) || '[]');
    const next = [...(Array.isArray(cur) ? cur : []), { id: `rc_${Date.now()}`, ...recipe }];
    localStorage.setItem(RECIPE_KEY, JSON.stringify(next));
    return next;
  } catch {
    return [];
  }
}

export function executeRecipe(item, recipe, ctx) {
  if (!item || !recipe?.steps?.length) return { ok: false };
  if (typeof window !== 'undefined' && !window.confirm(`Run recipe "${recipe.name}" for ${item.name || item.phone}?`)) {
    return { ok: false };
  }
  const { crm, go, setDropEst, toast, nextDay } = ctx;
  const { lead: L, created } = resolveOrCreateLead(item, { leads: crm.leads, addLead: crm.addLead, nextDay });
  if (!L) { toast?.error?.('Valid 10-digit phone number required'); return { ok: false }; }
  if (created) toast?.success?.(`Added to Leads: ${L.name}`);
  for (const step of recipe.steps) {
    if (step === 'follow_tomorrow') {
      const fDate = typeof nextDay === 'function' ? nextDay(1) : '';
      if (fDate) crm.logAct?.(L.id, 'note', `Recipe "${recipe.name}" scheduled follow-up`, '', fDate);
    } else if (step === 'quotations') {
      go?.('quotations', { quotLeadId: L.id });
    } else if (step === 'billing') {
      setDropEst?.(L);
    } else if (step === 'waweb') {
      const p = String(L.phone || item.phone10 || '').replace(/\D/g, '').slice(-10);
      if (p) go?.('waweb', { waPhone: p, waName: L.name });
    }
  }
  toast?.success?.(`Recipe "${recipe.name}" completed`);
  return { ok: true, lead: L };
}

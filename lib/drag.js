'use client';

export function startCrmDrag(e, payload) {
  if (!payload || !e?.dataTransfer) return;
  const clean = {
    leadId: String(payload.leadId || payload.id || ''),
    name: String(payload.name || '').trim(),
    phone: String(payload.phone || '').replace(/\D/g, '').slice(-10),
    email: String(payload.email || '').trim(),
    stage: String(payload.stage || ''),
    source: String(payload.source || 'WhatsApp'),
  };
  try {
    e.dataTransfer.setData('application/x-crm-entity', JSON.stringify(clean));
    e.dataTransfer.setData('text/plain', clean.name || clean.phone || 'Lead');
    e.dataTransfer.effectAllowed = 'copyMove';
  } catch {}
  if (typeof window !== 'undefined') window.__crmDrag = clean;
}

export function readCrmDrag(e) {
  try {
    const raw = e?.dataTransfer?.getData?.('application/x-crm-entity');
    if (raw) return JSON.parse(raw);
  } catch {}
  if (typeof window !== 'undefined' && window.__crmDrag) return window.__crmDrag;
  return null;
}

export function clearCrmDrag() {
  if (typeof window !== 'undefined') window.__crmDrag = null;
}

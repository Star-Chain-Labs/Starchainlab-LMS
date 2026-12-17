'use client';

export const PAGE_LOADERS = {
  dashboard: () => import('../components/Dashboard'),
  leads: () => import('../components/Leads'),
  pipeline: () => import('../components/Pipeline'),
  follow: () => import('../components/FollowUps'),
  calls: () => import('../components/Calls'),
  tree: () => import('../components/NumberTree'),
  billing: () => import('../components/Billing'),
  users: () => import('../components/TeamNumbers'),
  inbox: () => import('../components/WhatsApp'),
  waweb: () => import('../components/WhatsAppWeb'),
  gmail: () => import('../components/Gmail'),
  adreport: () => import('../components/AdReport'),
  integrations: () => import('../components/Integrations'),
  trash: () => import('../components/Trash'),
  leadDetail: () => import('../components/LeadDetail'),
};

const warmed = new Set();

export function preloadPage(key) {
  const loader = PAGE_LOADERS[key];
  if (!loader || warmed.has(key)) return;
  warmed.add(key);
  loader().catch(() => { warmed.delete(key); });
}

export function preloadLeadDetail() {
  preloadPage('leadDetail');
}

export function preloadCorePages(keys = ['dashboard', 'leads', 'pipeline', 'inbox', 'waweb', 'calls', 'follow', 'billing']) {
  if (typeof window === 'undefined') return () => {};
  let cancelled = false;
  const run = () => {
    if (cancelled) return;
    keys.forEach((k, idx) => {
      setTimeout(() => { if (!cancelled) preloadPage(k); }, idx * 120);
    });
  };
  if ('requestIdleCallback' in window) {
    const id = window.requestIdleCallback(run, { timeout: 1500 });
    return () => { cancelled = true; window.cancelIdleCallback(id); };
  }
  const t = setTimeout(run, 600);
  return () => { cancelled = true; clearTimeout(t); };
}

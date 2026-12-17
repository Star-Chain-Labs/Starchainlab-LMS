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
  adreport: () => import('../components/AdReport'),
  integrations: () => import('../components/Integrations'),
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

'use client';
import { crmCache } from './waCache';

export const PAGE_LOADERS = {
  dashboard: () => import('../components/Dashboard'),
  leads: () => import('../components/Leads'),
  pipeline: () => import('../components/Pipeline'),
  follow: () => import('../components/FollowUps'),
  calls: () => import('../components/Calls'),
  tree: () => import('../components/NumberTree'),
  billing: () => import('../components/Billing'),
  upiPayments: () => import('../components/UpiPayments'),
  users: () => import('../components/TeamNumbers'),
  // inbox: () => import('../components/WhatsApp'),
  waweb: () => import('../components/WhatsAppWeb'),
  gmail: () => import('../components/Gmail'),
  adreport: () => import('../components/AdReport'),
  integrations: () => import('../components/Integrations'),
  notifications: () => import('../components/Notifications'),
  trash: () => import('../components/Trash'),
  leadDetail: () => import('../components/LeadDetail'),
};

const warmed = new Set();

const DATA_PREFETCH = {
  calls: api => [['calls', () => api('/calls')]],
  adreport: api => [['ad-report', () => api('/ad-report')]],
  users: api => [['users', () => api('/users')], ['numbers', () => api('/numbers')]],
  integrations: api => [['integrations', () => api('/integrations')], ['settings', () => api('/settings')], ['totp', () => api('/auth/totp')]],
  upiPayments: api => [['upi', 'links', () => api('/upi/links')]],
  notifications: api => [['notifications', 'all', () => api('/notifications?all=1')]],
  trash: api => [['trash', () => api('/trash')]],
};

export function preloadPage(key, apiFn) {
  const loader = PAGE_LOADERS[key];
  if (loader && !warmed.has(key)) {
    warmed.add(key);
    loader().catch(() => { warmed.delete(key); });
  }
  if (apiFn && DATA_PREFETCH[key]) {
    for (const [qKey, fn] of DATA_PREFETCH[key](apiFn)) {
      crmCache.prefetchQuery({ queryKey: [qKey], queryFn: fn, staleTime: 30000 }).catch(() => {});
    }
  }
}

export function preloadLeadDetail() {
  preloadPage('leadDetail');
}

export function preloadCorePages(keys = ['dashboard', 'leads', 'waweb', 'pipeline', /* 'inbox', */ 'gmail', 'calls', 'follow', 'billing', 'trash'], apiFn) {
  if (typeof window === 'undefined') return () => {};
  let cancelled = false;
  const run = () => {
    if (cancelled) return;
    keys.forEach(k => preloadPage(k, apiFn));
  };
  if ('requestIdleCallback' in window) {
    const id = window.requestIdleCallback(run, { timeout: 300 });
    return () => { cancelled = true; window.cancelIdleCallback(id); };
  }
  const t = setTimeout(run, 100);
  return () => { cancelled = true; clearTimeout(t); };
}

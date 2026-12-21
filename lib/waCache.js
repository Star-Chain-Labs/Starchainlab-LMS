'use client';
import { QueryClient } from '@tanstack/react-query';

// Sirf memory me cache (sessionStorage nahi): chat turant khulti hai, purana data disk par nahi bachta
export const waCache = new QueryClient({ defaultOptions: { queries: { staleTime: 3000, gcTime: 10 * 60000, retry: 1 } } });
if (typeof window !== 'undefined') waCache.mount();

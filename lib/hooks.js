'use client';
import { useEffect, useMemo, useState } from 'react';

export function useDebounce(value, delay = 180) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

export function usePagination(items = [], defaultSize = 20) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultSize);
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  const pagedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, safePage, pageSize]);

  const changeSize = (sz) => {
    setPageSize(Number(sz) || defaultSize);
    setPage(1);
  };

  return {
    page: safePage,
    pageSize,
    total,
    totalPages,
    pagedItems,
    setPage,
    setPageSize: changeSize,
  };
}

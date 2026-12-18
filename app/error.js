'use client';
import { useEffect } from 'react';
export default function Error({ error, reset }) {
  useEffect(() => { console.error('App error boundary:', error); }, [error]);
  return (
    <div className="center" style={{ minHeight: '100dvh', flexDirection: 'column', gap: 10, padding: 24, textAlign: 'center' }}>
      <h2>Something went wrong</h2>
      <p className="text-muted mb-1">Please reload the page. Your data is safe in the browser.</p>
      <div className="d-flex gap-2">
        <button className="btn btn-primary btn-sm" onClick={() => { try { localStorage.removeItem('crm_last_path'); if (window.location.search) window.history.replaceState(null, '', window.location.pathname); } catch {} reset(); }}>Try again</button>
        <button className="btn btn-outline-secondary btn-sm" onClick={() => { try { localStorage.removeItem('crm_last_path'); window.location.href = '/'; } catch {} }}>Reload Home</button>
      </div>
    </div>
  );
}

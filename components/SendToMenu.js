'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DND_ACTIONS, isTargetValid } from '../lib/dnd-registry';
import { Modal } from './ui';

export default function SendToMenu({ item, role = '', onSelect, onClose }) {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const inputRef = useRef(null);

  const actions = useMemo(() => {
    if (!item) return [];
    const list = Object.entries(DND_ACTIONS)
      .filter(([k]) => isTargetValid(item, k, role))
      .map(([id, spec]) => ({ id, ...spec }));
    const needle = q.trim().toLowerCase();
    return needle ? list.filter((a) => a.label.toLowerCase().includes(needle) || a.id.includes(needle)) : list;
  }, [item, role, q]);

  useEffect(() => {
    setIdx(0);
  }, [q]);

  useEffect(() => {
    setTimeout(() => inputRef.current?.focus(), 20);
  }, []);

  if (!item) return null;

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIdx((i) => (actions.length ? (i + 1) % actions.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIdx((i) => (actions.length ? (i - 1 + actions.length) % actions.length : 0));
    } else if (e.key === 'Enter' && actions[idx]) {
      e.preventDefault();
      onSelect?.(actions[idx].id);
      onClose?.();
    }
  };

  return (
    <Modal title={`Send "${item.name || item.phone}" to… (Ctrl+K)`} onClose={onClose}>
      <input
        ref={inputRef}
        type="search"
        className="form-control mb-2"
        placeholder="Type action (Leads, Quotations, Billing, Follow-up, WhatsApp…)"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className="d-flex flex-column gap-1" style={{ maxHeight: 320, overflowY: 'auto' }}>
        {actions.length ? actions.map((a, i) => (
          <button
            key={a.id}
            type="button"
            className={`btn btn-sm text-start d-flex align-items-center justify-content-between px-3 py-2 border ${i === idx ? 'btn-primary text-white' : 'btn-outline-light text-dark'}`}
            onClick={() => { onSelect?.(a.id); onClose?.(); }}
          >
            <span><i className={`ti ti-${a.icon} me-2`} />{a.label}</span>
            {a.requiresConfirm && <small className={i === idx ? 'text-white-50' : 'text-muted'}>Confirm</small>}
          </button>
        )) : <div className="text-muted text-center py-3 small">No matching actions</div>}
      </div>
    </Modal>
  );
}

'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DND_ACTIONS, isTargetValid, suggestNextAction, getDndRecipes, saveCustomRecipe } from '../lib/dnd-registry';
import { Modal } from './ui';

export default function SendToMenu({ item, acts = [], role = '', isAdmin = false, onSelect, onRunRecipe, onClose }) {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const [recipes, setRecipes] = useState(() => getDndRecipes());
  const [newRec, setNewRec] = useState(false);
  const [rName, setRName] = useState('');
  const [rSteps, setRSteps] = useState(['leads', 'follow_tomorrow']);
  const inputRef = useRef(null);
  const suggestion = useMemo(() => suggestNextAction(item, acts), [item, acts]);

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
      {suggestion && DND_ACTIONS[suggestion.targetId] && (
        <div className="mb-2 p-2 rounded border d-flex align-items-center justify-content-between gap-2" style={{ background: '#eff6ff', borderColor: '#bfdbfe' }}>
          <div className="small">
            <span className="badge badge-soft-primary me-1">Smart Suggestion</span>
            <span className="text-dark fw-medium">{suggestion.reason}</span>
          </div>
          <button type="button" className="btn btn-sm btn-primary flex-shrink-0" onClick={() => { onSelect?.(suggestion.targetId); onClose?.(); }}>
            {DND_ACTIONS[suggestion.targetId].label}
          </button>
        </div>
      )}
      <div className="d-flex flex-column gap-1" style={{ maxHeight: 260, overflowY: 'auto' }}>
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
      {onRunRecipe && (
        <div className="mt-3 pt-2 border-top">
          <div className="d-flex justify-content-between align-items-center mb-1">
            <small className="fw-bold text-muted text-uppercase">Automation Recipes</small>
            {isAdmin && <button type="button" className="btn btn-link btn-sm p-0" onClick={() => setNewRec(v => !v)}>{newRec ? 'Cancel' : '+ New Recipe'}</button>}
          </div>
          {newRec && (
            <div className="p-2 rounded border bg-light mb-2">
              <input className="form-control form-control-sm mb-2" placeholder="Recipe name (e.g. Lead + Follow-up + Quote)" value={rName} onChange={(e) => setRName(e.target.value)} />
              <div className="d-flex flex-wrap gap-2 mb-2" style={{ fontSize: 12 }}>
                {[['follow_tomorrow', 'Follow-up Tomorrow'], ['quotations', 'Quotation Draft'], ['billing', 'Estimate Draft'], ['waweb', 'Open WhatsApp']].map(([sv, sl]) => (
                  <label key={sv} className="d-inline-flex align-items-center gap-1" style={{ cursor: 'pointer' }}>
                    <input type="checkbox" checked={rSteps.includes(sv)} onChange={(e) => setRSteps(p => e.target.checked ? [...p, sv] : p.filter(x => x !== sv))} />
                    <span>{sl}</span>
                  </label>
                ))}
              </div>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => {
                if (!rName.trim() || !rSteps.length) return;
                saveCustomRecipe({ name: rName.trim(), steps: ['leads', ...rSteps.filter(x => x !== 'leads')] });
                setRecipes(getDndRecipes());
                setRName(''); setNewRec(false);
              }}>Save Recipe</button>
            </div>
          )}
          <div className="d-flex flex-wrap gap-1">
            {recipes.map((rc) => (
              <button key={rc.id} type="button" className="btn btn-sm btn-outline-primary" style={{ fontSize: 11.5 }} onClick={() => { onRunRecipe(rc); onClose?.(); }}>
                <i className="ti ti-bolt me-1" />{rc.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}

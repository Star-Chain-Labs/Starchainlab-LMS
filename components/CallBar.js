'use client';
import { useEffect, useRef, useState } from 'react';
import { day, isOpen } from '../lib/store';
import { Lnk, fmtPhone } from './ui';

const fmt = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

export default function CallBar({ crm, openLead }) {
  const c = crm.activeCall;
  const [sec, setSec] = useState(0);
  const [note, setNote] = useState('');
  const [follow, setFollow] = useState('');
  const [err, setErr] = useState('');
  const hidAt = useRef(0);

  useEffect(() => {
    if (!c) { setSec(0); setNote(''); setFollow(''); setErr(''); hidAt.current = 0; return; }
    const l = crm.leads.find(x => x.id === c.leadId) || c.lead;
    setFollow(l?.follow || day(1));
    setErr('');
    if (c.status === 'ended') { setSec(c.duration || 0); return; }
    const upd = () => setSec(Math.max(0, Math.floor((Date.now() - c.startedAt) / 1000)));
    upd();
    const t = setInterval(upd, 1000);
    return () => clearInterval(t);
  }, [c?.leadId, c?.startedAt, c?.status]);

  useEffect(() => {
    if (!c || c.status !== 'calling') return;
    const onVis = () => {
      if (document.hidden) { hidAt.current = Date.now(); }
      else if (hidAt.current && Date.now() - hidAt.current >= 3000) {
        hidAt.current = 0;
        crm.endCall?.();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [c?.status, crm]);

  if (!c) return null;
  const lead = crm.leads.find(x => x.id === c.leadId) || c.lead;
  const open = lead ? isOpen(lead) : true;

  const save = () => {
    if (!note.trim()) return setErr('Please enter call notes');
    if (open && !follow) return setErr('Next follow-up date is required');
    if (!crm.logAct(c.leadId, 'call', note.trim(), '', open ? follow : '')) return;
    crm.clearCall?.();
    setTimeout(() => crm.refresh?.(), 4000);
  };

  return (
    <div className="crm-callbar card shadow-lg mb-0" role="region" aria-label="Active call">
      <div className="card-body p-3">
        <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
          <div className="d-flex align-items-center gap-2 min-width-0">
            <span className={`crm-call-dot ${c.status === 'calling' ? 'live' : 'done'}`} />
            <div className="text-truncate">
              <Lnk onClick={() => openLead(c.leadId)}>{lead?.name || c.name}</Lnk>
              <small className="text-muted ms-2">{fmtPhone(c.phone)}</small>
            </div>
          </div>
          <div className="d-flex align-items-center gap-2 flex-shrink-0">
            <span className="badge badge-soft-primary fw-semibold">{fmt(sec)}</span>
            {c.status === 'calling' && (
              <button type="button" className="btn btn-danger btn-sm" onClick={() => crm.endCall?.()}>
                End Call
              </button>
            )}
            <button type="button" className="btn btn-sm btn-outline-light border-0 p-1" onClick={() => crm.clearCall?.()} aria-label="Close">
              <i className="ti ti-x" />
            </button>
          </div>
        </div>
        {c.status === 'ended' && (
          <div className="mt-2">
            <textarea
              className="form-control mb-2"
              rows={2}
              placeholder="Write what was discussed on this call…"
              value={note}
              onChange={e => { setNote(e.target.value); setErr(''); }}
              autoFocus
            />
            <div className="d-flex align-items-center justify-content-between gap-2 flex-wrap">
              {open ? (
                <div className="d-flex align-items-center gap-2">
                  <small className="text-muted">Follow-up:</small>
                  <input className="form-control form-control-sm" style={{ width: 'auto' }} type="date" min={day()} value={follow} onChange={e => setFollow(e.target.value)} />
                </div>
              ) : <span />}
              <button type="button" className="btn btn-primary btn-sm" onClick={save}>
                <i className="ti ti-check me-1" />Save Note
              </button>
            </div>
            {err && <small className="text-danger d-block mt-1 fw-medium">{err}</small>}
          </div>
        )}
      </div>
    </div>
  );
}

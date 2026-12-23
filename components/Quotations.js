'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { crmCache } from '../lib/waCache';
import { inr } from '../lib/store';
import { useDebounce, usePagination } from '../lib/hooks';
import { downloadQuotationPdf, paginateQuotationBlocks } from '../lib/quotation-pdf';
import { playNote } from '../lib/sound';
import { toast } from '../lib/toast';
import { Badge, Btn, DataTable, Empty, Lnk, PageHead, PageSkeleton, PaginationBar, Pri, Td, Tr } from './ui';
import QuotationSendModal from './QuotationSendModal';
import QuotationEditor, { QuotationToolbar } from './QuotationEditor';

const DEFAULT_HTML = `<h1><b>SOFTWARE DEVELOPMENT QUOTATION</b></h1><p>Paste or write...</p>`;

function StarChainVectorLogo({ size = 1 }) {
  return <img src="/quotation-logo.png" alt="StarChain Labs" style={{ height: Math.round(72 * size), width: 'auto', display: 'block' }} />;
}

function LetterheadPageShell({ children, pageNum, totalPages }) {
  return (
    <div
      className="mx-auto bg-white shadow position-relative"
      style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: '100%', maxWidth: 820, height: 1080, minHeight: 1080, borderRadius: 4, overflow: 'hidden', border: '1px solid #cbd5e1' }}
    >
      {/* Top StarChain Labs Letterhead Header (1:1 match to reference PDF) */}
      <div className="position-relative" style={{ width: '100%', padding: '30px 52px 10px', flexShrink: 0 }}>
        <svg viewBox="0 0 820 84" preserveAspectRatio="none" style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: 84, pointerEvents: 'none' }}>
          <defs>
            <linearGradient id="topBarG" x1="0" y1="0" x2="820" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#2e1065" />
              <stop offset="45%" stopColor="#3b1d8a" />
              <stop offset="78%" stopColor="#2563eb" />
              <stop offset="100%" stopColor="#38bdf8" />
            </linearGradient>
          </defs>
          <polygon points="0,0 820,0 820,20 554,20 538,35 344,35 328,8 0,8" fill="url(#topBarG)" />
          <polyline points="354,43 582,43 598,28 738,28" fill="none" stroke="#3b5bdb" strokeWidth="1.25" />
          <polyline points="396,53 628,53 644,38 712,38" fill="none" stroke="#3b5bdb" strokeWidth="1.25" />
          <circle cx="738" cy="28" r="3.4" fill="#2563eb" />
          <circle cx="712" cy="38" r="3.4" fill="#2563eb" />
          {[0, 1, 2, 3, 4, 5].map(r => [0, 1, 2].map(c => (
            <circle key={`tr-${r}-${c}`} cx={768 + c * 11} cy={30 + r * 8.5} r="1.4" fill="#c7d2fe" />
          )))}
        </svg>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', position: 'relative', zIndex: 1 }}>
          <StarChainVectorLogo size={1.1} />
        </div>
      </div>

      {/* Left dot grid */}
      <svg width="34" height="66" viewBox="0 0 34 66" style={{ position: 'absolute', top: 140, left: 18, pointerEvents: 'none' }}>
        {[0, 1, 2, 3, 4, 5].map(r => [0, 1, 2].map(c => (
          <circle key={`ld-${r}-${c}`} cx={5 + c * 10} cy={6 + r * 10} r="1.5" fill="#cbd5e1" />
        )))}
      </svg>

      {/* Right-side diagonal blue-purple ribbon */}
      <svg viewBox="0 0 180 720" preserveAspectRatio="none" style={{ position: 'absolute', top: 320, right: 0, bottom: 0, width: 150, height: 'calc(100% - 320px)', pointerEvents: 'none' }}>
        <defs>
          <linearGradient id="sideRibG" x1="0" y1="0" x2="0" y2="720" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1d6ff2" />
            <stop offset="55%" stopColor="#3b35b8" />
            <stop offset="100%" stopColor="#4b239b" />
          </linearGradient>
        </defs>
        <polygon points="180,0 180,720 12,720 122,475 152,445 152,90" fill="url(#sideRibG)" />
        <polyline points="154,110 154,442 126,472 18,708" fill="none" stroke="#dbeafe" strokeWidth="1.5" opacity="0.85" />
      </svg>

      {/* Faint center StarChain logo-style sharp tilted star watermark */}
      <svg width="390" height="390" viewBox="0 0 200 200" fill="none" style={{ position: 'absolute', top: '54%', left: '68%', transform: 'translate(-50%,-50%) rotate(12deg)', opacity: 0.055, pointerEvents: 'none', userSelect: 'none' }} aria-hidden="true">
        <polygon points="100,8 122,72 192,72 135,112 157,178 100,136 43,178 65,112 8,72 78,72" stroke="#4f46e5" strokeWidth="14" strokeLinejoin="miter" fill="none" />
      </svg>

      {children}

      {/* Bottom StarChain Labs Letterhead Footer (1:1 match to reference PDF) */}
      <div className="position-relative" style={{ width: '100%', padding: '0 32px 34px', flexShrink: 0, zIndex: 1 }}>
        <div className="bg-white border shadow-sm" style={{ borderRadius: 22, padding: '10px 18px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, fontSize: 10, color: '#334155' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, maxWidth: 215 }}>
            <span className="rounded-circle d-inline-flex align-items-center justify-content-center" style={{ width: 28, height: 28, minWidth: 28, minHeight: 28, flexShrink: 0, background: 'linear-gradient(135deg,#3b1d8a,#2563eb)' }}><i className="ti ti-map-pin" style={{ color: '#ffffff', fontSize: 14 }} /></span>
            <span style={{ lineHeight: 1.25 }}>Akriti Eco Business Park,<br />2nd Floor, S-17, Bhopal, Madhya Pradesh<br />Landmark: Near Apollo Sage Hospital</span>
          </div>
          <div style={{ width: 1, height: 28, background: '#94a3b8', flexShrink: 0 }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, whiteSpace: 'nowrap' }}>
            <span className="rounded-circle d-inline-flex align-items-center justify-content-center" style={{ width: 28, height: 28, minWidth: 28, minHeight: 28, flexShrink: 0, background: 'linear-gradient(135deg,#3b1d8a,#2563eb)' }}><i className="ti ti-phone" style={{ color: '#ffffff', fontSize: 14 }} /></span>
            <span>+91 7974653513</span>
          </div>
          <div style={{ width: 1, height: 28, background: '#94a3b8', flexShrink: 0 }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, whiteSpace: 'nowrap' }}>
            <span className="rounded-circle d-inline-flex align-items-center justify-content-center" style={{ width: 28, height: 28, minWidth: 28, minHeight: 28, flexShrink: 0, background: 'linear-gradient(135deg,#3b1d8a,#2563eb)' }}><i className="ti ti-mail" style={{ color: '#ffffff', fontSize: 14 }} /></span>
            <span>info@starchainlabs.com</span>
          </div>
          <div style={{ width: 1, height: 28, background: '#94a3b8', flexShrink: 0 }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, whiteSpace: 'nowrap' }}>
            <span className="rounded-circle d-inline-flex align-items-center justify-content-center" style={{ width: 28, height: 28, minWidth: 28, minHeight: 28, flexShrink: 0, background: 'linear-gradient(135deg,#3b1d8a,#2563eb)' }}><i className="ti ti-world" style={{ color: '#ffffff', fontSize: 14 }} /></span>
            <span>www.starchainlabs.com</span>
          </div>
        </div>
        <svg viewBox="0 0 820 22" preserveAspectRatio="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, width: '100%', height: 22, pointerEvents: 'none' }}>
          <defs>
            <linearGradient id="botBarG" x1="0" y1="0" x2="820" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#3d1e8d" />
              <stop offset="62%" stopColor="#2563eb" />
              <stop offset="100%" stopColor="#43259c" />
            </linearGradient>
          </defs>
          <polygon points="0,4 585,4 605,0 820,0 820,22 0,22" fill="url(#botBarG)" />
          {[0, 1, 2].map(r => [0, 1, 2, 3, 4, 5, 6, 7, 8].map(c => (
            <circle key={`bd-${r}-${c}`} cx={24 + c * 9} cy={9 + r * 5} r="1.1" fill="#a5b4fc" opacity="0.65" />
          )))}
        </svg>
      </div>
    </div>
  );
}

function SearchableLeadSelect({ leads, value, onChange }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const wrapRef = useRef(null);
  const inputRef = useRef(null);
  const selected = leads.find((l) => l.id === value);

  useEffect(() => {
    if (!open) return;
    setTimeout(() => inputRef.current?.focus(), 20);
    const onDoc = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return leads.slice(0, 80);
    return leads.filter((l) =>
      `${l.name || ''} ${l.phone || ''} ${l.email || ''}`.toLowerCase().includes(q)
    ).slice(0, 80);
  }, [leads, search]);

  return (
    <div ref={wrapRef} className="position-relative">
      <button
        type="button"
        className="form-control form-control-sm d-flex align-items-center justify-content-between text-start bg-white"
        style={{ minHeight: 32, cursor: 'pointer' }}
        onClick={() => setOpen((o) => !o)}
      >
        <span className={`text-truncate ${selected ? 'fw-semibold text-dark' : 'text-muted'}`}>
          {selected ? `${selected.name}${selected.phone ? ` (${selected.phone})` : ''}` : '— Choose Lead —'}
        </span>
        <span className="d-inline-flex align-items-center gap-1 ms-2 flex-shrink-0">
          {selected && (
            <i
              className="ti ti-x text-muted"
              title="Clear selection"
              onClick={(e) => { e.stopPropagation(); onChange(''); setOpen(false); }}
            />
          )}
          <i className={`ti ti-chevron-${open ? 'up' : 'down'} text-muted`} />
        </span>
      </button>

      {open && (
        <div
          className="position-absolute start-0 end-0 mt-1 bg-white border rounded-3 shadow-lg"
          style={{ zIndex: 1060, overflow: 'hidden' }}
        >
          <div className="p-2 border-bottom bg-light">
            <div className="input-group input-group-sm">
              <span className="input-group-text bg-white border-end-0"><i className="ti ti-search text-muted" /></span>
              <input
                ref={inputRef}
                type="text"
                className="form-control border-start-0"
                placeholder="Search lead by name, phone, email..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button type="button" className="btn btn-outline-secondary" onClick={() => setSearch('')}>
                  <i className="ti ti-x" />
                </button>
              )}
            </div>
          </div>
          <div style={{ maxHeight: 250, overflowY: 'auto' }}>
            {!filtered.length ? (
              <div className="p-3 text-center text-muted small">No matching leads found</div>
            ) : filtered.map((l) => {
              const active = l.id === value;
              return (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => { onChange(l.id); setOpen(false); setSearch(''); }}
                  className={`w-100 text-start border-0 px-3 py-2 d-flex align-items-center justify-content-between ${active ? 'bg-primary text-white' : 'bg-white text-dark'}`}
                  style={{ cursor: 'pointer', borderBottom: '1px solid #f1f5f9' }}
                >
                  <div className="text-truncate pe-2">
                    <div className="small fw-semibold text-truncate">{l.name || 'Unnamed Lead'}</div>
                    <div className={`text-truncate ${active ? 'text-white-50' : 'text-muted'}`} style={{ fontSize: 11 }}>
                      {[l.phone, l.email].filter(Boolean).join(' • ') || 'No contact info'}
                    </div>
                  </div>
                  {active && <i className="ti ti-check flex-shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function LetterheadSheet({ html, plainText, onEditorChange, onEditorReady, previewMode, title, amount, leadName }) {
  const [editPages, setEditPages] = useState(1);

  if (previewMode) {
    const pages = paginateQuotationBlocks({ title, amount, leadName, html, plainText });
    return (
      <div className="p-2 p-md-4 rounded-3" style={{ background: '#1e293b', display: 'flex', flexDirection: 'column', gap: 20 }}>
        {pages.map((blocks, pi) => (
          <LetterheadPageShell key={pi} pageNum={pi + 1} totalPages={pages.length}>
            <div className="position-relative" style={{ flex: '1 1 auto', width: '100%', padding: '10px 54px 32px', fontFamily: "'Helvetica Neue',Helvetica,Arial,sans-serif", fontSize: 13, lineHeight: 1.48, color: '#222222', zIndex: 1 }}>
              {pi === 0 && title && <h1 className="fw-bold mb-1" style={{ color: '#5c4d9a', fontSize: 23 }}>{title}</h1>}
              {pi === 0 && (leadName || Number(amount) > 0) && (
                <div className="small fw-semibold mb-3" style={{ color: '#475569' }}>
                  {[leadName ? `Prepared For: ${leadName}` : '', Number(amount) > 0 ? `Quotation Value: ₹${Number(amount).toLocaleString('en-IN')}` : ''].filter(Boolean).join('  |  ')}
                </div>
              )}
              {blocks.map((b, bi) => {
                if (b.kind === 'h1') return <h2 key={bi} className="fw-bold mt-3 mb-2" style={{ color: '#5c4d9a', fontSize: 18 }}>{b.text}</h2>;
                if (b.kind === 'h2') return <h3 key={bi} className="fw-bold mt-2 mb-1" style={{ color: '#222222', fontSize: 14 }}>{b.text}</h3>;
                if (b.kind === 'li') return <div key={bi} className="d-flex gap-2 ps-2 mb-1"><span>•</span><span>{b.text}</span></div>;
                if (b.kind === 'oli') return <div key={bi} className="d-flex gap-2 ps-2 mb-1"><span>{b.num || 1}.</span><span>{b.text}</span></div>;
                if (b.kind === 'row') return <div key={bi} className={`d-grid gap-2 py-1 ${b.isHeader ? 'fw-bold border-bottom' : ''}`} style={{ gridTemplateColumns: `repeat(${Math.max(1, b.cells.length)}, minmax(0, 1fr))` }}>{b.cells.map((c, ci) => <span key={ci}>{c}</span>)}</div>;
                return <p key={bi} className="mb-2">{b.text}</p>;
              })}
            </div>
          </LetterheadPageShell>
        ))}
      </div>
    );
  }

  return (
    <div className="p-2 p-md-4 rounded-3" style={{ background: '#1e293b', overflowX: 'auto' }}>
      <div className="mx-auto position-relative" style={{ maxWidth: 820, width: '100%' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {Array.from({ length: editPages }, (_, pi) => (
            <LetterheadPageShell key={pi} pageNum={pi + 1} totalPages={editPages}>
              <div style={{ flex: '1 1 auto' }} />
            </LetterheadPageShell>
          ))}
        </div>
        <div style={{ position: 'absolute', top: 124, left: 54, right: 54, zIndex: 2 }}>
          <QuotationEditor value={html} onChange={onEditorChange} onReady={onEditorReady} onPageCount={setEditPages} hideToolbar />
        </div>
      </div>
    </div>
  );
}

export default function Quotations({ crm, openLead, initialLeadId = '', onConsumedLead }) {
  const { data, isPending, refetch } = useQuery({
    queryKey: ['quotations'],
    queryFn: () => crm.api('/quotations'),
  }, crmCache);
  const quotations = Array.isArray(data?.quotations) ? data.quotations : [];

  const [mode, setMode] = useState(initialLeadId ? 'edit' : 'list');
  const [editId, setEditId] = useState('');
  const [leadId, setLeadId] = useState(initialLeadId || '');
  const [title, setTitle] = useState('Software Development Quotation');
  const [amount, setAmount] = useState('');
  const [html, setHtml] = useState(DEFAULT_HTML);
  const [plainText, setPlainText] = useState('');
  const [busy, setBusy] = useState('');
  const [edInstance, setEdInstance] = useState(null);
  const [previewMode, setPreviewMode] = useState(false);
  const [sendModal, setSendModal] = useState(null);
  const [q, setQ] = useState('');
  const [stFlt, setStFlt] = useState('');
  const dq = useDebounce(q, 200);

  useEffect(() => {
    if (initialLeadId) {
      setEditId('');
      setLeadId(initialLeadId);
      setTitle('Software Development Quotation');
      setAmount('');
      setHtml(DEFAULT_HTML);
      setMode('edit');
      onConsumedLead?.();
    }
  }, [initialLeadId]);

  const leads = crm.leads || [];
  const selectedLead = useMemo(() => leads.find((l) => l.id === leadId) || null, [leads, leadId]);

  const filtered = useMemo(() => {
    const s = dq.trim().toLowerCase();
    return quotations.filter((x) => {
      if (stFlt && x.status !== stFlt) return false;
      if (!s) return true;
      const hay = `${x.title} ${x.lead?.name || x.leadName || ''} ${x.amount || ''}`.toLowerCase();
      return hay.includes(s);
    });
  }, [quotations, dq, stFlt]);

  const pg = usePagination(filtered, 15);

  const openNew = (preLeadId = '') => {
    setEditId('');
    setLeadId(preLeadId);
    setTitle('Software Development Quotation');
    setAmount('');
    setHtml(DEFAULT_HTML);
    setMode('edit');
  };

  const openExisting = (item) => {
    setEditId(item.id);
    setLeadId(item.leadId || '');
    setTitle(item.title || 'Quotation');
    setAmount(item.amount ? String(item.amount) : '');
    setHtml(item.html || DEFAULT_HTML);
    setMode('edit');
  };

  const curHtml = () => html;
  const curText = () => plainText || html.replace(/<[^>]+>/g, ' ').trim();

  const saveOrSend = async (action, channel = '') => {
    const contentHtml = curHtml();
    const contentText = curText();
    if (!contentText.trim()) return toast.error('Quotation content cannot be empty');
    if (action === 'send' && !leadId) return toast.error('Please select a Lead to send the quotation');
    if (!amount || Number(amount) <= 0) {
      const entered = window.prompt('Enter Quotation Value / Amount (INR):', amount || '');
      if (entered === null) return;
      const num = Math.round(Number(String(entered).replace(/[^0-9.]/g, '')) || 0);
      if (num <= 0) return toast.error('Please enter a valid Quotation Amount');
      setAmount(String(num));
    }
    const finalAmt = Math.round(Number(amount) || 0);
    setBusy(action + channel);
    try {
      const r = await crm.api('/quotations', {
        method: 'POST',
        body: {
          action,
          id: editId || undefined,
          leadId,
          title: title.trim() || 'Software Development Quotation',
          amount: finalAmt,
          html: contentHtml,
          plainText: contentText,
          ...(channel ? { channel } : {}),
        },
      });
      if (r.quotation?.id) setEditId(r.quotation.id);
      playNote();
      if (action === 'save') {
        toast.success('Quotation saved!');
      } else {
        const via = [r.waSent ? 'WhatsApp' : '', r.emailed ? `Email (${r.emailedTo})` : ''].filter(Boolean).join(' & ');
        toast.success(`Quotation PDF sent via ${via}!`);
        if (r.warnings?.length) toast.error(r.warnings.join(' | '));
      }
      await refetch();
      crm.refresh?.();
    } catch (e) {
      toast.error(e.msg || 'Failed');
    }
    setBusy('');
  };

  const aiFormat = async () => {
    const contentText = curText() || curHtml();
    if (!contentText.trim()) return toast.error('Paste some quotation text first');
    setBusy('aifmt');
    try {
      const r = await crm.api('/quotations', { method: 'POST', body: { action: 'ai_format', plainText: contentText } });
      if (r.html) {
        setHtml(r.html);
        toast.success('AI formatted cleanly for A4 pages!');
      }
    } catch (e) { toast.error(e.msg || 'AI format failed'); }
    setBusy('');
  };

  const openComposeModal = () => {
    const contentHtml = curHtml();
    const contentText = curText();
    if (!contentText.trim()) return toast.error('Quotation content cannot be empty');
    if (!leadId || !selectedLead) return toast.error('Please select a Lead to send the quotation');
    let finalAmt = Math.round(Number(amount) || 0);
    if (finalAmt <= 0) {
      const entered = window.prompt('Enter Quotation Value / Amount (INR):', amount || '');
      if (entered === null) return;
      finalAmt = Math.round(Number(String(entered).replace(/[^0-9.]/g, '')) || 0);
      if (finalAmt <= 0) return toast.error('Please enter a valid Quotation Amount');
      setAmount(String(finalAmt));
    }
    setSendModal({
      quotation: { id: editId || undefined, leadId, title: title.trim() || 'Software Development Quotation', amount: finalAmt, html: contentHtml, plainText: contentText },
      lead: selectedLead,
    });
  };
  const delQuotation = async (item) => {
    if (!window.confirm(`Delete quotation "${item.title}"?`)) return;
    try {
      await crm.api('/quotations', { method: 'POST', body: { action: 'delete', id: item.id } });
      toast.success('Quotation deleted');
      await refetch();
    } catch (e) {
      toast.error(e.msg || 'Delete failed');
    }
  };

  if (mode === 'edit') {
    return (
      <>
        <PageHead title={editId ? 'Edit Quotation' : 'New Quotation'}>
          <Btn i="arrow-left" onClick={() => setMode('list')}>All Quotations</Btn>
          <Btn i="download" onClick={() => downloadQuotationPdf({ title, amount: Number(amount) || 0, leadName: selectedLead?.name || '', html: curHtml(), plainText: curText() })}>Download PDF</Btn>
          <Btn i="device-floppy" disabled={!!busy} onClick={() => saveOrSend('save')}>{busy === 'save' ? 'Saving…' : 'Save Draft'}</Btn>
          <Pri i="send" disabled={!!busy} onClick={openComposeModal}>Send (Gmail + WhatsApp)</Pri>
        </PageHead>

        <div className="card mb-3">
          <div className="card-body p-3">
            <div className="row g-2 align-items-end mb-2">
              <div className="col-12 col-md-4">
                <label className="form-label small fw-semibold mb-1">Select Lead *</label>
                <SearchableLeadSelect leads={leads} value={leadId} onChange={setLeadId} />
              </div>
              <div className="col-12 col-md-5">
                <label className="form-label small fw-semibold mb-1">Quotation Title</label>
                <input className="form-control form-control-sm" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. AI Crypto Wallet Development Quotation" />
              </div>
              <div className="col-12 col-md-3">
                <label className="form-label small fw-semibold mb-1">Quotation Value (₹) *</label>
                <input type="number" min={0} className="form-control form-control-sm" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 250000" />
              </div>
            </div>

            <div className="d-flex align-items-center gap-2 flex-wrap pt-2 border-top">
              <button type="button" className="btn btn-sm btn-outline-primary py-0 px-2" disabled={!!busy} onClick={aiFormat} title="Clean & structure pasted text with AI for A4 pages"><i className="ti ti-sparkles me-1" />{busy === 'aifmt' ? 'Formatting…' : 'AI Format'}</button>
              <button type="button" className={`btn btn-sm py-0 px-2 ${previewMode ? 'btn-primary' : 'btn-outline-secondary'}`} onClick={() => setPreviewMode(p => !p)}>
                {previewMode ? 'Back to Edit' : `Page-by-Page Preview (${paginateQuotationBlocks({ title, amount: Number(amount) || 0, leadName: selectedLead?.name || '', html, plainText }).length} Pages)`}
              </button>
            </div>
            {!previewMode && <QuotationToolbar editor={edInstance} />}
          </div>
        </div>

        <LetterheadSheet
          html={html}
          plainText={plainText}
          onEditorChange={(h, t) => { setHtml(h); setPlainText(t); }}
          onEditorReady={setEdInstance}
          previewMode={previewMode}
          title={title}
          amount={amount}
          leadName={selectedLead?.name || ''}
        />
        {sendModal && (
          <QuotationSendModal
            quotation={sendModal.quotation}
            lead={sendModal.lead}
            crm={crm}
            onSent={async (r) => {
              if (r?.quotation?.id) setEditId(r.quotation.id);
              await refetch();
              crm.refresh?.();
            }}
            onClose={() => setSendModal(null)}
          />
        )}
      </>
    );
  }

  return (
    <>
      <PageHead title="Quotations" count={filtered.length}>
        <Pri i="plus" onClick={() => openNew('')}>New Quotation</Pri>
      </PageHead>

      <div className="card mb-3">
        <div className="card-body p-3 d-flex flex-wrap align-items-center gap-2">
          <input className="form-control form-control-sm" style={{ maxWidth: 280 }} placeholder="Search by lead, title or amount…" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="form-select form-select-sm" style={{ maxWidth: 160 }} value={stFlt} onChange={(e) => setStFlt(e.target.value)}>
            <option value="">All Status</option>
            <option value="Sent">Sent</option>
            <option value="Draft">Draft</option>
          </select>
        </div>
      </div>

      {isPending && !quotations.length ? <PageSkeleton /> : (
        <div className="card mb-0">
          <div className="card-body p-0">
            {!filtered.length ? <Empty t="No quotations yet. Click New Quotation to create & send one!" /> : (
              <>
                <DataTable head={['Lead', 'Quotation Title', 'Value (₹)', 'Status / Sent Via', 'Date', 'Action']}>
                  {pg.pagedItems.map((item) => (
                    <Tr key={item.id} onClick={() => openExisting(item)}>
                      <Td>
                        {item.leadId ? (
                          <Lnk onClick={() => openLead?.(item.leadId)}>{item.lead?.name || item.leadName || '?'}</Lnk>
                        ) : <span className="text-muted">No Lead</span>}
                      </Td>
                      <Td><b>{item.title}</b></Td>
                      <Td><b className="text-primary">{item.amount > 0 ? inr(item.amount) : '-'}</b></Td>
                      <Td>
                        <Badge s={item.status} />
                        {Array.isArray(item.sentVia) && item.sentVia.length > 0 && (
                          <small className="d-block text-muted">{item.sentVia.join(' · ')}</small>
                        )}
                      </Td>
                      <Td>{new Date(item.sentAt || item.updatedAt || item.createdAt).toLocaleString('en-IN')}</Td>
                      <Td>
                        <div className="d-flex gap-1 flex-wrap" onClick={(e) => e.stopPropagation()}>
                          <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => openExisting(item)} title="Open in Editor"><i className="ti ti-edit me-1" />Edit</button>
                          {item.leadId && (
                            <button type="button" className="btn btn-sm btn-outline-success" onClick={() => setSendModal({ quotation: item, lead: item.lead || leads.find(l => l.id === item.leadId) })} title="Send via Gmail & WhatsApp"><i className="ti ti-send" /></button>
                          )}
                          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => downloadQuotationPdf({ title: item.title, amount: item.amount, leadName: item.lead?.name || item.leadName || '', html: item.html, plainText: item.plainText })} title="Download PDF"><i className="ti ti-download" /></button>
                          {item.driveUrl && <a href={item.driveUrl} target="_blank" rel="noopener noreferrer" className="btn btn-sm btn-outline-info" title="Open in Google Drive"><i className="ti ti-brand-google-drive" /></a>}
                          <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => delQuotation(item)} title="Delete"><i className="ti ti-trash" /></button>
                        </div>
                      </Td>
                    </Tr>
                  ))}
                </DataTable>
                <PaginationBar page={pg.page} totalPages={pg.totalPages} total={pg.total} pageSize={pg.pageSize} onPage={pg.setPage} onPageSize={pg.setPageSize} />
              </>
            )}
          </div>
        </div>
      )}
      {sendModal && (
        <QuotationSendModal
          quotation={sendModal.quotation}
          lead={sendModal.lead}
          crm={crm}
          onSent={async () => { await refetch(); crm.refresh?.(); }}
          onClose={() => setSendModal(null)}
        />
      )}
    </>
  );
}

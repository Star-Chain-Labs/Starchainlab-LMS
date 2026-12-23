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

const DEFAULT_HTML = `<h2><b>SOFTWARE DEVELOPMENT QUOTATION</b></h2><p>Paste your quotation from ChatGPT or start typing here...</p>`;

function LetterheadPageShell({ children, pageNum, totalPages }) {
  return (
    <div
      className="mx-auto bg-white shadow position-relative"
      style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', maxWidth: 820, minHeight: 1060, borderRadius: 6, overflow: 'hidden', border: '1px solid #cbd5e1' }}
    >
      {/* Top StarChain Labs Letterhead Header */}
      <div className="position-relative" style={{ width: '100%', padding: '24px 48px 12px', flexShrink: 0 }}>
        <svg viewBox="0 0 800 64" preserveAspectRatio="none" style={{ position: 'absolute', top: 0, right: 0, width: '100%', height: 64, pointerEvents: 'none' }}>
          <polygon points="270,0 800,0 800,30" fill="#2563eb" />
          <polygon points="480,0 800,0 800,56" fill="#4f46e5" />
          <line x1="310" y1="26" x2="555" y2="26" stroke="#93c5fd" strokeWidth="1.2" />
          <line x1="360" y1="38" x2="610" y2="38" stroke="#93c5fd" strokeWidth="1.2" />
          <circle cx="555" cy="26" r="3" fill="#3b82f6" />
          <circle cx="610" cy="38" r="3" fill="#3b82f6" />
        </svg>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'relative', zIndex: 1 }}>
          <img src="/logo.png" alt="StarChain Labs" style={{ height: 56, width: 'auto' }} />
          {totalPages > 0 && <span className="badge badge-soft-secondary">Page {pageNum} / {totalPages}</span>}
        </div>
      </div>

      {/* Right-side geometric ribbon + subtle watermark */}
      <div style={{ position: 'absolute', top: 130, right: 0, bottom: 96, width: 16, background: 'linear-gradient(180deg,#2563eb,#4f46e5)', clipPath: 'polygon(100% 0, 100% 100%, 0 92%, 35% 8%)', pointerEvents: 'none', opacity: 0.92 }} />
      <img
        src="/logo.png"
        alt=""
        aria-hidden="true"
        style={{ position: 'absolute', top: '46%', left: '52%', transform: 'translate(-50%,-50%)', width: 340, opacity: 0.045, pointerEvents: 'none', userSelect: 'none' }}
      />

      {children}

      {/* Bottom StarChain Labs Letterhead Footer */}
      <div className="position-relative" style={{ width: '100%', padding: '0 36px 28px', flexShrink: 0, zIndex: 1 }}>
        <div className="bg-white border rounded-3 shadow-sm px-3 py-2" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, fontSize: 11, color: '#334155' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, maxWidth: 250 }}>
            <span className="badge rounded-circle text-white p-1" style={{ background: '#4f46e5' }}><i className="ti ti-map-pin" /></span>
            <span>Akriti Eco Business Park, 2nd Floor, S-17, Bhopal, MP · Near Apollo Sage Hospital</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}><i className="ti ti-phone" style={{ color: '#4f46e5' }} /><span>+91 7974653513</span></div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}><i className="ti ti-mail" style={{ color: '#4f46e5' }} /><span>info@starchainlabs.com</span></div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}><i className="ti ti-world" style={{ color: '#4f46e5' }} /><span>www.starchainlabs.com</span></div>
        </div>
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 14, background: 'linear-gradient(90deg,#4338ca 0%,#4338ca 34%,#1e1b4b 34%,#1e1b4b 100%)' }} />
      </div>
    </div>
  );
}

function LetterheadSheet({ editorRef, initialHtml, onInput, previewMode, title, amount, leadName, html }) {
  useEffect(() => {
    if (!previewMode && editorRef.current && editorRef.current.innerHTML !== initialHtml) {
      editorRef.current.innerHTML = initialHtml || DEFAULT_HTML;
    }
  }, [initialHtml, previewMode]);

  if (previewMode) {
    const pages = paginateQuotationBlocks({ title, amount, leadName, html, plainText: '' });
    return (
      <div className="p-2 p-md-4 rounded-3 d-flex flex-column gap-4" style={{ background: '#e2e8f0' }}>
        {pages.map((blocks, pi) => (
          <LetterheadPageShell key={pi} pageNum={pi + 1} totalPages={pages.length}>
            <div className="position-relative" style={{ flex: '1 1 auto', width: '100%', padding: '10px 54px 32px', fontSize: 14.5, lineHeight: 1.65, color: '#1e293b', zIndex: 1 }}>
              {pi === 0 && title && <h3 className="fw-bold mb-1" style={{ color: '#584caf' }}>{title}</h3>}
              {pi === 0 && (leadName || Number(amount) > 0) && (
                <div className="small fw-semibold text-muted mb-3">
                  {[leadName ? `Prepared For: ${leadName}` : '', Number(amount) > 0 ? `Quotation Value: ₹${Number(amount).toLocaleString('en-IN')}` : ''].filter(Boolean).join('  |  ')}
                </div>
              )}
              {blocks.map((b, bi) => {
                if (b.kind === 'h1') return <h4 key={bi} className="fw-bold mt-3 mb-2" style={{ color: '#584caf' }}>{b.text}</h4>;
                if (b.kind === 'h2') return <h5 key={bi} className="fw-bold mt-2 mb-1">{b.text}</h5>;
                if (b.kind === 'li') return <div key={bi} className="d-flex gap-2 ps-2 mb-1"><span>•</span><span>{b.text}</span></div>;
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
    <div className="p-2 p-md-4 rounded-3" style={{ background: '#e2e8f0' }}>
      <LetterheadPageShell pageNum={1} totalPages={0}>
        {/* Middle Clean Writing / Paste Area (Google Docs Style) */}
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onInput={onInput}
          className="position-relative"
          style={{
            flex: '1 1 auto',
            width: '100%',
            padding: '10px 54px 32px',
            outline: 'none',
            fontSize: 15,
            lineHeight: 1.65,
            color: '#1e293b',
            zIndex: 1,
            wordBreak: 'break-word',
          }}
        />
      </LetterheadPageShell>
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
  const [busy, setBusy] = useState('');
  const [previewMode, setPreviewMode] = useState(false);
  const [sendModal, setSendModal] = useState(null);
  const [q, setQ] = useState('');
  const [stFlt, setStFlt] = useState('');
  const dq = useDebounce(q, 200);
  const editorRef = useRef(null);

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

  const curHtml = () => editorRef.current?.innerHTML ?? html;
  const curText = () => editorRef.current?.innerText || '';
  const exec = (cmd, val = null) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, val);
  };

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
        if (editorRef.current) editorRef.current.innerHTML = r.html;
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
                <select className="form-select form-select-sm" value={leadId} onChange={(e) => setLeadId(e.target.value)}>
                  <option value="">— Choose Lead —</option>
                  {leads.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.phone})</option>)}
                </select>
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

            <div className="d-flex align-items-center gap-1 flex-wrap pt-2 border-top">
              <button type="button" className="btn btn-sm btn-outline-secondary py-0 px-2 fw-bold" onClick={() => exec('bold')} title="Bold">B</button>
              <button type="button" className="btn btn-sm btn-outline-secondary py-0 px-2 fst-italic" onClick={() => exec('italic')} title="Italic">I</button>
              <button type="button" className="btn btn-sm btn-outline-secondary py-0 px-2" onClick={() => exec('formatBlock', 'H1')} title="Heading 1">H1</button>
              <button type="button" className="btn btn-sm btn-outline-secondary py-0 px-2" onClick={() => exec('formatBlock', 'H2')} title="Heading 2">H2</button>
              <button type="button" className="btn btn-sm btn-outline-secondary py-0 px-2" onClick={() => exec('formatBlock', 'P')} title="Paragraph">P</button>
              <button type="button" className="btn btn-sm btn-outline-secondary py-0 px-2" onClick={() => exec('insertUnorderedList')} title="Bullet List">• List</button>
              <button type="button" className="btn btn-sm btn-outline-secondary py-0 px-2" onClick={() => exec('insertOrderedList')} title="Numbered List">1. List</button>
              <button type="button" className="btn btn-sm btn-outline-secondary py-0 px-2" onClick={() => exec('removeFormat')} title="Clear Formatting">Clear</button>
              <button type="button" className="btn btn-sm btn-outline-primary py-0 px-2 ms-1" disabled={!!busy} onClick={aiFormat} title="Clean & structure pasted text with AI for A4 pages"><i className="ti ti-sparkles me-1" />{busy === 'aifmt' ? 'Formatting…' : 'AI Format'}</button>
              <button type="button" className={`btn btn-sm py-0 px-2 ${previewMode ? 'btn-primary' : 'btn-outline-secondary'}`} onClick={() => { if (!previewMode) setHtml(curHtml()); setPreviewMode(p => !p); }}>
                {previewMode ? 'Back to Edit' : `Page Preview (${paginateQuotationBlocks({ title, amount: Number(amount) || 0, leadName: selectedLead?.name || '', html }).length}p)`}
              </button>
              <small className="text-muted ms-auto">Tip: ChatGPT se copy karke seedha niche paste karein — PDF automatic pages me split hoga.</small>
            </div>
          </div>
        </div>

        <LetterheadSheet editorRef={editorRef} initialHtml={html} onInput={() => setHtml(curHtml())} previewMode={previewMode} title={title} amount={amount} leadName={selectedLead?.name || ''} html={html} />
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

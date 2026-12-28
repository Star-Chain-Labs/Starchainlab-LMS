"use client";
import { useCallback, useEffect, useState } from "react";
import { csv, USE_API, toDialogue } from "../lib/store";
import { startCrmDrag, clearCrmDrag } from "../lib/drag";
import { playSync } from "../lib/sound";
import { toast } from "../lib/toast";
import {
  Empty,
  Modal,
  PageHead,
  Btn,
  Pri,
  DataTable,
  Tr,
  Td,
  Lnk,
  Field,
} from "./ui";
import { ActModal, SarvamCallModal } from "./Modals";
import AiVoiceMonitor from "./AiVoiceMonitor";
export default function Calls({ crm, openLead }) {
  const [am, setAm] = useState(false),
    [tm, setTm] = useState(false),
    [va, setVa] = useState(false),
    [bz, setBz] = useState(false),
    [tbz, setTbz] = useState(""),
    [calls, setCalls] = useState([]),
    [view, setView] = useState(null),
    [tick, setTick] = useState(0);
  const [upFile, setUpFile] = useState(null),
    [upLead, setUpLead] = useState(""),
    [upMode, setUpMode] = useState("transcribe"),
    [upLang, setUpLang] = useState("unknown"),
    [upRes, setUpRes] = useState(null),
    [upBz, setUpBz] = useState(false);
  const rows = crm.acts
      .filter((a) => a.type === "call")
      .sort((a, b) => (a.at < b.at ? 1 : -1)),
    nm = (id) => crm.leads.find((l) => l.id === id)?.name || "?";
  const ldCalls = useCallback(async () => {
    if (!USE_API) return;
    try {
      const r = await crm.api("/calls");
      setCalls(r.calls || []);
    } catch {}
  }, []);
  useEffect(() => {
    ldCalls();
    if (!USE_API) return;
    const t = setInterval(() => {
      crm.refresh?.();
      ldCalls();
    }, 8000);
    return () => clearInterval(t);
  }, [ldCalls]);
  useEffect(() => {
    const hasPend = calls.some((c) => c.hasAudio && c.status === "pending");
    if (!hasPend) return;
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [calls]);
  const byAct = new Map(calls.map((c) => [c.actId, c]));
  const pendLabel = (c) => {
    const sec = Math.max(
      0,
      Math.floor((Date.now() - new Date(c.at).getTime()) / 1000),
    );
    const rem = Math.max(5, 30 - (sec % 30));
    return sec <= 30
      ? `Processing… (${30 - sec}s)`
      : `Processing… (${sec}s, ~${rem}s)`;
  };
  const sync = async () => {
    setBz(true);
    try {
      await crm.api("/admin/run", {
        method: "POST",
        body: { task: "callyzer" },
      });
      playSync();
      await Promise.all([crm.refresh?.(), ldCalls()]);
    } catch (e) {
      crm.setErr?.(e.msg || "Sync failed");
    }
    setBz(false);
  };
  const transcribeOne = async (c, force = false) => {
    if (!c?.id) return;
    setTbz(c.id);
    try {
      const r = await crm.api(`/calls/${c.id}/transcribe`, {
        method: "POST",
        body: { force },
      });
      if (r.call) {
        setCalls((p) => p.map((x) => (x.id === r.call.id ? r.call : x)));
        if (view?.id === r.call.id) setView(r.call);
      }
      toast.success("Call transcribed with Sarvam AI");
    } catch (e) {
      toast.error(e.msg || "Transcription failed");
    }
    setTbz("");
  };
  const runUpload = async () => {
    if (!upFile) return toast.error("Select an audio recording file first");
    setUpBz(true);
    setUpRes(null);
    try {
      const fd = new FormData();
      fd.append("file", upFile);
      if (upLead) fd.append("leadId", upLead);
      fd.append("mode", upMode);
      fd.append("languageCode", upLang);
      const resp = await fetch("/api/ai/transcribe", {
        method: "POST",
        credentials: "same-origin",
        body: fd,
      });
      const r = await resp.json().catch(() => ({}));
      if (!resp.ok) throw { msg: r.error || `Failed (${resp.status})` };
      setUpRes(r);
      if (upLead) crm.refresh?.();
      toast.success("Recording transcribed with Sarvam AI");
    } catch (e) {
      toast.error(e.msg || "Transcription failed");
    }
    setUpBz(false);
  };
  return (
    <>
      <PageHead title="Calls" count={rows.length}>
        {USE_API && crm.isAdmin && (
          <Btn i="refresh" disabled={bz} onClick={sync}>
            {bz ? "Syncing…" : "Sync Callyzer"}
          </Btn>
        )}
        {USE_API && (
          <Btn
            i="microphone"
            onClick={() => {
              setUpRes(null);
              setUpFile(null);
              setTm(true);
            }}
          >
            Transcribe Audio
          </Btn>
        )}
        {USE_API && (
          <Btn i="sparkles" onClick={() => setVa(true)}>
            Live Voice Agent
          </Btn>
        )}
        <Btn
          i="package-export"
          onClick={() =>
            csv("calls.csv", [
              ["Date", "Lead", "By", "Note", "Recording"],
              ...rows.map((a) => [a.at, nm(a.leadId), a.by, a.text, a.rec]),
            ])
          }
        >
          Export
        </Btn>
        <Pri i="phone-call" onClick={() => setAm(true)}>
          Call note
        </Pri>
      </PageHead>
      {USE_API && <AiVoiceMonitor crm={crm} />}
      {rows.length ? (
        <DataTable
          head={[
            "Date",
            "Lead",
            "By",
            "Status",
            "Note",
            "Recording",
            "Details / Summary",
          ]}
          renderCard={(row) => {
            const a = rows.find((x) => x.id === row.key);
            if (!a) return null;
            const c = byAct.get(a.id),
              leadObj = crm.leads.find((l) => l.id === a.leadId),
              rawSt = c
                ? c.duration > 0 || /completed/i.test(c.callNote)
                  ? "Connected"
                  : /no-answer|busy|failed|missed|rejected/i.test(
                        c.callNote || c.direction,
                      )
                    ? (c.callNote || c.direction).replace(/^Exotel:\s*/i, "")
                    : c.callNote || "Calling"
                : /no answer|not connected|failed/i.test(a.text)
                  ? "Not Connected"
                  : /connected|auto call|live ai/i.test(a.text)
                    ? "Connected"
                    : "Logged",
              stCls = /connected|completed/i.test(rawSt)
                ? "success"
                : /no-answer|busy|failed|not connected|missed|rejected/i.test(
                      rawSt,
                    )
                  ? "danger"
                  : "warning";
            const openView = () =>
              setView(
                c || {
                  lead: leadObj?.name || "?",
                  clientNumber: leadObj?.phone || "",
                  direction: "CRM Call",
                  duration: 0,
                  at: a.at,
                  summary: "",
                  transcript: a.text,
                },
              );
            return (
              <div
                key={a.id}
                className="card crm-dt-card mb-0 border shadow-sm h-100 crm-click"
                onClick={openView}
              >
                <div className="crm-dt-card-body">
                  <div className="crm-dt-card-head">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="fw-semibold text-truncate">
                        <Lnk onClick={() => openLead(a.leadId)}>
                          {nm(a.leadId)}
                        </Lnk>
                      </div>
                      <small className="text-muted d-block text-truncate">
                        <i className="ti ti-clock me-1" />
                        Call:{" "}
                        {new Date(a.at).toLocaleString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}{" "}
                        · {a.by}
                      </small>
                    </div>
                    <div className="text-end flex-shrink-0">
                      <span className={`badge badge-soft-${stCls}`}>
                        {rawSt}
                      </span>
                      {c?.transferredTo && (
                        <small className="d-block text-muted mt-1">
                          → {c.transferredTo}
                        </small>
                      )}
                    </div>
                  </div>
                  {a.text && (
                    <div style={{ padding: "10px 14px" }}>
                      <div
                        className="px-2 py-1 rounded bg-light text-muted"
                        style={{
                          fontSize: 12,
                          display: "-webkit-box",
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: "vertical",
                          overflow: "hidden",
                        }}
                      >
                        {a.text}
                      </div>
                    </div>
                  )}
                  <div
                    className="crm-dt-card-foot"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {a.rec && (
                      <a
                        className="btn btn-sm btn-outline-light shadow"
                        href={a.rec}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <i className="ti ti-phone-call me-1 text-success" />
                        Listen
                      </a>
                    )}
                    {c && (c.summary || c.transcript) ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-light shadow"
                        onClick={() => setView(c)}
                      >
                        <i className="ti ti-sparkles me-1" />
                        Summary
                      </button>
                    ) : c && c.hasAudio ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-light shadow"
                        disabled={tbz === c.id}
                        onClick={() => transcribeOne(c, true)}
                      >
                        <i className="ti ti-microphone me-1" />
                        {tbz === c.id ? "Transcribing…" : "Transcribe"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-light shadow"
                        onClick={openView}
                      >
                        <i className="ti ti-eye me-1" />
                        View
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          }}
        >
          {rows.map((a) => {
            const c = byAct.get(a.id),
              leadObj = crm.leads.find((l) => l.id === a.leadId),
              preview =
                a.text && a.text.length > 140
                  ? a.text.slice(0, 140) + "…"
                  : a.text,
              rawSt = c
                ? c.duration > 0 || /completed/i.test(c.callNote)
                  ? "Connected"
                  : /no-answer|busy|failed|missed|rejected/i.test(
                        c.callNote || c.direction,
                      )
                    ? (c.callNote || c.direction).replace(/^Exotel:\s*/i, "")
                    : c.callNote || "Calling"
                : /no answer|not connected|failed/i.test(a.text)
                  ? "Not Connected"
                  : /connected|auto call|live ai/i.test(a.text)
                    ? "Connected"
                    : "Logged",
              stCls = /connected|completed/i.test(rawSt)
                ? "success"
                : /no-answer|busy|failed|not connected|missed|rejected/i.test(
                      rawSt,
                    )
                  ? "danger"
                  : "warning";
            return (
              <Tr
                key={a.id}
                draggable={!!(leadObj || c?.clientNumber)}
                onDragStart={(e) =>
                  startCrmDrag(e, {
                    leadId: leadObj?.id || a.leadId || "",
                    name: leadObj?.name || c?.lead || c?.clientNumber || "",
                    phone: leadObj?.phone || c?.clientNumber || "",
                    email: leadObj?.email || "",
                    stage: leadObj?.stage || "",
                    source: "Call",
                  })
                }
                onDragEnd={clearCrmDrag}
                onClick={() =>
                  setView(
                    c || {
                      lead: leadObj?.name || "?",
                      clientNumber: leadObj?.phone || "",
                      direction: "CRM Call",
                      duration: 0,
                      at: a.at,
                      summary: "",
                      transcript: a.text,
                    },
                  )
                }
              >
                <Td>
                  {new Date(a.at).toLocaleString("en-IN", {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </Td>
                <Td>
                  <Lnk onClick={() => openLead(a.leadId)}>{nm(a.leadId)}</Lnk>
                </Td>
                <Td>{a.by}</Td>
                <Td>
                  <span className={`badge badge-soft-${stCls}`}>{rawSt}</span>
                  {c?.transferredTo && (
                    <small className="d-block text-muted">
                      → {c.transferredTo}
                    </small>
                  )}
                </Td>
                <Td wrap>{preview}</Td>
                <Td>
                  {a.rec ? (
                    <a
                      href={a.rec}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <i className="ti ti-phone-call me-1" />
                      Listen
                    </a>
                  ) : (
                    "-"
                  )}
                </Td>
                <Td>
                  {c && (c.summary || c.transcript) ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-light shadow"
                      onClick={(e) => {
                        e.stopPropagation();
                        setView(c);
                      }}
                    >
                      <i className="ti ti-sparkles me-1" />
                      Summary
                    </button>
                  ) : c && c.hasAudio ? (
                    <div className="d-flex gap-1">
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-light shadow"
                        disabled={tbz === c.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          transcribeOne(c, true);
                        }}
                      >
                        <i className="ti ti-microphone me-1" />
                        {tbz === c.id ? "Transcribing…" : "Transcribe"}
                      </button>
                      {c.status === "pending" && (
                        <span className="badge badge-soft-warning align-self-center">
                          {pendLabel(c)}
                        </span>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-light shadow"
                      onClick={(e) => {
                        e.stopPropagation();
                        setView({
                          lead: leadObj?.name || "?",
                          clientNumber: leadObj?.phone || "",
                          direction: "CRM Call",
                          duration: 0,
                          at: a.at,
                          summary: "",
                          transcript: a.text,
                        });
                      }}
                    >
                      <i className="ti ti-eye me-1" />
                      View
                    </button>
                  )}
                </Td>
              </Tr>
            );
          })}
        </DataTable>
      ) : (
        <div className="card">
          <Empty t="No call notes yet." />
        </div>
      )}
      {view && (
        <Modal
          title={`Call Summary — ${view.lead || view.clientNumber}`}
          onClose={() => setView(null)}
        >
          <div className="d-flex justify-content-between align-items-center mb-3">
            <p className="text-muted fs-13 mb-0">
              {view.direction} · {Math.floor(view.duration / 60)}m{" "}
              {view.duration % 60}s ·{" "}
              {new Date(view.at).toLocaleString("en-IN")}
            </p>
            {view.hasAudio && (
              <button
                type="button"
                className="btn btn-sm btn-outline-light"
                disabled={tbz === view.id}
                onClick={() => transcribeOne(view, true)}
              >
                <i className="ti ti-microphone me-1" />
                {tbz === view.id ? "Transcribing…" : "Re-transcribe"}
              </button>
            )}
          </div>
          <div className="mb-3">
            <h6 className="mb-2">Summary</h6>
            {view.summary ? (
              <div
                className="p-2 rounded border bg-light"
                style={{ whiteSpace: "pre-wrap" }}
              >
                {view.summary}
              </div>
            ) : (
              <p className="text-muted mb-0">
                {view.error ||
                  (view.status === "pending"
                    ? "Summary is being generated…"
                    : "No summary available yet.")}
              </p>
            )}
          </div>
          <div>
            <h6 className="mb-2">Transcription</h6>
            {view.transcript ? (
              <div
                className="p-2 rounded border bg-light"
                style={{ maxHeight: 260, overflowY: "auto" }}
              >
                {toDialogue(view.transcript).map((d, i) => (
                  <div key={i} className="mb-2">
                    <b>{d.who}:</b> <span>{d.text}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-muted mb-0">No transcription available yet.</p>
            )}
          </div>
        </Modal>
      )}
      {tm && (
        <Modal
          title="Sarvam AI — Free Call Transcriber"
          onClose={() => !upBz && setTm(false)}
        >
          <div className="row g-2 mb-3">
            <div className="col-12">
              <Field l="Call Recording File (.mp3, .wav, .m4a, .ogg, .webm)">
                <input
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm,.aac,.flac"
                  className="form-control"
                  onChange={(e) => setUpFile(e.target.files?.[0] || null)}
                />
              </Field>
            </div>
            <div className="col-sm-4">
              <Field l="Link to Lead (optional)">
                <select
                  className="form-select"
                  value={upLead}
                  onChange={(e) => setUpLead(e.target.value)}
                >
                  <option value="">None</option>
                  {crm.leads.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="col-sm-4">
              <Field l="Mode">
                <select
                  className="form-select"
                  value={upMode}
                  onChange={(e) => setUpMode(e.target.value)}
                >
                  <option value="transcribe">Transcribe (Original)</option>
                  <option value="codemix">Hinglish / Codemix</option>
                  <option value="translate">Translate to English</option>
                </select>
              </Field>
            </div>
            <div className="col-sm-4">
              <Field l="Audio Language">
                <select
                  className="form-select"
                  value={upLang}
                  onChange={(e) => setUpLang(e.target.value)}
                >
                  <option value="unknown">Auto Detect</option>
                  <option value="hi-IN">Hindi</option>
                  <option value="en-IN">English (IN)</option>
                </select>
              </Field>
            </div>
          </div>
          <button
            type="button"
            data-sound="none"
            className="btn btn-primary mb-3"
            disabled={upBz || !upFile}
            onClick={runUpload}
          >
            <i className="ti ti-sparkles me-1" />
            {upBz ? "Transcribing…" : "Transcribe & Summarize"}
          </button>
          {upRes && (
            <>
              {upRes.summary && (
                <div className="mb-3">
                  <h6 className="mb-1">AI Summary</h6>
                  <div
                    className="p-2 rounded border bg-light"
                    style={{ whiteSpace: "pre-wrap", fontSize: 13 }}
                  >
                    {upRes.summary}
                  </div>
                </div>
              )}
              <div>
                <h6 className="mb-1">
                  Transcript{" "}
                  {upRes.languageCode ? `(${upRes.languageCode})` : ""}
                </h6>
                <div
                  className="p-2 rounded border bg-light"
                  style={{ maxHeight: 240, overflowY: "auto", fontSize: 13 }}
                >
                  {toDialogue(upRes.transcript).map((d, i) => (
                    <div key={i} className="mb-1">
                      <b>{d.who}:</b> <span>{d.text}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </Modal>
      )}
      {va && (
        <SarvamCallModal
          leads={crm.leads}
          crm={crm}
          initialTab="voice"
          onClose={() => setVa(false)}
        />
      )}
      {am && (
        <ActModal
          leads={crm.leads}
          onClose={() => setAm(false)}
          onSave={(...a) => {
            crm.logAct(...a);
            setAm(false);
          }}
        />
      )}
    </>
  );
}

"use client";
import SheetImport from "./SheetImport";
import { useEffect, useRef, useState } from "react";
import { Modal, Field, FollowInput, SearchableLeadSelect, PriorityDropdown, DynamicSelect } from "./ui";
import { isOpen, day, USE_API, last10 } from "../lib/store";
import { playAdd, playNote } from "../lib/sound";
import { toast } from "../lib/toast";
import { waDocUrl } from "../lib/pdf";
export function StageModal({ lead, to, onSave, onClose }) {
  const open = to !== "Won" && to !== "Lost",
    [note, setNote] = useState(""),
    [f, setF] = useState(""),
    [pr, setPr] = useState(lead?.followPriority || ""),
    [e, setE] = useState("");
  const go = () => {
    if (!note.trim()) return setE("Note is required");
    if (open && !f) return setE("Next follow-up date is required");
    onSave(note.trim(), f, pr);
  };
  return (
    <Modal title={`${lead.name}: ${lead.stage} → ${to}`} onClose={onClose}>
      <Field l="Discussion summary *">
        <textarea
          className="form-control"
          rows={4}
          value={note}
          onChange={(x) => setNote(x.target.value)}
          autoFocus
        />
      </Field>
      {open && (
        <>
          <Field l="Next follow-up *">
            <FollowInput min={day()} value={f} onChange={setF} />
          </Field>
          <Field l="Follow-up priority">
            <PriorityDropdown value={pr} onChange={setPr} />
          </Field>
        </>
      )}
      {e && <p className="text-danger fw-medium">{e}</p>}
      <button className="btn btn-primary" onClick={go}>
        Save Stage
      </button>
    </Modal>
  );
}
export function ActModal({
  leads,
  lead,
  type = "call",
  initialFollow = "",
  onSave,
  onClose,
}) {
  const [lid, setLid] = useState(lead?.id || ""),
    [t, setT] = useState(type),
    [txt, setTxt] = useState(""),
    [rec, setRec] = useState(""),
    [f, setF] = useState(initialFollow),
    [pr, setPr] = useState(lead?.followPriority || ""),
    [e, setE] = useState("");
  const L = leads.find((x) => x.id === lid),
    open = L && isOpen(L);
  const go = () => {
    if (!L) return setE("Select a lead");
    if (!txt.trim()) return setE("Note is required");
    if (rec && !/^https?:\/\//i.test(rec.trim()))
      return setE("Recording link must start with http:// or https://");
    if (open && !f) return setE("Next follow-up date is required");
    onSave(lid, t, txt.trim(), t === "call" ? rec.trim() : "", open ? f : "", open ? pr : "");
  };
  return (
    <Modal title="Add Note" onClose={onClose}>
      {!lead && (
        <Field l="Lead *">
          <DynamicSelect
            searchable
            ariaLabel="Select lead"
            placeholder="Select lead…"
            value={lid}
            onChange={(id) => {
              setLid(id);
              const s = leads.find((l) => l.id === id);
              setPr(s?.followPriority || "");
            }}
            options={leads.map((l) => ({ value: l.id, label: `${l.name} (${l.owner})` }))}
          />
        </Field>
      )}
      <Field l="Type">
        <DynamicSelect
          ariaLabel="Activity type"
          value={t}
          onChange={setT}
          options={[
            { value: "call", label: "Call" },
            { value: "chat", label: "Chat" },
            { value: "note", label: "Note" },
          ]}
        />
      </Field>
      <Field l="Discussion summary *">
        <textarea
          className="form-control"
          rows={4}
          value={txt}
          onChange={(x) => setTxt(x.target.value)}
          autoFocus
        />
      </Field>
      {t === "call" && (
        <Field l="Recording link (optional)">
          <input
            className="form-control"
            value={rec}
            onChange={(x) => setRec(x.target.value)}
            placeholder="https://drive.google.com/…"
          />
        </Field>
      )}
      {open && (
        <>
          <Field l="Next follow-up *">
            <FollowInput min={day()} value={f} onChange={setF} />
          </Field>
          <Field l="Follow-up priority">
            <PriorityDropdown value={pr} onChange={setPr} />
          </Field>
        </>
      )}
      {e && <p className="text-danger fw-medium">{e}</p>}
      <button className="btn btn-primary" onClick={go}>
        Save Note
      </button>
    </Modal>
  );
}
export async function sendDocAuto({ doc, lead, email, crm, paymentId = "" }) {
  const mail = String(email || lead?.email || "").trim();
  if (mail && lead && !lead.email) crm.updateLead?.(lead.id, { email: mail });
  if (doc?.status === "Draft") crm.setDoc?.(doc.id, { status: "Sent" });
  if (USE_API) {
    await crm.flush?.();
    const r = await crm.api(`/documents/${doc.id}/send`, {
      method: "POST",
      body: {
        ...(mail ? { to: mail } : {}),
        channel: mail ? "both" : "whatsapp",
        ...(paymentId ? { paymentId } : {}),
      },
    });
    if (r?.waSent) toast.success(`${doc.type} PDF sent on WhatsApp!`);
    else if (r?.waError)
      toast.error(`Email sent, WhatsApp failed: ${r.waError}`);
    return r;
  }
  return { ok: true, to: mail };
}
export function EstimateModal({ lead, leads, crm, onClose }) {
  const list = leads || crm?.leads || [];
  const [lid, setLid] = useState(lead?.id || "");
  const cur = lead || list.find((x) => x.id === lid);
  const getDueInfo = (l) => {
    if (!l) return { total: 0, paid: 0, due: 0 };
    const total = Number(l.value) || 0;
    const paid = (crm?.payments || [])
      .filter((p) => p.leadId === l.id)
      .reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const due = total > 0 ? Math.max(0, total - paid) : 0;
    return { total, paid, due };
  };
  const initInfo = getDueInfo(lead);
  const [amt, setAmt] = useState(
      initInfo.due > 0
        ? String(initInfo.due)
        : lead?.value
          ? String(lead.value)
          : "",
    ),
    [mail, setMail] = useState(lead?.email || ""),
    [e, setE] = useState(""),
    [bz, setBz] = useState(false);
  const dueInfo = getDueInfo(cur);
  const needMail = cur && !cur.email;
  const go = async () => {
    if (!cur) return setE("Select a lead");
    if (!(+amt > 0)) return setE("Enter a valid amount");
    const m = String(mail || cur.email || "").trim();
    if (!m || !m.includes("@"))
      return setE(
        "Please enter lead email so Estimate PDF can be sent automatically",
      );
    setBz(true);
    setE("");
    const doc = crm.addDoc({
      leadId: cur.id,
      type: "Estimate",
      amount: +amt,
      status: "Sent",
    });
    if (!doc) {
      setBz(false);
      return;
    }
    playAdd();
    try {
      await sendDocAuto({ doc, lead: cur, email: m, crm });
      toast.success("Estimate created & sent");
    } catch (x) {
      const msg = x.msg || "Saved, but email failed";
      crm.setErr?.(msg);
      toast.error(msg);
    } finally {
      setBz(false);
      onClose();
    }
  };
  return (
    <Modal
      title={cur ? `Create Estimate — ${cur.name}` : "Create Estimate"}
      onClose={() => !bz && onClose()}
    >
      {!lead && (
        <Field l="Lead / Client *">
          <SearchableLeadSelect
            leads={list}
            value={lid}
            onChange={(id) => {
              setLid(id);
              const s = list.find((l) => l.id === id);
              const d = getDueInfo(s);
              setAmt(
                d.due > 0 ? String(d.due) : s?.value ? String(s.value) : "",
              );
              setMail(s?.email || "");
            }}
          />
        </Field>
      )}
      {cur && (
        <div
          className="d-flex align-items-center justify-content-between rounded-2 px-3 py-2 mb-3"
          style={{ background: "#fef2f2", border: "1px solid #fecaca" }}
        >
          <div>
            <div
              className="fs-11 fw-semibold text-uppercase"
              style={{ color: "#dc2626", letterSpacing: ".03em" }}
            >
              Due Amount
            </div>
            <div className="fs-12 text-muted">
              Total: ₹{dueInfo.total.toLocaleString("en-IN")} · Paid: ₹
              {dueInfo.paid.toLocaleString("en-IN")}
            </div>
          </div>
          <div className="fs-18 fw-bold" style={{ color: "#dc2626" }}>
            ₹{dueInfo.due.toLocaleString("en-IN")}
          </div>
        </div>
      )}
      <Field l="Estimate Amount (INR) *">
        <input
          className="form-control"
          type="text"
          inputMode="numeric"
          value={amt}
          onChange={(x) => setAmt(x.target.value.replace(/[^0-9]/g, ""))}
          onKeyDown={(x) => x.key === "Enter" && go()}
          placeholder="e.g. 25000"
          autoFocus={!!lead}
        />
      </Field>
      {needMail && (
        <div className="alert alert-warning py-2 mb-3">
          <small className="d-block fw-semibold mb-1">
            <i className="ti ti-alert-triangle me-1" />
            Lead email is missing — enter email to auto-save &amp; send PDF:
          </small>
          <input
            type="email"
            className="form-control form-control-sm"
            placeholder="client@example.com"
            value={mail}
            onChange={(x) => setMail(x.target.value)}
          />
        </div>
      )}
      {e && <p className="text-danger fw-medium">{e}</p>}
      <button
        data-sound="none"
        className="btn btn-primary"
        disabled={bz}
        onClick={go}
      >
        {bz ? "Sending Estimate PDF…" : "Create & Send Estimate"}
      </button>
    </Modal>
  );
}
export function SendDocModal({ doc, lead, crm, onClose, onSent }) {
  const [mail, setMail] = useState(lead?.email || ""),
    [e, setE] = useState(""),
    [bz, setBz] = useState(false);
  const go = async () => {
    const m = String(mail || "").trim();
    if (!m || !m.includes("@")) return setE("Enter a valid email address");
    setBz(true);
    setE("");
    try {
      const r = await sendDocAuto({ doc, lead, email: m, crm });
      playNote();
      toast.success(`${doc.type} sent to ${r.to || m}`);
      onSent?.(r.to || m);
      onClose();
    } catch (x) {
      const msg = x.msg || "Failed to send email";
      setE(msg);
      toast.error(msg);
    }
    setBz(false);
  };
  return (
    <Modal
      title={`Send ${doc.type} — ${lead?.name || ""}`}
      onClose={() => !bz && onClose()}
    >
      <div className="alert alert-warning py-2 mb-3">
        <i className="ti ti-alert-triangle me-1" />
        Email ID is missing for <b>{lead?.name}</b>. Enter email below to save
        it and send the {doc.type} PDF via Email &amp; WhatsApp.
      </div>
      <Field l="Client Email *">
        <input
          type="email"
          className="form-control"
          placeholder="client@example.com"
          value={mail}
          onChange={(x) => setMail(x.target.value)}
          onKeyDown={(x) => x.key === "Enter" && go()}
          autoFocus
        />
      </Field>
      {e && <p className="text-danger fw-medium">{e}</p>}
      <button
        data-sound="none"
        className="btn btn-primary"
        disabled={bz}
        onClick={go}
      >
        {bz ? "Sending…" : `Save Email & Send ${doc.type}`}
      </button>
    </Modal>
  );
}
export function FollowModal({ leads, crm, onClose }) {
  const open = leads.filter(isOpen),
    [lid, setLid] = useState(""),
    [f, setF] = useState(day()),
    [pr, setPr] = useState(""),
    [note, setNote] = useState(""),
    [e, setE] = useState("");
  const go = () => {
    if (!lid) return setE("Select a lead");
    if (!f) return setE("Select next follow-up date");
    if (crm.logAct(lid, "note", note.trim() || "Follow-up scheduled", "", f, pr)) {
      playAdd();
      onClose();
    }
  };
  return (
    <Modal title="Set Next Follow-up" onClose={onClose}>
      <Field l="Lead *">
        <DynamicSelect
          searchable
          ariaLabel="Select lead"
          placeholder="Select lead…"
          value={lid}
          onChange={(id) => {
            setLid(id);
            const s = open.find((l) => l.id === id);
            if (s?.follow) setF(s.follow);
            setPr(s?.followPriority || "");
          }}
          options={open.map((l) => ({ value: l.id, label: `${l.name} (${l.owner})` }))}
        />
      </Field>
      <Field l="Next follow-up date & time *">
        <FollowInput min={day()} value={f} onChange={setF} />
      </Field>
      <Field l="Follow-up priority">
        <PriorityDropdown value={pr} onChange={setPr} />
      </Field>
      <Field l="Note (optional)">
        <input
          className="form-control"
          value={note}
          onChange={(x) => setNote(x.target.value)}
          placeholder="Follow-up scheduled"
          onKeyDown={(x) => x.key === "Enter" && go()}
        />
      </Field>
      {e && <p className="text-danger fw-medium">{e}</p>}
      <button data-sound="none" className="btn btn-primary" onClick={go}>
        Save Follow-up
      </button>
    </Modal>
  );
}
function parseCsv(txt) {
  const rows = [];
  let row = [],
    cur = "",
    q = false;
  for (let i = 0; i < txt.length; i++) {
    const c = txt[i];
    if (q) {
      if (c === '"' && txt[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cur.trim());
      cur = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && txt[i + 1] === "\n") i++;
      row.push(cur.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cur = "";
    } else cur += c;
  }
  row.push(cur.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}
export function LeadImportModal({ crm, onClose }) {
  const [res, setRes] = useState(null),
    [e, setE] = useState("");
  const onFile = async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    setE("");
    setRes(null);
    try {
      const txt = (await file.text()).replace(/^\ufeff/, ""),
        rows = parseCsv(txt);
      if (rows.length < 2)
        return setE("CSV needs a header row and at least 1 lead row.");
      const hdr = rows[0].map((h) => h.toLowerCase()),
        idx = (...ks) => hdr.findIndex((h) => ks.some((k) => h.includes(k)));
      const ni = idx("name"),
        pi = idx("phone", "mobile", "number"),
        oi = idx("owner"),
        vi = idx("value", "amount"),
        fi = idx("follow"),
        si = idx("source");
      if (ni < 0 || pi < 0)
        return setE('CSV must have "Name" and "Phone" columns.');
      let added = 0,
        skipped = 0;
      for (const r of rows.slice(1)) {
        const name = (r[ni] || "").trim(),
          phone = String(r[pi] || "")
            .replace(/\D/g, "")
            .slice(-10);
        if (
          !name ||
          phone.length !== 10 ||
          crm.leads.some(
            (x) =>
              String(x.phone || "")
                .replace(/\D/g, "")
                .slice(-10) === phone,
          )
        ) {
          skipped++;
          continue;
        }
        const ok = crm.addLead({
          name,
          phone,
          line: 0,
          owner: (oi >= 0 && r[oi]) || crm.me?.name || "Admin",
          value: vi >= 0 ? +String(r[vi] || "").replace(/[^\d.]/g, "") || 0 : 0,
          follow: fi >= 0 ? (r[fi] || "").trim() : "",
          source: si >= 0 && r[si] ? r[si] : "Import",
        });
        if (ok) added++;
        else skipped++;
      }
      if (added) playAdd();
      setRes({ added, skipped });
    } catch {
      setE("Failed to read CSV file");
    }
  };
  return (
    <Modal title="Import Leads (CSV)" onClose={onClose}>
      <p className="text-muted fs-13 mb-2">
        Upload a <code>.csv</code> file with columns: <b>Name, Phone</b>{" "}
        (optional: Owner, Value, Follow-up, Source).
      </p>
      <input
        type="file"
        accept=".csv,text/csv"
        className="form-control mb-3"
        onChange={onFile}
      />
      {e && <p className="text-danger fw-medium mb-2">{e}</p>}
      {res && (
        <div className="alert alert-success py-2 mb-2">
          Imported <b>{res.added}</b> lead(s)
          {res.skipped
            ? `, skipped ${res.skipped} duplicate/invalid row(s)`
            : ""}
          .
        </div>
      )}
      {crm.isAdmin && <SheetImport crm={crm} />}
      <button
        type="button"
        className="btn btn-outline-light shadow"
        onClick={onClose}
      >
        Close
      </button>
    </Modal>
  );
}
export function SarvamCallModal({
  leads,
  crm,
  onClose,
  initialTab = "script",
}) {
  const [tab, setTab] = useState(initialTab);
  const [lid, setLid] = useState(leads[0]?.id || ""),
    [goal, setGoal] = useState("Follow-up Call"),
    [lang, setLang] = useState("Hinglish"),
    [res, setRes] = useState(null),
    [bz, setBz] = useState(false),
    [e, setE] = useState("");
  const [speaker, setSpeaker] = useState("priya"),
    [vLang, setVLang] = useState("hi-IN"),
    [topic, setTopic] = useState(""),
    [turns, setTurns] = useState([]),
    [msg, setMsg] = useState(""),
    [rec, setRec] = useState(false),
    [saving, setSaving] = useState(false);
  const mrRef = useRef(null),
    chunksRef = useRef([]),
    audioRef = useRef(null);
  const cur = leads.find((l) => l.id === lid);
  const playAudio = (b64) => {
    if (!b64) return;
    try {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      const a = new Audio(`data:audio/wav;base64,${b64}`);
      audioRef.current = a;
      a.play().catch(() => {});
    } catch {}
  };
  const gen = async () => {
    if (!lid) {
      toast.error("Select a lead");
      return setE("Select a lead");
    }
    setBz(true);
    setE("");
    setRes(null);
    try {
      const r = await crm.api("/ai/call-script", {
        method: "POST",
        body: { leadId: lid, goal, language: lang },
      });
      setRes(r);
      toast.success("AI calling script ready");
    } catch (x) {
      const m = x.msg || "Failed to generate script";
      setE(m);
      toast.error(m);
    }
    setBz(false);
  };
  const startLive = async () => {
    setBz(true);
    setE("");
    setTurns([]);
    try {
      const r = await crm.api("/ai/voice-agent", {
        method: "POST",
        body: {
          leadId: lid,
          goal,
          topic,
          languageCode: vLang,
          speaker,
          action: "start",
          history: [],
        },
      });
      setTurns([
        { role: "assistant", content: r.replyText, audio: r.audioBase64 },
      ]);
      playAudio(r.audioBase64);
    } catch (x) {
      const m = x.msg || "Failed to start live voice agent";
      setE(m);
      toast.error(m);
    }
    setBz(false);
  };
  const sendTurn = async ({ text: tx, blob } = {}) => {
    const clean = String(tx || "").trim();
    if (!clean && !blob) return;
    setBz(true);
    setE("");
    const hist = turns.map((t) => ({ role: t.role, content: t.content }));
    try {
      let r;
      if (blob) {
        const fd = new FormData();
        fd.append("audio", blob, "voice.webm");
        fd.append("leadId", lid);
        fd.append("goal", goal);
        fd.append("topic", topic);
        fd.append("languageCode", vLang);
        fd.append("speaker", speaker);
        fd.append("history", JSON.stringify(hist));
        const resp = await fetch("/api/ai/voice-agent", {
          method: "POST",
          credentials: "same-origin",
          body: fd,
        });
        r = await resp.json().catch(() => ({}));
        if (!resp.ok) throw { msg: r.error || `Failed (${resp.status})` };
      } else {
        r = await crm.api("/ai/voice-agent", {
          method: "POST",
          body: {
            leadId: lid,
            goal,
            topic,
            languageCode: vLang,
            speaker,
            text: clean,
            history: hist,
          },
        });
      }
      setTurns((p) => [
        ...p,
        { role: "user", content: r.userText || clean },
        { role: "assistant", content: r.replyText, audio: r.audioBase64 },
      ]);
      setMsg("");
      playAudio(r.audioBase64);
    } catch (x) {
      const m = x.msg || "Voice agent turn failed";
      setE(m);
      toast.error(m);
    }
    setBz(false);
  };
  const toggleMic = async () => {
    if (rec) {
      mrRef.current?.stop();
      setRec(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data?.size) chunksRef.current.push(ev.data);
      };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, {
          type: mr.mimeType || "audio/webm",
        });
        if (blob.size > 0) sendTurn({ blob });
      };
      mrRef.current = mr;
      mr.start();
      setRec(true);
    } catch {
      const m = "Microphone permission denied or unavailable";
      setE(m);
      toast.error(m);
    }
  };
  const saveToLead = async () => {
    if (!lid || !turns.length) return;
    setSaving(true);
    const log = turns
      .map(
        (t) =>
          `${t.role === "assistant" ? "AI Agent" : "Client"}: ${t.content}`,
      )
      .join("\n");
    try {
      await crm.logAct?.(lid, "call", `Live AI Voice Call (${goal}):\n${log}`);
      toast.success("Live voice call saved to lead");
      onClose();
    } catch (x) {
      toast.error(x.msg || "Failed to save call log");
    }
    setSaving(false);
  };
  return (
    <Modal
      title="Sarvam AI — Calling & Live Voice Agent"
      onClose={() => {
        if (bz || rec) return;
        audioRef.current?.pause();
        onClose();
      }}
    >
      <div className="btn-group btn-group-sm mb-3 w-100">
        <button
          type="button"
          className={`btn ${tab === "script" ? "btn-primary" : "btn-outline-light"}`}
          onClick={() => setTab("script")}
        >
          <i className="ti ti-file-text me-1" />
          Call Script
        </button>
        <button
          type="button"
          className={`btn ${tab === "voice" ? "btn-primary" : "btn-outline-light"}`}
          onClick={() => setTab("voice")}
        >
          <i className="ti ti-microphone me-1" />
          Live Voice Agent
        </button>
      </div>
      <div className="row g-2 mb-3">
        <div className="col-sm-5">
          <Field l="Lead">
            <DynamicSelect
              searchable
              ariaLabel="Select Lead"
              value={lid}
              onChange={setLid}
              options={[{ value: "", label: "Select…" }, ...leads.map((l) => ({ value: l.id, label: `${l.name} (${l.stage})` }))]}
            />
          </Field>
        </div>
        <div className="col-sm-4">
          <Field l="Call Goal">
            <DynamicSelect
              ariaLabel="Call Goal"
              value={goal}
              onChange={setGoal}
              options={[
                "Follow-up Call",
                "Demo Pitch",
                "Payment Reminder",
                "Closing Call",
              ]}
            />
          </Field>
        </div>
        {tab === "script" ? (
          <div className="col-sm-3">
            <Field l="Language">
              <DynamicSelect
                ariaLabel="Language"
                value={lang}
                onChange={setLang}
                options={["Hinglish", "Hindi", "English"]}
              />
            </Field>
          </div>
        ) : (
          <div className="col-sm-3">
            <Field l="Voice">
              <DynamicSelect
                ariaLabel="Voice"
                value={speaker}
                onChange={setSpeaker}
                options={["priya", "shubh", "ritu", "aditya", "kavya", "rahul"].map(
                  (s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }),
                )}
              />
            </Field>
          </div>
        )}
      </div>
      {tab === "voice" && (
        <div className="row g-2 mb-3">
          <div className="col-sm-4">
            <Field l="Spoken Language">
              <DynamicSelect
                ariaLabel="Spoken Language"
                value={vLang}
                onChange={setVLang}
                options={[
                  { value: "hi-IN", label: "Hindi / Hinglish" },
                  { value: "en-IN", label: "Indian English" },
                ]}
              />
            </Field>
          </div>
          <div className="col-sm-8">
            <Field l="What should AI talk about? (optional)">
              <input
                className="form-control"
                placeholder="Auto uses Lead stage & history, or type exact topic…"
                value={topic}
                onChange={(x) => setTopic(x.target.value)}
              />
            </Field>
          </div>
          <div className="col-12 d-flex align-items-center gap-2">
            <button
              type="button"
              data-sound="none"
              className="btn btn-primary"
              disabled={bz || rec}
              onClick={startLive}
            >
              <i className="ti ti-phone-call me-1" />
              {turns.length ? "Restart Call" : "Start Live AI Call"}
            </button>
            {turns.length > 0 && lid && (
              <button
                type="button"
                data-sound="none"
                className="btn btn-outline-light"
                disabled={saving || bz}
                onClick={saveToLead}
              >
                <i className="ti ti-check me-1" />
                {saving ? "Saving…" : "Save to Lead"}
              </button>
            )}
          </div>
        </div>
      )}
      {e && <p className="text-danger fw-medium mb-2">{e}</p>}
      {tab === "script" ? (
        <>
          <div className="d-flex gap-2 mb-3">
            <button
              type="button"
              data-sound="none"
              className="btn btn-primary"
              disabled={bz}
              onClick={gen}
            >
              <i className="ti ti-sparkles me-1" />
              {bz ? "Generating…" : "Generate Call Script"}
            </button>
            {cur && (
              <a
                href={`tel:+91${String(cur.phone || "")
                  .replace(/\D/g, "")
                  .slice(-10)}`}
                onClick={() => crm.startCall?.(cur)}
                className="btn btn-success"
              >
                <i className="ti ti-phone-call me-1" />
                Call {cur.name}
              </a>
            )}
          </div>
          {res && (
            <div
              className="p-3 rounded border bg-light"
              style={{ whiteSpace: "pre-wrap", fontSize: 13 }}
            >
              <small className="text-muted d-block mb-1">
                Model: {res.model}
              </small>
              {res.script}
            </div>
          )}
        </>
      ) : (
        <>
          <div
            className="p-2 rounded border bg-light mb-3"
            style={{ maxHeight: 240, minHeight: 120, overflowY: "auto" }}
          >
            {!turns.length ? (
              <p className="text-muted text-center my-4 fs-13">
                Click <b>Start Live AI Call</b> to begin a real-time Sarvam
                Voice conversation (Saaras STT + Sarvam-105B + Bulbul TTS).
              </p>
            ) : (
              turns.map((t, i) => (
                <div
                  key={i}
                  className={`mb-2 d-flex ${t.role === "user" ? "justify-content-end" : "justify-content-start"}`}
                >
                  <div
                    className={`p-2 rounded ${t.role === "user" ? "bg-primary text-white" : "bg-white border"}`}
                    style={{ maxWidth: "85%", fontSize: 13 }}
                  >
                    <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
                      <small style={{ opacity: 0.75, fontWeight: 600 }}>
                        {t.role === "user" ? "Client / You" : "Sarvam AI Agent"}
                      </small>
                      {t.audio && (
                        <button
                          type="button"
                          className="btn btn-sm py-0 px-1 btn-outline-light"
                          onClick={() => playAudio(t.audio)}
                          title="Replay voice"
                        >
                          <i className="ti ti-volume" />
                        </button>
                      )}
                    </div>
                    <div>{t.content}</div>
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="d-flex gap-2">
            <button
              type="button"
              data-sound="none"
              className={`btn ${rec ? "btn-danger" : "btn-success"}`}
              disabled={bz}
              onClick={toggleMic}
            >
              <i
                className={`ti ${rec ? "ti-player-stop" : "ti-microphone"} me-1`}
              />
              {rec ? "Stop & Send" : bz ? "Thinking…" : "Speak"}
            </button>
            <input
              className="form-control"
              placeholder="Or type client reply…"
              value={msg}
              onChange={(x) => setMsg(x.target.value)}
              onKeyDown={(x) => {
                if (x.key === "Enter" && !bz && !rec) sendTurn({ text: msg });
              }}
            />
            <button
              type="button"
              data-sound="none"
              className="btn btn-primary"
              disabled={bz || rec || !msg.trim()}
              onClick={() => sendTurn({ text: msg })}
            >
              Send
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
export function AutoCallModal({ leads, crm, onClose }) {
  const salesList = (crm.numbers || [])
    .filter((n) => last10(n.display).length === 10)
    .map((n) => ({
      id: n.id,
      name: n.owner || n.label || n.display,
      phone: last10(n.display),
    }));
  const [idx, setIdx] = useState(0),
    [running, setRunning] = useState(false),
    [mode, setMode] = useState("exotel");
  const [selNums, setSelNums] = useState(() => salesList.map((s) => s.phone));
  const [useOther, setUseOther] = useState(false),
    [otherPhone, setOtherPhone] = useState(() => {
      try {
        return localStorage.getItem("scl_agent_phone") || "";
      } catch {
        return "";
      }
    });
  const [delay, setDelay] = useState(20),
    [secLeft, setSecLeft] = useState(0),
    [doneMap, setDoneMap] = useState({}),
    [note, setNote] = useState(""),
    [aiTurns, setAiTurns] = useState([]),
    [aiTopic, setAiTopic] = useState(""),
    [vLang, setVLang] = useState("hi-IN"),
    [speaker, setSpeaker] = useState("priya"),
    [replyMsg, setReplyMsg] = useState(""),
    [readyConn, setReadyConn] = useState(false),
    [rec, setRec] = useState(false),
    [bz, setBz] = useState(false);
  const audioRef = useRef(null),
    mrRef = useRef(null),
    chunksRef = useRef([]);
  const cur = leads[idx] || null,
    total = leads.length,
    finished = idx >= total;
  const activeAgents = [
    ...salesList.filter((s) => selNums.includes(s.phone)),
    ...(useOther && last10(otherPhone).length === 10
      ? [{ id: "other", name: "Other", phone: last10(otherPhone) }]
      : []),
  ];
  const assignedAgent = activeAgents.length
    ? activeAgents[idx % activeAgents.length]
    : null;
  const toggleSales = (p) =>
    setSelNums((prev) =>
      prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p],
    );
  const playAudio = (b64) => {
    if (!b64) return;
    try {
      audioRef.current?.pause();
      const a = new Audio(`data:audio/wav;base64,${b64}`);
      audioRef.current = a;
      a.play().catch(() => {});
    } catch {}
  };
  const dialLead = (l) => {
    if (!l) return;
    const p = last10(l.phone);
    if (p.length !== 10) return toast.error(`Invalid number for ${l.name}`);
    crm.startCall?.(l);
    const a = document.createElement("a");
    a.href = `tel:+91${p}`;
    a.click();
  };
  const runExotelForLead = async (l) => {
    if (!l) return;
    const ap = assignedAgent?.phone || (useOther ? last10(otherPhone) : "");
    if (last10(ap).length !== 10) {
      setRunning(false);
      return toast.error(
        "Select at least 1 sales number or enter Other number",
      );
    }
    if (useOther && last10(otherPhone).length === 10) {
      try {
        localStorage.setItem("scl_agent_phone", last10(otherPhone));
      } catch {}
    }
    setBz(true);
    try {
      await crm.api("/exotel/call", {
        method: "POST",
        body: { leadId: l.id, agentPhone: last10(ap) },
      });
      toast.success(
        `Exotel ringing ${assignedAgent?.name || "Agent"} (+91 ${last10(ap)}) -> connecting ${l.name}`,
      );
    } catch (e) {
      setRunning(false);
      toast.error(e.msg || "Exotel call failed");
    }
    setBz(false);
  };
  const runAiForLead = async (l) => {
    if (!l) return;
    setBz(true);
    setAiTurns([]);
    setReadyConn(false);
    try {
      const r = await crm.api("/ai/voice-agent", {
        method: "POST",
        body: {
          leadId: l.id,
          goal:
            l.stage === "New"
              ? "Software Requirement Screening"
              : "Follow-up Call",
          topic: aiTopic,
          languageCode: vLang,
          speaker,
          action: "start",
          history: [],
        },
      });
      setAiTurns([
        { role: "assistant", content: r.replyText || "", audio: r.audioBase64 },
      ]);
      playAudio(r.audioBase64);
    } catch (e) {
      toast.error(e.msg || "AI call failed");
    }
    setBz(false);
  };
  const sendCustomerTurn = async ({ text: tx, blob } = {}) => {
    if (!cur) return;
    const clean = String(tx || "").trim();
    if (!clean && !blob) return;
    setBz(true);
    const hist = aiTurns.map((t) => ({ role: t.role, content: t.content }));
    try {
      let r;
      if (blob) {
        const fd = new FormData();
        fd.append("audio", blob, "voice.webm");
        fd.append("leadId", cur.id);
        fd.append(
          "goal",
          cur.stage === "New"
            ? "New Lead Requirement Discovery"
            : "Follow-up Call",
        );
        fd.append("topic", aiTopic);
        fd.append("languageCode", vLang);
        fd.append("speaker", speaker);
        fd.append("history", JSON.stringify(hist));
        const resp = await fetch("/api/ai/voice-agent", {
          method: "POST",
          credentials: "same-origin",
          body: fd,
        });
        r = await resp.json().catch(() => ({}));
        if (!resp.ok) throw { msg: r.error || `Failed (${resp.status})` };
      } else {
        r = await crm.api("/ai/voice-agent", {
          method: "POST",
          body: {
            leadId: cur.id,
            goal:
              cur.stage === "New"
                ? "New Lead Requirement Discovery"
                : "Follow-up Call",
            topic: aiTopic,
            languageCode: vLang,
            speaker,
            text: clean,
            history: hist,
          },
        });
      }
      setAiTurns((p) => [
        ...p,
        { role: "user", content: r.userText || clean },
        { role: "assistant", content: r.replyText, audio: r.audioBase64 },
      ]);
      if (r.readyToConnect) setReadyConn(true);
      setReplyMsg("");
      setSecLeft(delay);
      playAudio(r.audioBase64);
    } catch (e) {
      toast.error(e.msg || "Voice agent reply failed");
    }
    setBz(false);
  };
  const toggleMic = async () => {
    if (rec) {
      mrRef.current?.stop();
      setRec(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data?.size) chunksRef.current.push(ev.data);
      };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, {
          type: mr.mimeType || "audio/webm",
        });
        if (blob.size > 0) sendCustomerTurn({ blob });
      };
      mrRef.current = mr;
      mr.start();
      setRec(true);
    } catch {
      toast.error("Microphone permission denied or unavailable");
    }
  };
  const triggerCurrent = (l) => {
    if (!l) return;
    if (mode === "exotel") runExotelForLead(l);
    else if (mode === "ai" || mode === "ai_exotel") runAiForLead(l);
    else dialLead(l);
    setSecLeft(delay);
  };
  const startQueue = () => {
    if (!leads.length) return;
    setRunning(true);
    triggerCurrent(leads[idx]);
  };
  const advance = async (outcome = "Called", skip = false) => {
    if (cur && !skip) {
      setDoneMap((m) => ({ ...m, [cur.id]: outcome }));
      const conv = aiTurns
        .map(
          (t) =>
            `${t.role === "assistant" ? "AI Agent" : "Customer"}: ${t.content}`,
        )
        .join("\n");
      const via = assignedAgent
        ? ` [${assignedAgent.name}: ${assignedAgent.phone}]`
        : "";
      const msg = `Auto Call (${outcome})${via}${note ? ": " + note : ""}${conv ? "\n" + conv : ""}`;
      try {
        await crm.logAct?.(cur.id, "call", msg);
      } catch {}
    } else if (cur && skip) {
      setDoneMap((m) => ({ ...m, [cur.id]: "Skipped" }));
    }
    setNote("");
    setAiTurns([]);
    setReplyMsg("");
    setReadyConn(false);
    const next = idx + 1;
    setIdx(next);
    if (next >= total) {
      setRunning(false);
      setSecLeft(0);
      toast.success(`Auto Call completed (${total} leads)`);
    } else if (running) {
      triggerCurrent(leads[next]);
    }
  };
  useEffect(() => {
    if (!running || finished || rec || bz || mode === "ai_exotel") return;
    if (secLeft <= 0) {
      advance("Auto-dialed");
      return;
    }
    const t = setTimeout(() => setSecLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [running, secLeft, finished, rec, bz, mode]);
  const isAiMode = mode === "ai" || mode === "ai_exotel";
  return (
    <Modal
      title={`Auto Call Queue (${Math.min(idx + 1, total)}/${total})`}
      wide
      onClose={() => {
        if (rec) mrRef.current?.stop();
        setRunning(false);
        audioRef.current?.pause();
        onClose();
      }}
    >
      <div className="row g-2 mb-3">
        <div className="col-sm-7">
          <Field l="Auto Call Mode">
            <DynamicSelect
              disabled={running}
              ariaLabel="Auto Call Mode"
              value={mode}
              onChange={setMode}
              options={[
                { value: "ai_exotel", label: "AI Screening First → Connect Sales (Exotel)" },
                { value: "exotel", label: "Direct Exotel Cloud Call (Android + iPhone)" },
                { value: "dialer", label: "Phone Auto Dialer (tel: + Callyzer)" },
                { value: "ai", label: "Sarvam AI Voice Agent Only" },
              ]}
            />
          </Field>
        </div>
        <div className="col-sm-5">
          <Field l="Auto-Next Delay">
            <DynamicSelect
              ariaLabel="Auto-Next Delay"
              value={String(delay)}
              onChange={(val) => {
                const v = +val;
                setDelay(v);
                if (running) setSecLeft(v);
              }}
              options={[
                { value: "10", label: "10 sec" },
                { value: "20", label: "20 sec" },
                { value: "30", label: "30 sec" },
                { value: "45", label: "45 sec" },
                { value: "60", label: "60 sec" },
              ]}
            />
          </Field>
        </div>
        {(mode === "exotel" || mode === "ai_exotel") && (
          <div className="col-12">
            <Field l="Sales Team Numbers to Connect (multi-select — rotates across selected)">
              <div className="d-flex flex-wrap gap-2 align-items-center p-2 rounded border bg-light">
                {salesList.map((s) => (
                  <label
                    key={s.phone}
                    className="d-inline-flex align-items-center gap-1 px-2 py-1 rounded bg-white border mb-0"
                    style={{ cursor: "pointer", fontSize: 13 }}
                  >
                    <input
                      type="checkbox"
                      checked={selNums.includes(s.phone)}
                      onChange={() => toggleSales(s.phone)}
                      style={{
                        width: 16,
                        height: 16,
                        accentColor: "#e41f07",
                        appearance: "auto",
                        WebkitAppearance: "checkbox",
                      }}
                    />
                    <span>
                      <b>{s.name}</b>{" "}
                      <small className="text-muted">({s.phone})</small>
                    </span>
                  </label>
                ))}
                <label
                  className="d-inline-flex align-items-center gap-1 px-2 py-1 rounded bg-white border mb-0"
                  style={{ cursor: "pointer", fontSize: 13 }}
                >
                  <input
                    type="checkbox"
                    checked={useOther}
                    onChange={(e) => setUseOther(e.target.checked)}
                    style={{
                      width: 16,
                      height: 16,
                      accentColor: "#e41f07",
                      appearance: "auto",
                      WebkitAppearance: "checkbox",
                    }}
                  />
                  <span>
                    <b>Other Number</b>
                  </span>
                </label>
                {useOther && (
                  <input
                    className="form-control form-control-sm"
                    style={{ maxWidth: 170 }}
                    placeholder="10-digit number"
                    value={otherPhone}
                    onChange={(e) => setOtherPhone(e.target.value)}
                  />
                )}
              </div>
            </Field>
          </div>
        )}
        {isAiMode && (
          <>
            <div className="col-sm-3">
              <Field l="Language">
                <DynamicSelect
                  ariaLabel="Language"
                  value={vLang}
                  onChange={setVLang}
                  options={[
                    { value: "hi-IN", label: "Hindi / Hinglish" },
                    { value: "en-IN", label: "Indian English" },
                  ]}
                />
              </Field>
            </div>
            <div className="col-sm-3">
              <Field l="Voice">
                <DynamicSelect
                  ariaLabel="Voice"
                  value={speaker}
                  onChange={setSpeaker}
                  options={["priya", "shubh", "ritu", "aditya", "kavya", "rahul"].map(
                    (s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }),
                  )}
                />
              </Field>
            </div>
            <div className="col-sm-6">
              <Field l="Call Topic (optional)">
                <input
                  className="form-control"
                  placeholder="Auto asks software requirement & ad/reference…"
                  value={aiTopic}
                  onChange={(e) => setAiTopic(e.target.value)}
                />
              </Field>
            </div>
          </>
        )}
      </div>
      {cur && !finished ? (
        <div className="p-3 rounded border bg-light mb-3">
          <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
            <div>
              <h5 className="mb-0">{cur.name}</h5>
              <small className="text-muted">
                +91 {last10(cur.phone)} · {cur.stage} · {cur.owner}
                {assignedAgent
                  ? ` → Connect: ${assignedAgent.name} (${assignedAgent.phone})`
                  : ""}
              </small>
            </div>
            <span
              className={`badge ${running ? "badge-soft-success" : "badge-soft-warning"}`}
            >
              {rec
                ? "Listening…"
                : bz
                  ? "Working…"
                  : mode === "ai_exotel" && running
                    ? "AI Screening"
                    : running
                      ? `Next in ${secLeft}s`
                      : "Paused"}
            </span>
          </div>
          {isAiMode && aiTurns.length > 0 && (
            <div
              className="p-2 rounded bg-white border mb-2"
              style={{ maxHeight: 150, overflowY: "auto", fontSize: 13 }}
            >
              {aiTurns.map((t, i) => (
                <div
                  key={i}
                  className="mb-1 d-flex justify-content-between align-items-start gap-2"
                >
                  <div>
                    <b>{t.role === "assistant" ? "AI" : "Customer"}:</b>{" "}
                    <span>{t.content}</span>
                  </div>
                  {t.audio && (
                    <button
                      type="button"
                      className="btn btn-sm py-0 px-1 btn-outline-light"
                      onClick={() => playAudio(t.audio)}
                      title="Replay voice"
                    >
                      <i className="ti ti-volume" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {isAiMode && (
            <div className="d-flex gap-2 mb-2">
              <button
                type="button"
                data-sound="none"
                className={`btn btn-sm ${rec ? "btn-danger" : "btn-outline-success"}`}
                disabled={bz}
                onClick={toggleMic}
              >
                <i
                  className={`ti ${rec ? "ti-player-stop" : "ti-microphone"} me-1`}
                />
                {rec ? "Stop & Send" : "Record Reply"}
              </button>
              <input
                className="form-control form-control-sm"
                placeholder="Or type customer reply / requirement…"
                value={replyMsg}
                onChange={(e) => setReplyMsg(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !bz && !rec)
                    sendCustomerTurn({ text: replyMsg });
                }}
              />
              <button
                type="button"
                data-sound="none"
                className="btn btn-sm btn-primary"
                disabled={bz || rec || !replyMsg.trim()}
                onClick={() => sendCustomerTurn({ text: replyMsg })}
              >
                Send
              </button>
            </div>
          )}
          <input
            className="form-control form-control-sm mb-2"
            placeholder="Optional quick call note…"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="d-flex flex-wrap gap-2">
            {!running ? (
              <button
                type="button"
                data-sound="none"
                className="btn btn-success btn-sm"
                onClick={startQueue}
              >
                <i className="ti ti-player-play me-1" />
                {idx === 0 && !Object.keys(doneMap).length
                  ? "Start Auto Call"
                  : "Resume Auto Call"}
              </button>
            ) : (
              <button
                type="button"
                data-sound="none"
                className="btn btn-warning btn-sm"
                onClick={() => setRunning(false)}
              >
                <i className="ti ti-player-pause me-1" />
                Pause
              </button>
            )}
            {mode === "ai_exotel" && (
              <button
                type="button"
                data-sound="none"
                className={`btn btn-sm ${readyConn ? "btn-success" : "btn-outline-primary"}`}
                disabled={bz || !assignedAgent}
                onClick={() => runExotelForLead(cur)}
              >
                <i className="ti ti-phone-call me-1" />
                Connect to {assignedAgent?.name || "Sales"} (Exotel)
              </button>
            )}
            <button
              type="button"
              data-sound="none"
              className="btn btn-outline-light btn-sm"
              onClick={() => triggerCurrent(cur)}
            >
              <i className="ti ti-refresh me-1" />
              {mode === "ai_exotel" ? "Re-run AI" : "Redial Now"}
            </button>
            <button
              type="button"
              data-sound="none"
              className="btn btn-primary btn-sm"
              onClick={() => advance("Connected")}
            >
              Save & Next
            </button>
            <button
              type="button"
              data-sound="none"
              className="btn btn-outline-light btn-sm"
              onClick={() => advance("No Answer")}
            >
              No Answer & Next
            </button>
            <button
              type="button"
              data-sound="none"
              className="btn btn-outline-light btn-sm"
              onClick={() => advance("", true)}
            >
              Skip
            </button>
          </div>
        </div>
      ) : (
        <div className="alert alert-success py-2 mb-3">
          All {total} selected leads have been processed.
        </div>
      )}
      <div
        className="border rounded"
        style={{ maxHeight: 200, overflowY: "auto" }}
      >
        {leads.map((l, i) => {
          const st =
            doneMap[l.id] || (i === idx && running ? "Calling" : "Pending");
          return (
            <div
              key={l.id}
              className={`d-flex justify-content-between align-items-center px-2 py-1 border-bottom ${i === idx ? "bg-light fw-medium" : ""}`}
              style={{ fontSize: 13 }}
            >
              <span>
                {i + 1}. {l.name}{" "}
                <small className="text-muted">({last10(l.phone)})</small>
              </span>
              <span
                className={`badge ${st === "Calling" ? "badge-soft-success" : st === "Skipped" ? "badge-soft-secondary" : st === "Pending" ? "badge-soft-warning" : "badge-soft-info"}`}
              >
                {st}
              </span>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

export function MeetModal({
  lead,
  phone = "",
  name = "",
  email = "",
  crm,
  onClose,
  onScheduled,
}) {
  const initPhone = last10(lead?.phone || phone);
  const initName = lead?.name || name || initPhone || "Client";
  const [title, setTitle] = useState(`Project Discussion — ${initName}`);
  const [date, setDate] = useState(day());
  const [time, setTime] = useState(() => {
    const ist = new Date(Date.now() + 19800000 + 3600000);
    return `${String(ist.getUTCHours()).padStart(2, "0")}:00`;
  });
  const [durationMin, setDurationMin] = useState(30);
  const [mail, setMail] = useState(lead?.email || email || "");
  const [note, setNote] = useState("");
  const [bz, setBz] = useState(false);
  const [showEmailInfo, setShowEmailInfo] = useState(false);
  const [err, setErr] = useState("");

  const submit = async () => {
    if (!date) return setErr("Please select a meeting date");
    if (!time) return setErr("Please select a meeting time");
    const cleanMail = mail.trim();
    if (cleanMail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanMail)) {
      return setErr("Enter a valid email address or leave email blank");
    }
    setBz(true);
    setErr("");
    try {
      const r = await crm.api("/meet", {
        method: "POST",
        body: {
          leadId: lead?.id || "",
          phone: initPhone,
          name: initName,
          email: cleanMail,
          title: title.trim() || `Project Discussion — ${initName}`,
          date,
          time,
          durationMin: Number(durationMin) || 30,
          note: note.trim(),
        },
      });
      playAdd();
      const channels = [r.waSent ? "WhatsApp" : "", r.emailed ? "Email" : ""]
        .filter(Boolean)
        .join(" & ");
      toast.success(
        `Google Meet created & added to Calendar${channels ? ` · Sent via ${channels}` : ""}`,
      );
      if (initPhone.length === 10 && !r.waSent && r.waError) {
        toast.error(`Meet created on Calendar, WhatsApp failed: ${r.waError}`);
      }
      if (cleanMail && !r.emailed && r.emailError) {
        toast.error(`Meet created on Calendar, Email failed: ${r.emailError}`);
      }
      crm.refresh?.();
      onScheduled?.(r);
      onClose();
    } catch (e) {
      const msg = e?.msg || e?.message || "Failed to create Google Meet";
      setErr(msg);
      toast.error(msg);
    }
    setBz(false);
  };

  return (
    <Modal
      title={`Schedule Google Meet — ${initName}`}
      onClose={() => !bz && onClose()}
    >
      <div className="alert alert-info py-2 mb-3 fs-13 d-flex align-items-center gap-2">
        <i className="ti ti-video text-primary fs-18" />
        <span>
          Creates a Google Calendar event with a Google Meet link and sends it
          to the client.
        </span>
      </div>
      <Field l="Meeting Title *">
        <input
          className="form-control"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Project Discussion"
        />
      </Field>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
          gap: 10,
        }}
      >
        <Field l="Date *">
          <input
            type="date"
            className="form-control"
            min={day()}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
        <Field l="Time (IST) *">
          <input
            type="time"
            className="form-control"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </Field>
        <Field l="Duration">
          <DynamicSelect
            ariaLabel="Meeting Duration"
            value={String(durationMin)}
            onChange={(v) => setDurationMin(Number(v))}
            options={[
              { value: "15", label: "15 min" },
              { value: "30", label: "30 min" },
              { value: "45", label: "45 min" },
              { value: "60", label: "60 min" },
            ]}
          />
        </Field>
      </div>
      <Field
        l={
          <span className="d-inline-flex align-items-center gap-1 position-relative">
            <span>Client Email (Optional)</span>
            <button
              type="button"
              className="btn btn-link p-0 border-0 text-muted d-inline-flex align-items-center"
              style={{ lineHeight: 1 }}
              aria-label="Client email info"
              onMouseEnter={() => setShowEmailInfo(true)}
              onMouseLeave={() => setShowEmailInfo(false)}
              onClick={(e) => {
                e.preventDefault();
                setShowEmailInfo((v) => !v);
              }}
            >
              <i className="ti ti-info-circle fs-15 text-primary" />
            </button>
            {showEmailInfo && (
              <span
                className="shadow-sm rounded-2 px-2 py-1"
                style={{
                  position: "absolute",
                  bottom: "100%",
                  left: 0,
                  marginBottom: 6,
                  zIndex: 10090,
                  background: "#0f172a",
                  color: "#ffffff",
                  fontSize: 11.5,
                  fontWeight: 500,
                  whiteSpace: "nowrap",
                  pointerEvents: "none",
                }}
              >
                If left blank, the meeting link will only be sent via WhatsApp.
              </span>
            )}
          </span>
        }
      >
        <input
          type="email"
          className="form-control"
          value={mail}
          onChange={(e) => setMail(e.target.value)}
          placeholder="client@example.com (optional)"
        />
      </Field>
      <Field l="Agenda / Note (Optional)">
        <textarea
          className="form-control"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Demo, pricing discussion, etc."
        />
      </Field>
      {err && <p className="text-danger fw-medium mb-2">{err}</p>}
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2">
        <button
          type="button"
          className="btn btn-outline-primary btn-sm"
          disabled={bz}
          onClick={async () => {
            setBz(true);
            setErr("");
            try {
              const r = await crm.api("/book", {
                method: "POST",
                body: {
                  leadId: lead?.id || "",
                  phone: initPhone,
                  name: initName,
                  email: mail.trim(),
                  topic: title.trim() || "Project Demo & Discussion",
                },
              });
              if (r?.url) {
                await navigator.clipboard?.writeText?.(r.url).catch(() => {});
                toast.success(`Booking link copied: ${r.url}`);
              }
            } catch (e) {
              setErr(e?.msg || "Failed to generate booking link");
            }
            setBz(false);
          }}
        >
          <i className="ti ti-link me-1" />
          Copy Self-Book Link
        </button>
        <div className="d-flex justify-content-end gap-2">
          <button
            type="button"
            className="btn btn-outline-light shadow"
            disabled={bz}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            data-sound="none"
            className="btn btn-primary"
            disabled={bz}
            onClick={submit}
          >
            <i className="ti ti-video me-1" />
            {bz ? "Creating Meet & Sending…" : "Create & Send Meet"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function MergeLeadsModal({
  primary,
  secondary,
  crm,
  onClose,
  onMerged,
}) {
  const [keepId, setKeepId] = useState(primary?.id || "");
  const [bz, setBz] = useState(false);
  const [err, setErr] = useState("");
  if (!primary || !secondary) return null;
  const p = keepId === primary.id ? primary : secondary;
  const s = keepId === primary.id ? secondary : primary;

  const mergeNow = async () => {
    setBz(true);
    setErr("");
    try {
      await crm.api("/leads/merge", {
        method: "POST",
        body: { primaryId: p.id, secondaryId: s.id },
      });
      toast.success(`Merged "${s.name}" into "${p.name}"`);
      crm.refresh?.();
      onMerged?.(p);
      onClose();
    } catch (e) {
      const m = e?.msg || e?.message || "Merge failed";
      setErr(m);
      toast.error(m);
    }
    setBz(false);
  };

  return (
    <Modal title="Merge Leads Preview" wide onClose={() => !bz && onClose()}>
      <div className="alert alert-warning py-2 mb-3 fs-13">
        <i className="ti ti-git-merge me-1" />
        Choose which lead to <b>Keep (Primary)</b>. All activities, payments,
        invoices, calls, and WhatsApp history from the other lead will be moved
        into it, and the duplicate will be removed.
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
          gap: 12,
        }}
      >
        {[primary, secondary].map((l) => {
          const isKeep = keepId === l.id;
          return (
            <div
              key={l.id}
              className={`p-3 rounded border crm-click ${isKeep ? "border-primary bg-light" : ""}`}
              onClick={() => setKeepId(l.id)}
            >
              <div className="d-flex justify-content-between align-items-center mb-2">
                <span className="fw-bold">{l.name}</span>
                <span
                  className={`badge ${isKeep ? "badge-soft-success" : "badge-soft-secondary"}`}
                >
                  {isKeep ? "Keep (Primary)" : "Merge & Remove"}
                </span>
              </div>
              <div className="small text-muted">
                Phone: <b className="text-dark">{l.phone}</b>
              </div>
              <div className="small text-muted">
                Email: <b className="text-dark">{l.email || "-"}</b>
              </div>
              <div className="small text-muted">
                Stage: <b className="text-dark">{l.stage}</b> · Owner:{" "}
                <b className="text-dark">{l.owner}</b>
              </div>
              <div className="small text-muted">
                Value:{" "}
                <b className="text-dark">
                  ₹{Number(l.value || 0).toLocaleString("en-IN")}
                </b>
              </div>
            </div>
          );
        })}
      </div>
      {err && <p className="text-danger fw-medium mt-2 mb-0">{err}</p>}
      <div className="d-flex justify-content-end gap-2 mt-3">
        <button
          type="button"
          className="btn btn-outline-light shadow"
          disabled={bz}
          onClick={onClose}
        >
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-danger"
          disabled={bz}
          onClick={mergeNow}
        >
          <i className="ti ti-git-merge me-1" />
          {bz ? "Merging…" : `Confirm Merge into "${p.name}"`}
        </button>
      </div>
    </Modal>
  );
}

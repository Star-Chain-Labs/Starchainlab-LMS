"use client";
import { useEffect, useState } from "react";
import { STAGES } from "../lib/store";
import { toast } from "../lib/toast";
import { Modal, Field, DynamicSelect, Btn, Pri } from "./ui";

const TONE_OPTS = [
  { value: "hinglish_friendly", label: "Hinglish Friendly (Warm & Natural)" },
  { value: "professional_formal", label: "Professional Formal (Corporate)" },
  { value: "hindi_warm", label: "Hindi Warm (Polite Roman Hindi)" },
  { value: "english_concise", label: "English Concise (Direct & Crisp)" },
];

const ACTION_OPTS = [
  { value: "", label: "No extra action" },
  { value: "WANTS_SALES", label: "Hand off to Sales Team" },
  { value: "SEND_QR", label: "Send Payment QR" },
  { value: "OPT_OUT", label: "Mark Opt-Out" },
];

const EMPTY_PERSONA = () => ({
  id: `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  type: "",
  howToTalk: "",
  goal: "",
});

const EMPTY_RULE = () => ({
  id: `r_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  when: "",
  replyGuide: "",
  action: "",
});

const EMPTY_DEMO = () => ({
  id: `d_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  title: "",
  url: "",
  username: "",
  password: "",
  notes: "",
});

export default function WaAiPlaybookModal({ crm, onClose }) {
  const [tab, setTab] = useState("behavior");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [enabled, setEnabled] = useState(true);
  const [tone, setTone] = useState("hinglish_friendly");
  const [customInstructions, setCustomInstructions] = useState("");
  const [neverSay, setNeverSay] = useState("");
  const [customerPersonas, setCustomerPersonas] = useState([EMPTY_PERSONA()]);
  const [replyRules, setReplyRules] = useState([EMPTY_RULE()]);
  const [stageRules, setStageRules] = useState([]);
  const [demoLinks, setDemoLinks] = useState([EMPTY_DEMO()]);

  // Sandbox test state
  const [testMsg, setTestMsg] = useState("");
  const [testName, setTestName] = useState("Rahul");
  const [testStage, setTestStage] = useState("New");
  const [testing, setTesting] = useState(false);
  const [testReply, setTestReply] = useState("");

  useEffect(() => {
    let live = true;
    crm
      .api("/settings")
      .then((s) => {
        if (!live) return;
        const pb = s?.waAiPlaybook;
        if (pb) {
          setEnabled(pb.enabled !== false);
          setTone(pb.tone || "hinglish_friendly");
          setCustomInstructions(pb.customInstructions || "");
          setNeverSay(pb.neverSay || "");
          setCustomerPersonas(
            pb.customerPersonas?.length ? pb.customerPersonas : [EMPTY_PERSONA()],
          );
          setReplyRules(pb.replyRules?.length ? pb.replyRules : [EMPTY_RULE()]);
          setStageRules(Array.isArray(pb.stageRules) ? pb.stageRules : []);
          setDemoLinks(pb.demoLinks?.length ? pb.demoLinks : [EMPTY_DEMO()]);
        }
      })
      .catch(() => {})
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [crm]);

  const buildPayload = () => ({
    enabled,
    tone,
    customInstructions,
    neverSay,
    customerPersonas: customerPersonas.filter((p) => p.type.trim() && p.howToTalk.trim()),
    replyRules: replyRules.filter((r) => r.when.trim() && r.replyGuide.trim()),
    stageRules: stageRules.filter((s) => s.stage && s.guidance.trim()),
    demoLinks: demoLinks.filter((d) => d.title.trim() || d.url.trim()),
  });

  const save = async () => {
    setSaving(true);
    try {
      await crm.api("/settings", {
        method: "PUT",
        body: { waAiPlaybook: buildPayload() },
      });
      toast.success("WhatsApp AI Playbook & Context saved!");
      onClose();
    } catch (e) {
      toast.error(e.msg || "Failed to save AI Playbook");
    }
    setSaving(false);
  };

  const runTest = async () => {
    if (!testMsg.trim()) return toast.error("Enter a sample customer message first");
    setTesting(true);
    setTestReply("");
    try {
      const r = await crm.api("/wa-web/ai-test", {
        method: "POST",
        body: {
          message: testMsg,
          leadName: testName || "Rahul",
          stage: testStage || "New",
          playbook: buildPayload(),
        },
      });
      if (r.ok) setTestReply(r.reply || "(Empty reply)");
      else toast.error(r.error || "AI test failed");
    } catch (e) {
      toast.error(e.msg || "Failed to test AI");
    }
    setTesting(false);
  };

  const getStageVal = (st) =>
    stageRules.find((x) => x.stage === st)?.guidance || "";

  const setStageVal = (st, guidance) => {
    setStageRules((prev) => {
      const rest = prev.filter((x) => x.stage !== st);
      return guidance.trim() ? [...rest, { stage: st, guidance }] : rest;
    });
  };

  return (
    <Modal title="WhatsApp AI Context & Playbook (Admin)" onClose={onClose} wide>
      {loading ? (
        <div className="p-4 text-center text-muted">Loading AI Playbook…</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 16, width: "100%" }}>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              paddingBottom: 12,
              borderBottom: "1px solid #e2e8f0",
            }}
          >
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {[
                ["behavior", "Behavior & Tone"],
                ["personas", `Customer Types (${customerPersonas.filter((p) => p.type.trim()).length})`],
                ["rules", `When → Reply (${replyRules.filter((r) => r.when.trim()).length})`],
                ["demos", `Demo Links (${demoLinks.filter((d) => d.title.trim() || d.url.trim()).length})`],
                ["stages", "Stages & Test AI"],
              ].map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  className={`btn btn-sm ${tab === k ? "btn-primary" : "btn-outline-light text-dark border"}`}
                  style={{ whiteSpace: "nowrap" }}
                  onClick={() => setTab(k)}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <label
              className="mb-0 small fw-medium"
              style={{ display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer", whiteSpace: "nowrap" }}
            >
              <input
                type="checkbox"
                className="form-check-input m-0"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              Playbook Active
            </label>
          </div>

          {tab === "behavior" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 14, width: "100%" }}>
              <div style={{ maxWidth: 380, width: "100%" }}>
                <Field l="Conversation Tone & Language">
                  <DynamicSelect
                    value={tone}
                    onChange={setTone}
                    options={TONE_OPTS}
                  />
                </Field>
              </div>
              <Field l="Admin Instructions (AI ko samjhayein kaise baat karni hai)">
                <textarea
                  className="form-control"
                  style={{ width: "100%" }}
                  rows={4}
                  placeholder="Example: Pehle client ka business/requirement samjho, phir relevant solution suggest karo. Agar budget kam ho to MVP option batao. Har reply chhota (2-4 lines) aur action-oriented rakho."
                  value={customInstructions}
                  onChange={(e) => setCustomInstructions(e.target.value)}
                />
              </Field>
              <Field l="Never Say / Guardrails (AI ko kya bilkul nahi bolna hai)">
                <textarea
                  className="form-control"
                  style={{ width: "100%" }}
                  rows={2}
                  placeholder="Example: Kabhi bhi bina approval 20% se zyada discount mat bolna, aur fixed 7-day delivery promise mat karna."
                  value={neverSay}
                  onChange={(e) => setNeverSay(e.target.value)}
                />
              </Field>
            </div>
          )}

          {tab === "personas" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10, width: "100%" }}>
              <small className="text-muted">
                Define karein ki kis type ke customer se kis tarah baat karni hai:
              </small>
              {customerPersonas.map((p, idx) => (
                <div key={p.id} className="border rounded p-2 bg-light-subtle">
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                      gap: 8,
                      alignItems: "center",
                    }}
                  >
                    <input
                      className="form-control form-control-sm"
                      placeholder="Customer Type (e.g. Startup Founder)"
                      value={p.type}
                      onChange={(e) =>
                        setCustomerPersonas((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, type: e.target.value } : x)),
                        )
                      }
                    />
                    <input
                      className="form-control form-control-sm"
                      placeholder="How to talk (e.g. Fast, ROI & MVP timeline focus)"
                      value={p.howToTalk}
                      onChange={(e) =>
                        setCustomerPersonas((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, howToTalk: e.target.value } : x)),
                        )
                      }
                    />
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <input
                        className="form-control form-control-sm"
                        placeholder="Goal (e.g. Book Demo)"
                        value={p.goal}
                        onChange={(e) =>
                          setCustomerPersonas((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, goal: e.target.value } : x)),
                          )
                        }
                      />
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger flex-shrink-0"
                        title="Remove"
                        onClick={() =>
                          setCustomerPersonas((prev) =>
                            prev.length > 1 ? prev.filter((_, i) => i !== idx) : [EMPTY_PERSONA()],
                          )
                        }
                      >
                        <i className="ti ti-trash" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
              <div>
                <Btn i="plus" onClick={() => setCustomerPersonas((prev) => [...prev, EMPTY_PERSONA()])}>
                  Add Customer Type
                </Btn>
              </div>
            </div>
          )}

          {tab === "rules" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10, width: "100%" }}>
              <small className="text-muted">
                Kab kya reply dena hai — specific situations ke liye exact instructions set karein:
              </small>
              {replyRules.map((r, idx) => (
                <div key={r.id} className="border rounded p-2 bg-light-subtle">
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                      gap: 8,
                      alignItems: "center",
                    }}
                  >
                    <input
                      className="form-control form-control-sm"
                      placeholder="When customer says (e.g. Price zyada hai)"
                      value={r.when}
                      onChange={(e) =>
                        setReplyRules((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, when: e.target.value } : x)),
                        )
                      }
                    />
                    <input
                      className="form-control form-control-sm"
                      placeholder="Reply guidance (e.g. EMI / Phase-1 MVP plan offer karo)"
                      value={r.replyGuide}
                      onChange={(e) =>
                        setReplyRules((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, replyGuide: e.target.value } : x)),
                        )
                      }
                    />
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <DynamicSelect
                          value={r.action || ""}
                          onChange={(val) =>
                            setReplyRules((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, action: val } : x)),
                            )
                          }
                          options={ACTION_OPTS}
                        />
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger flex-shrink-0"
                        title="Remove"
                        onClick={() =>
                          setReplyRules((prev) =>
                            prev.length > 1 ? prev.filter((_, i) => i !== idx) : [EMPTY_RULE()],
                          )
                        }
                      >
                        <i className="ti ti-trash" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
              <div>
                <Btn i="plus" onClick={() => setReplyRules((prev) => [...prev, EMPTY_RULE()])}>
                  Add Reply Rule
                </Btn>
              </div>
            </div>
          )}

          {tab === "demos" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10, width: "100%" }}>
              <small className="text-muted">
                Yahan apne products/softwares ke Demo Links aur Demo ID / Password add karein — AI WhatsApp chat aur call par sirf yahi verified demo details share karega:
              </small>
              {demoLinks.map((d, idx) => (
                <div key={d.id} className="border rounded p-2 bg-light-subtle">
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                      gap: 8,
                      alignItems: "center",
                    }}
                  >
                    <input
                      className="form-control form-control-sm"
                      placeholder="Demo Name / Product (e.g. E-Commerce Admin)"
                      value={d.title}
                      onChange={(e) =>
                        setDemoLinks((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)),
                        )
                      }
                    />
                    <input
                      className="form-control form-control-sm"
                      placeholder="Demo Link URL (https://...)"
                      value={d.url}
                      onChange={(e) =>
                        setDemoLinks((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, url: e.target.value } : x)),
                        )
                      }
                    />
                    <input
                      className="form-control form-control-sm"
                      placeholder="Demo ID / Username"
                      value={d.username}
                      onChange={(e) =>
                        setDemoLinks((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, username: e.target.value } : x)),
                        )
                      }
                    />
                    <input
                      className="form-control form-control-sm"
                      placeholder="Demo Password"
                      value={d.password}
                      onChange={(e) =>
                        setDemoLinks((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, password: e.target.value } : x)),
                        )
                      }
                    />
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <input
                        className="form-control form-control-sm"
                        placeholder="Notes (optional, e.g. Admin Panel)"
                        value={d.notes}
                        onChange={(e) =>
                          setDemoLinks((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, notes: e.target.value } : x)),
                          )
                        }
                      />
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger flex-shrink-0"
                        title="Remove"
                        onClick={() =>
                          setDemoLinks((prev) =>
                            prev.length > 1 ? prev.filter((_, i) => i !== idx) : [EMPTY_DEMO()],
                          )
                        }
                      >
                        <i className="ti ti-trash" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
              <div>
                <Btn i="plus" onClick={() => setDemoLinks((prev) => [...prev, EMPTY_DEMO()])}>
                  Add Demo Link
                </Btn>
              </div>
            </div>
          )}

          {tab === "stages" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 14, width: "100%" }}>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                  gap: 10,
                }}
              >
                {STAGES.filter((s) => s !== "Lost").map((st) => (
                  <Field key={st} l={`Stage: ${st}`}>
                    <input
                      className="form-control form-control-sm"
                      placeholder={`Instructions when lead is in ${st} stage…`}
                      value={getStageVal(st)}
                      onChange={(e) => setStageVal(st, e.target.value)}
                    />
                  </Field>
                ))}
              </div>
              <div className="border rounded p-3 bg-light">
                <h6 className="mb-2 fw-semibold">
                  <i className="ti ti-sparkles text-primary me-1" />
                  Live Test AI Reply (Save se pehle test karein)
                </h6>
                <div
                  className="mb-2"
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                    gap: 8,
                    alignItems: "center",
                  }}
                >
                  <input
                    className="form-control form-control-sm"
                    placeholder="Lead Name"
                    value={testName}
                    onChange={(e) => setTestName(e.target.value)}
                  />
                  <DynamicSelect
                    value={testStage}
                    onChange={setTestStage}
                    options={STAGES.map((s) => ({ value: s, label: `Stage: ${s}` }))}
                  />
                  <Btn i="player-play" disabled={testing} onClick={runTest}>
                    {testing ? "Testing…" : "Test AI Reply"}
                  </Btn>
                </div>
                <textarea
                  className="form-control form-control-sm mb-2"
                  style={{ width: "100%" }}
                  rows={2}
                  placeholder="Sample customer message (e.g. Sir MLM software ka price kya hai aur demo kab milega?)"
                  value={testMsg}
                  onChange={(e) => setTestMsg(e.target.value)}
                />
                {testReply && (
                  <div className="p-2 rounded bg-white border small" style={{ whiteSpace: "pre-wrap" }}>
                    <b className="text-primary d-block mb-1">AI Reply Preview:</b>
                    {testReply}
                  </div>
                )}
              </div>
            </div>
          )}

          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              alignItems: "center",
              gap: 10,
              paddingTop: 12,
              borderTop: "1px solid #e2e8f0",
              flexWrap: "wrap",
            }}
          >
            <Btn onClick={onClose}>Cancel</Btn>
            <Pri disabled={saving} onClick={save}>
              {saving ? "Saving…" : "Save AI Playbook"}
            </Pri>
          </div>
        </div>
      )}
    </Modal>
  );
}

"use client";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { crmCache } from "../lib/waCache";
import { playSync } from "../lib/sound";
import { toast } from "../lib/toast";
import { PageHead, PageSkeleton, Btn } from "./ui";
import BusinessCatalogModal from "./BusinessCatalogModal";
import AiQrModal from "./AiQrModal";
import WaAiPlaybookModal from "./WaAiPlaybookModal";
import AiVoiceSettingsCard from "./AiVoiceSettingsCard";
export default function Integrations({ crm }) {
  const [res, setRes] = useState({}),
    [bz, setBz] = useState(""),
    [e, setE] = useState(""),
    [cat, setCat] = useState(false),
    [pbOpen, setPbOpen] = useState(false),
    [qrOpen, setQrOpen] = useState(false),
    [autoWa, setAutoWa] = useState(false),
    [waSes, setWaSes] = useState(null),
    [gm, setGm] = useState(null),
    [totpCode, setTotpCode] = useState("");
  const [autoAi, setAutoAi] = useState(false),
    [sales, setSales] = useState({
      SALES_1: "",
      SALES_2: "",
      SALES_3: "",
      SALES_4: "",
    }),
    [testNum, setTestNum] = useState(""),
    [testBz, setTestBz] = useState(false);
  const [winCfg, setWinCfg] = useState({
    callWindowStart: "10:00",
    callWindowEnd: "19:00",
    afterHoursWaTemplate: "hello_world",
    afterHoursWaLang: "en",
    afterHoursWaEnabled: true,
  });
  const { data: intRes, error: intErr } = useQuery(
    { queryKey: ["integrations"], queryFn: () => crm.api("/integrations") },
    crmCache,
  );
  const { data: s } = useQuery(
    { queryKey: ["settings"], queryFn: () => crm.api("/settings") },
    crmCache,
  );
  const { data: totpData, refetch: refetchTotp } = useQuery(
    { queryKey: ["totp"], queryFn: () => crm.api("/auth/totp") },
    crmCache,
  );
  const [totpOverride, setTotpOverride] = useState(null);
  const rows = Array.isArray(intRes?.integrations) ? intRes.integrations : null;
  const totp = totpOverride !== null ? totpOverride : totpData || null;
  const setTotp = (v) => setTotpOverride(v);
  useEffect(() => {
    if (!s) return;
    if ("autoWaReply" in s) setAutoWa(!!s.autoWaReply);
    if ("autoAiCallEnabled" in s) setAutoAi(!!s.autoAiCallEnabled);
    setSales({
      SALES_1: s.SALES_1 || "",
      SALES_2: s.SALES_2 || "",
      SALES_3: s.SALES_3 || "",
      SALES_4: s.SALES_4 || "",
    });
    setWinCfg({
      callWindowStart: s.callWindowStart || "10:00",
      callWindowEnd: s.callWindowEnd || "19:00",
      afterHoursWaTemplate: s.afterHoursWaTemplate || "hello_world",
      afterHoursWaLang: s.afterHoursWaLang || "en",
      afterHoursWaEnabled: s.afterHoursWaEnabled !== false,
    });
  }, [s]);
  const ld = async () => {
    crm
      .api("/wa-web/session")
      .then((w) => setWaSes(w))
      .catch(() => setWaSes({ configured: false, offline: true }));
    crm
      .api("/gmail/messages?action=status")
      .then((g) => setGm(g))
      .catch(() => setGm(null));
    refetchTotp();
  };
  const enableTotp = async () => {
    if (totpCode.length !== 6) return toast.error("Enter 6-digit code");
    setBz("totp");
    try {
      await crm.api("/auth/totp", {
        method: "POST",
        body: { action: "enable", code: totpCode },
      });
      setTotp({ enabled: true });
      setTotpCode("");
      toast.success("Microsoft Authenticator enabled!");
    } catch (x) {
      toast.error(x.msg || "Invalid code");
    }
    setBz("");
  };
  const disableTotp = async () => {
    if (!window.confirm("Disable Microsoft Authenticator login?")) return;
    setBz("totp");
    try {
      await crm.api("/auth/totp", {
        method: "POST",
        body: { action: "disable" },
      });
      setTotp(await crm.api("/auth/totp").catch(() => null));
      toast.success("Authenticator disabled");
    } catch (x) {
      toast.error(x.msg || "Failed");
    }
    setBz("");
  };
  const actWaWeb = async (action, extra) => {
    setBz("waweb_" + action);
    try {
      await crm.api("/wa-web/session", {
        method: "POST",
        body: { action, ...extra },
      });
      const w = await crm.api("/wa-web/session").catch(() => null);
      setWaSes(w);
      playSync();
      toast.success(
        action === "logout"
          ? "WhatsApp Web disconnected"
          : "WhatsApp Web setting updated",
      );
    } catch (x) {
      toast.error(x.msg || "Action failed");
    }
    setBz("");
  };
  const toggleAutoWa = async (v) => {
    setAutoWa(v);
    try {
      await crm.api("/settings", { method: "PUT", body: { autoWaReply: v } });
      playSync();
    } catch (x) {
      setAutoWa(!v);
      setE(x.msg || "Failed to update setting");
    }
  };
  const saveQrCfg = async (nextCfg) => {
    const r = await crm.api("/settings", {
      method: "PUT",
      body: { aiQrConfig: nextCfg },
    });
    crmCache.setQueryData(["settings"], r);
    playSync();
    toast.success("Payment QR settings saved!");
  };
  const saveExotelCfg = async () => {
    setBz("save_exo");
    try {
      await crm.api("/settings", {
        method: "PUT",
        body: { autoAiCallEnabled: autoAi, ...sales, ...winCfg },
      });
      playSync();
      toast.success("Sales numbers, hours & AI settings saved");
    } catch (x) {
      toast.error(x.msg || "Failed to save settings");
    }
    setBz("");
  };
  const runTestCall = async () => {
    if (!testNum.trim())
      return toast.error("Enter a 10-digit number to test call");
    setTestBz(true);
    try {
      const r = await crm.api("/exotel/test-call", {
        method: "POST",
        body: { phone: testNum },
      });
      toast.success(`Test call initiated to +91 ${r.to}`);
    } catch (x) {
      toast.error(x.msg || "Test call failed");
    }
    setTestBz(false);
  };
  useEffect(() => {
    ld();
  }, []);
  const test = async (k) => {
    setBz("t" + k);
    try {
      const r = await crm.api("/integrations/test", {
        method: "POST",
        body: { key: k },
      });
      setRes((o) => ({ ...o, [k]: r }));
    } catch (x) {
      setRes((o) => ({
        ...o,
        [k]: { ok: false, error: x.msg || "Test failed" },
      }));
    }
    setBz("");
  };
  const run = async (k, t) => {
    setBz("r" + k);
    try {
      const r = await crm.api("/admin/run", {
        method: "POST",
        body: { task: t },
      });
      const o = r[t];
      if (o?.ok !== false) {
        playSync();
        crm.refresh?.();
      }
      setRes((x) => ({
        ...x,
        [k]:
          o?.ok === false
            ? { ok: false, error: o.error }
            : { ok: true, detail: "Sync: " + JSON.stringify(o).slice(0, 160) },
      }));
    } catch (x) {
      setRes((o) => ({
        ...o,
        [k]: { ok: false, error: x.msg || "Sync failed" },
      }));
    }
    setBz("");
  };
  const cardBodyStyle = {
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
    gap: 12,
    padding: 16,
  };
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return (
    <>
      <PageHead title="Integrations" />
      {(e || intErr?.msg) && (
        <p className="text-danger fw-medium">{e || intErr?.msg}</p>
      )}
      {!rows ? (
        <PageSkeleton />
      ) : (
        <div className="row g-3">
          {waSes && (
            <div className="col-12 col-md-6 col-xl-4">
              <div className="card h-100 mb-0">
                <div className="card-body" style={cardBodyStyle}>
                  <div>
                    <div className="d-flex justify-content-between align-items-center gap-2 flex-wrap mb-2">
                      <h5 className="mb-0">WhatsApp Web (WAHA)</h5>
                      <span
                        className={
                          "badge badge-soft-" +
                          (waSes.status === "WORKING" ? "success" : "warning")
                        }
                      >
                        {waSes.status === "WORKING"
                          ? "Connected"
                          : waSes.offline
                            ? "Server unreachable"
                            : waSes.configured
                              ? "Not linked"
                              : "Not configured"}
                      </span>
                    </div>
                    {waSes.status === "WORKING" && (
                      <small className="text-muted d-block mb-2">
                        Connected: <b>{waSes.me?.name || "WhatsApp"}</b>{" "}
                        {waSes.me?.phone ? `(+${waSes.me.phone})` : ""}
                      </small>
                    )}
                    <div className="p-2 rounded bg-light border">
                      <div className="d-flex align-items-center gap-2 mb-1">
                        <input
                          type="checkbox"
                          id="waweb-ai"
                          checked={!!waSes.ai}
                          disabled={!waSes.configured || !!bz}
                          onChange={(ev) =>
                            actWaWeb("ai", { on: ev.target.checked })
                          }
                          style={{
                            width: 17,
                            height: 17,
                            accentColor: "#16a34a",
                            cursor: "pointer",
                          }}
                        />
                        <label
                          className="fw-medium mb-0"
                          htmlFor="waweb-ai"
                          style={{ cursor: "pointer" }}
                        >
                          AI auto-reply for my leads (All hours)
                        </label>
                      </div>
                      <div className="d-flex align-items-center gap-2 mb-2 mt-2">
                        <input
                          type="checkbox"
                          id="waweb-ai-night"
                          checked={waSes.aiNightEnabled !== false}
                          disabled={!waSes.configured || !!bz}
                          onChange={(ev) =>
                            actWaWeb("ai_night", { on: ev.target.checked })
                          }
                          style={{
                            width: 17,
                            height: 17,
                            accentColor: "#16a34a",
                            cursor: "pointer",
                          }}
                        />
                        <label
                          className="fw-medium mb-0"
                          htmlFor="waweb-ai-night"
                          style={{ cursor: "pointer" }}
                        >
                          Auto AI reply (7:00 PM – 10:00 AM IST)
                        </label>
                        {waSes.aiNight && !waSes.ai && (
                          <span className="badge badge-soft-success ms-auto">
                            Active Now
                          </span>
                        )}
                      </div>
                      <small className="text-muted d-block">
                        Messages new leads assigned to you and answers their
                        replies. Synced with WhatsApp Web settings. If you reply
                        yourself, AI stops for that lead.
                      </small>
                      {waSes.ai && waSes.metaError && (
                        <small className="text-danger d-block mt-1">
                          Meta lead fetch failed: {waSes.metaError}
                        </small>
                      )}
                    </div>
                  </div>
                  <div
                    className="d-flex align-items-center flex-wrap pt-2 border-top"
                    style={{ gap: 8 }}
                  >
                    {waSes.status === "WORKING" && (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger"
                        style={{
                          whiteSpace: "nowrap",
                          border: "1px solid #dc2626",
                          color: "#dc2626",
                        }}
                        disabled={!!bz}
                        onClick={() =>
                          window.confirm("Disconnect this WhatsApp account?") &&
                          actWaWeb("logout")
                        }
                      >
                        <i className="ti ti-logout me-1" />
                        {bz === "waweb_logout"
                          ? "Disconnecting…"
                          : "Disconnect"}
                      </button>
                    )}
                    <a
                      className="btn btn-sm btn-outline-primary"
                      style={{
                        whiteSpace: "nowrap",
                        border: "1px solid #2563eb",
                        color: "#2563eb",
                      }}
                      href="https://dashboard.render.com/billing"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <i className="ti ti-credit-card me-1" />
                      Recharge / upgrade
                    </a>
                  </div>
                </div>
              </div>
            </div>
          )}
          {gm && (
            <div className="col-12 col-md-6 col-xl-4">
              <div className="card h-100 mb-0">
                <div className="card-body" style={cardBodyStyle}>
                  <div>
                    <div className="d-flex justify-content-between align-items-center gap-2 flex-wrap mb-2">
                      <h5 className="mb-0">Gmail (Full Inbox &amp; Login)</h5>
                      <span
                        className={
                          "badge badge-soft-" +
                          (gm.connected ? "success" : "warning")
                        }
                      >
                        {gm.connected
                          ? "Connected"
                          : gm.configured
                            ? "Not connected"
                            : "Needs OAuth keys"}
                      </span>
                    </div>
                    {!gm.configured && (
                      <small className="text-muted d-block mb-2">
                        Add <code>GOOGLE_OAUTH_CLIENT_ID</code> and{" "}
                        <code>GOOGLE_OAUTH_CLIENT_SECRET</code> in env vars.
                      </small>
                    )}
                    {gm.connected && (
                      <small className="text-muted d-block mb-2">
                        Connected: <b>{gm.email}</b>
                      </small>
                    )}
                    {gm.connected &&
                      (gm.calError || gm.hasCalScope === false) && (
                        <div className="alert alert-warning py-2 px-2 small mb-0 mt-2">
                          Google Calendar permission missing — click{" "}
                          <b>Reconnect for Calendar</b> below.
                        </div>
                      )}
                  </div>
                  <div className="d-flex gap-2 flex-wrap pt-2 border-top">
                    {gm.configured && !gm.connected && (
                      <a
                        href="/api/gmail/auth?mode=connect"
                        className="btn btn-sm btn-primary"
                      >
                        <i className="ti ti-mail me-1" />
                        Connect Gmail
                      </a>
                    )}
                    {gm.connected &&
                      (gm.calError || gm.hasCalScope === false) && (
                        <a
                          href="/api/gmail/auth?mode=connect"
                          className="btn btn-sm btn-warning"
                        >
                          <i className="ti ti-calendar-plus me-1" />
                          Reconnect for Calendar
                        </a>
                      )}
                    {gm.connected && (
                      <Btn
                        i="logout"
                        disabled={!!bz}
                        onClick={async () => {
                          await crm.api("/gmail/messages", {
                            method: "POST",
                            body: { action: "disconnect" },
                          });
                          ld();
                        }}
                      >
                        Disconnect Gmail
                      </Btn>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
          {s?.aiQrConfig && (
            <div className="col-12 col-md-6 col-xl-4">
              <div className="card h-100 mb-0">
                <div className="card-body" style={cardBodyStyle}>
                  <div>
                    <div className="d-flex justify-content-between align-items-center gap-2 flex-wrap mb-2">
                      <h5 className="mb-0">Payment QRs (AI &amp; Leads)</h5>
                      <span
                        className={
                          "badge badge-soft-" +
                          (s.aiQrConfig.enabled ? "success" : "secondary")
                        }
                      >
                        {s.aiQrConfig.enabled
                          ? `Enabled · ${(s.aiQrConfig.qrs || []).filter((q) => q.active !== false).length} active`
                          : "Off (Follow-up + Calendar)"}
                      </span>
                    </div>
                    <div className="p-2 rounded bg-light border mb-2">
                      <div className="d-flex align-items-center gap-2 mb-1">
                        <input
                          id="aiqr-card-on"
                          type="checkbox"
                          checked={!!s.aiQrConfig.enabled}
                          disabled={!!bz}
                          onChange={(ev) =>
                            saveQrCfg({
                              ...s.aiQrConfig,
                              enabled: ev.target.checked,
                            }).catch((x) => toast.error(x.msg || "Failed"))
                          }
                          style={{
                            width: 17,
                            height: 17,
                            accentColor: "#16a34a",
                            cursor: "pointer",
                          }}
                        />
                        <label
                          className="fw-medium mb-0"
                          htmlFor="aiqr-card-on"
                          style={{ cursor: "pointer" }}
                        >
                          Allow AI to send Payment QRs
                        </label>
                      </div>
                      <small className="text-muted d-block">
                        OFF: creates Follow-up + Calendar instead of sending QR.
                        ON: sends UPI by default (or BEP20/Token) with priority
                        failover.
                      </small>
                    </div>
                    <div className="d-flex gap-1 flex-wrap">
                      {(s.aiQrConfig.qrs || [])
                        .filter((q) => q.active !== false)
                        .slice(0, 6)
                        .map((q) => (
                          <span key={q.id} className="badge badge-soft-info">
                            #{q.priority} {q.label} ({q.category.toUpperCase()})
                          </span>
                        ))}
                    </div>
                  </div>
                  <div className="pt-2 border-top d-flex gap-2 flex-wrap">
                    <Btn i="qrcode" onClick={() => setQrOpen(true)}>
                      Set / Manage QRs
                    </Btn>
                  </div>
                </div>
              </div>
            </div>
          )}
          {totp && (
            <div className="col-12 col-md-6 col-xl-4">
              <div className="card h-100 mb-0">
                <div className="card-body" style={cardBodyStyle}>
                  <div>
                    <div className="d-flex justify-content-between align-items-center gap-2 flex-wrap mb-2">
                      <h5 className="mb-0">Microsoft Authenticator (2FA)</h5>
                      <span
                        className={
                          "badge badge-soft-" +
                          (totp.enabled ? "success" : "secondary")
                        }
                      >
                        {totp.enabled ? "Enabled" : "Off"}
                      </span>
                    </div>
                    {totp.enabled ? (
                      <p className="text-muted small mb-0">
                        Signed in with email + 6-digit Microsoft Authenticator
                        code.
                      </p>
                    ) : (
                      <>
                        <small className="text-muted d-block mb-2">
                          Scan in Microsoft Authenticator app, then enter the
                          6-digit code:
                        </small>
                        {totp.qr && (
                          <div
                            className="d-flex align-items-center flex-wrap mb-2"
                            style={{ gap: 12 }}
                          >
                            <img
                              src={totp.qr}
                              alt="Authenticator QR"
                              width={96}
                              height={96}
                              className="border rounded p-1 bg-white flex-shrink-0"
                            />
                            <div
                              className="p-2 rounded bg-light border min-width-0"
                              style={{ flex: "1 1 140px" }}
                            >
                              <small className="text-muted d-block mb-1">
                                Secret key:
                              </small>
                              <code
                                style={{ wordBreak: "break-all", fontSize: 11 }}
                              >
                                {totp.secret}
                              </code>
                            </div>
                          </div>
                        )}
                        <div
                          className="d-flex align-items-center flex-wrap"
                          style={{ gap: 8 }}
                        >
                          <input
                            className="form-control form-control-sm"
                            style={{ maxWidth: 130 }}
                            inputMode="numeric"
                            maxLength={6}
                            placeholder="6-digit code"
                            value={totpCode}
                            onChange={(e) =>
                              setTotpCode(e.target.value.replace(/\D/g, ""))
                            }
                          />
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            disabled={!!bz}
                            onClick={enableTotp}
                          >
                            Verify &amp; Enable
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                  {totp.enabled && (
                    <div className="pt-2 border-top">
                      <Btn i="shield-off" disabled={!!bz} onClick={disableTotp}>
                        Disable Authenticator
                      </Btn>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
          {rows
            .filter(
              (r) => r.key !== "whatsapp" /* Meta WhatsApp Cloud API hidden */,
            )
            .map((r) => {
              const x = res[r.key];
              const wide = r.key === "exotel" || r.key === "whatsapp";
              return (
                <div
                  key={r.key}
                  className={`col-12 col-md-6 ${wide ? "col-xl-6" : "col-xl-4"}`}
                >
                  <div className="card h-100 mb-0">
                    <div className="card-body" style={cardBodyStyle}>
                      <div>
                        <div className="d-flex justify-content-between align-items-center gap-2 flex-wrap mb-2">
                          <h5 className="mb-0">{r.name}</h5>
                          <span
                            className={
                              "badge badge-soft-" +
                              (r.connected ? "success" : "warning")
                            }
                          >
                            {r.connected ? "Connected" : "Not connected"}
                          </span>
                        </div>
                        {!r.connected && (
                          <small
                            className="text-muted d-block mb-2"
                            style={{ wordBreak: "break-word" }}
                          >
                            Missing in .env: <code>{r.missing.join(", ")}</code>
                          </small>
                        )}
                        {r.key === "whatsapp" && (
                          <div className="mb-2">
                            <small
                              className="text-muted d-block mb-1"
                              style={{ wordBreak: "break-all" }}
                            >
                              Webhook URL:{" "}
                              <code>{origin}/api/webhooks/whatsapp</code>{" "}
                              (fields: messages, smb_message_echoes)
                            </small>
                            <div
                              className="form-check d-flex align-items-center gap-2 mb-1"
                              style={{ paddingLeft: 0 }}
                            >
                              <input
                                id="au-exowa"
                                type="checkbox"
                                checked={autoWa}
                                disabled={!r.connected}
                                onChange={(ev) =>
                                  toggleAutoWa(ev.target.checked)
                                }
                                style={{
                                  width: 18,
                                  height: 18,
                                  accentColor: "#e41f07",
                                  appearance: "auto",
                                  WebkitAppearance: "checkbox",
                                  cursor: r.connected
                                    ? "pointer"
                                    : "not-allowed",
                                  opacity: r.connected ? 1 : 0.5,
                                }}
                              />
                              <label
                                className="form-check-label mb-0"
                                htmlFor="au-exowa"
                                style={{
                                  cursor: r.connected
                                    ? "pointer"
                                    : "not-allowed",
                                }}
                              >
                                Auto-reply on WhatsApp during business hours too
                              </label>
                            </div>
                            <div
                              className="form-check d-flex align-items-center gap-2 mb-2"
                              style={{ paddingLeft: 0 }}
                            >
                              <input
                                id="au-afterwa"
                                type="checkbox"
                                checked={winCfg.afterHoursWaEnabled}
                                onChange={(ev) =>
                                  setWinCfg((w) => ({
                                    ...w,
                                    afterHoursWaEnabled: ev.target.checked,
                                  }))
                                }
                                style={{
                                  width: 18,
                                  height: 18,
                                  accentColor: "#e41f07",
                                  appearance: "auto",
                                  WebkitAppearance: "checkbox",
                                  cursor: "pointer",
                                }}
                              />
                              <label
                                className="form-check-label mb-0"
                                htmlFor="au-afterwa"
                                style={{ cursor: "pointer" }}
                              >
                                After-hours WhatsApp AI chat (
                                {winCfg.callWindowEnd}–{winCfg.callWindowStart}{" "}
                                IST)
                              </label>
                            </div>
                            <div className="row g-2 mb-2">
                              <div className="col-12 col-sm-6">
                                <input
                                  className="form-control form-control-sm"
                                  placeholder="Template name (e.g. hello_world)"
                                  value={winCfg.afterHoursWaTemplate}
                                  onChange={(ev) =>
                                    setWinCfg((w) => ({
                                      ...w,
                                      afterHoursWaTemplate: ev.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div className="col-6 col-sm-3">
                                <input
                                  className="form-control form-control-sm"
                                  placeholder="Lang (en)"
                                  value={winCfg.afterHoursWaLang}
                                  onChange={(ev) =>
                                    setWinCfg((w) => ({
                                      ...w,
                                      afterHoursWaLang: ev.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div className="col-6 col-sm-3">
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline-primary w-100"
                                  style={{
                                    border: "1px solid #2563eb",
                                    color: "#2563eb",
                                  }}
                                  disabled={!!bz}
                                  onClick={saveExotelCfg}
                                >
                                  Save
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                        {r.key === "sheet" && (
                          <div className="mb-2">
                            <div
                              className="form-check d-flex align-items-center gap-2 mb-1"
                              style={{ paddingLeft: 0 }}
                            >
                              <input
                                id="au-sheet"
                                type="checkbox"
                                checked={!!crm.auto}
                                disabled={!r.connected}
                                onChange={(ev) =>
                                  crm.setCfg({ auto: ev.target.checked })
                                }
                                style={{
                                  width: 18,
                                  height: 18,
                                  accentColor: "#e41f07",
                                  appearance: "auto",
                                  WebkitAppearance: "checkbox",
                                  cursor: r.connected
                                    ? "pointer"
                                    : "not-allowed",
                                  opacity: r.connected ? 1 : 0.5,
                                }}
                              />
                              <label
                                className="form-check-label mb-0"
                                htmlFor="au-sheet"
                                style={{
                                  cursor: r.connected
                                    ? "pointer"
                                    : "not-allowed",
                                }}
                              >
                                Auto-sync every 5 seconds
                              </label>
                            </div>
                            <small className="text-muted d-block">
                              Last sync: {crm.last || "Never"}
                            </small>
                          </div>
                        )}
                        {r.key === "exotel" && (
                          <div className="mb-3 p-2 rounded border bg-light">
                            <div
                              className="form-check d-flex align-items-center gap-2 mb-2"
                              style={{ paddingLeft: 0 }}
                            >
                              <input
                                id="au-aical"
                                type="checkbox"
                                checked={autoAi}
                                disabled={!r.connected}
                                onChange={(ev) => setAutoAi(ev.target.checked)}
                                style={{
                                  width: 18,
                                  height: 18,
                                  accentColor: "#e41f07",
                                  appearance: "auto",
                                  WebkitAppearance: "checkbox",
                                  cursor: r.connected
                                    ? "pointer"
                                    : "not-allowed",
                                  opacity: r.connected ? 1 : 0.5,
                                }}
                              />
                              <label
                                className="form-check-label mb-0 fw-medium"
                                htmlFor="au-aical"
                              >
                                Auto-call new leads with AI (IST window;
                                WhatsApp after hours)
                              </label>
                            </div>
                            <div className="row g-2 mb-2">
                              <div className="col-6">
                                <small className="text-muted d-block">
                                  Start (IST)
                                </small>
                                <input
                                  type="time"
                                  className="form-control form-control-sm"
                                  value={winCfg.callWindowStart}
                                  onChange={(ev) =>
                                    setWinCfg((w) => ({
                                      ...w,
                                      callWindowStart: ev.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div className="col-6">
                                <small className="text-muted d-block">
                                  End (IST)
                                </small>
                                <input
                                  type="time"
                                  className="form-control form-control-sm"
                                  value={winCfg.callWindowEnd}
                                  onChange={(ev) =>
                                    setWinCfg((w) => ({
                                      ...w,
                                      callWindowEnd: ev.target.value,
                                    }))
                                  }
                                />
                              </div>
                            </div>
                            <div className="row g-2 mb-2">
                              {["SALES_1", "SALES_2", "SALES_3", "SALES_4"].map(
                                (k, i) => (
                                  <div key={k} className="col-12 col-sm-6">
                                    <input
                                      className="form-control form-control-sm"
                                      placeholder={`${k} (10-digit)`}
                                      value={sales[k]}
                                      onChange={(ev) =>
                                        setSales((s) => ({
                                          ...s,
                                          [k]: ev.target.value,
                                        }))
                                      }
                                    />
                                  </div>
                                ),
                              )}
                            </div>
                            <div className="d-flex gap-2 flex-wrap align-items-center">
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                disabled={!!bz}
                                onClick={saveExotelCfg}
                              >
                                {bz === "save_exo"
                                  ? "Saving…"
                                  : "Save Sales Numbers"}
                              </button>
                              <input
                                className="form-control form-control-sm flex-grow-1"
                                style={{ minWidth: 140, maxWidth: 190 }}
                                placeholder="Test call number"
                                value={testNum}
                                onChange={(ev) => setTestNum(ev.target.value)}
                              />
                              <button
                                type="button"
                                className="btn btn-sm btn-success"
                                disabled={testBz || !r.connected}
                                onClick={runTestCall}
                              >
                                <i className="ti ti-phone-call me-1" />
                                {testBz ? "Calling…" : "Test Call"}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                      <div className="pt-2 border-top">
                        <div className="d-flex gap-2 flex-wrap">
                          <Btn
                            i="plug-connected"
                            disabled={!!bz}
                            onClick={() => test(r.key)}
                          >
                            {bz === "t" + r.key ? "Testing…" : "Test"}
                          </Btn>
                          {r.key === "sarvam" && (
                            <>
                              <Btn i="table" onClick={() => setCat(true)}>
                                Business & Product Sheet
                              </Btn>
                              <Btn i="sparkles" onClick={() => setPbOpen(true)}>
                                WhatsApp AI Playbook
                              </Btn>
                            </>
                          )}
                          {r.task && r.connected && (
                            <Btn
                              i="refresh"
                              disabled={!!bz}
                              onClick={() => run(r.key, r.task)}
                            >
                              {bz === "r" + r.key ? "Syncing…" : "Sync now"}
                            </Btn>
                          )}
                          {(r.key === "sheet" || r.key === "drive") &&
                            r.url && (
                              <a
                                href={r.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn btn-sm btn-outline-light shadow"
                              >
                                <i className="ti ti-external-link me-1" />
                                {r.key === "drive"
                                  ? "Open Drive"
                                  : "Open Sheet"}
                              </a>
                            )}
                        </div>
                        {x && (
                          <p
                            className={
                              "mt-2 mb-0 fw-medium " +
                              (x.ok ? "text-success" : "text-danger")
                            }
                          >
                            {x.ok ? "OK — " + (x.detail || "") : x.error}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
        </div>
      )}
      {cat && <BusinessCatalogModal crm={crm} onClose={() => setCat(false)} />}
      {pbOpen && <WaAiPlaybookModal crm={crm} onClose={() => setPbOpen(false)} />}
      <AiVoiceSettingsCard crm={crm} />
      {qrOpen && (
        <AiQrModal
          config={s?.aiQrConfig}
          onSave={saveQrCfg}
          onClose={() => setQrOpen(false)}
        />
      )}
    </>
  );
}

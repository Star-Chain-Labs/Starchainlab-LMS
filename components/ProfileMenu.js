"use client";
import { useEffect, useRef, useState } from "react";
import { isSoundOn, setSoundOn } from "../lib/sound";
import { isTourEnabled, setTourEnabled } from "../lib/dash-tour";
import { Avatar } from "./ui";
import { preloadPage } from "../lib/preload";
export default function ProfileMenu({ crm, go, onLogout, useApi, onStartTour }) {
  const [o, setO] = useState(false),
    [snd, setSnd] = useState(true),
    [tourOn, setTourOn] = useState(true),
    wrap = useRef(null);
  useEffect(() => {
    setSnd(isSoundOn());
    setTourOn(isTourEnabled());
  }, []);
  useEffect(() => {
    if (!o) return;
    const onK = (e) => {
      if (e.key === "Escape" || e.key === "Esc" || e.keyCode === 27)
        setO(false);
    };
    const onM = (e) => {
      if (wrap.current && !wrap.current.contains(e.target)) setO(false);
    };
    document.addEventListener("keydown", onK, true);
    document.addEventListener("mousedown", onM);
    return () => {
      document.removeEventListener("keydown", onK, true);
      document.removeEventListener("mousedown", onM);
    };
  }, [o]);
  if (!crm.me) return null;
  const nav = (p) => {
    setO(false);
    go(p);
  };
  const items = [
    ["dashboard", "Dashboard", "dashboard"],
    ["leads", "Leads", "chart-arcs"],
    ["follow", "Follow-ups", "calendar-time"],
    ["calls", "Calls", "phone-call"],
    ...(crm.isAdmin && useApi
      ? [
          ["users", "Team & Numbers", "user-shield"],
          ["integrations", "Integrations", "settings"],
        ]
      : []),
  ];
  return (
    <div ref={wrap} className="crm-bell-wrap">
      <button
        type="button"
        className="btn btn-outline-light shadow btn-sm crm-profile-btn"
        onClick={() => setO((v) => !v)}
        aria-label="Profile menu"
        aria-expanded={o}
        title={
          crm.impersonatingBy
            ? `Logout as ${crm.me.name} (Return to ${crm.impersonatingBy.name})`
            : crm.me.name
        }
      >
        <span className="crm-profile-ini">
          {(crm.me.name || "U").slice(0, 2).toUpperCase()}
        </span>
        <span className="d-none d-sm-inline fw-medium">{crm.me.name}</span>
        <i className={"ti ti-chevron-" + (o ? "up" : "down") + " fs-13"} />
      </button>
      {o && (
        <div className="card crm-bell-drop crm-profile-drop">
          <div className="card-body p-2">
            <div className="d-flex align-items-center gap-2 px-2 pb-2 mb-1 border-bottom">
              <Avatar n={crm.me.name} />
              <div className="min-width-0">
                <div className="fw-semibold text-truncate fs-14">
                  {crm.me.name}
                </div>
                <small className="text-muted text-capitalize d-block">
                  {crm.me.role}
                </small>
              </div>
            </div>
            {items.map(([k, l, i]) => (
              <button
                key={k}
                type="button"
                className="crm-profile-item"
                onMouseEnter={() => preloadPage(k)}
                onTouchStart={() => preloadPage(k)}
                onClick={() => nav(k)}
              >
                <i className={"ti ti-" + i} />
                <span>{l}</span>
              </button>
            ))}
            {useApi && (
              <button
                type="button"
                className="crm-profile-item"
                onClick={() => {
                  setO(false);
                  crm.refresh?.();
                }}
              >
                <i className="ti ti-refresh" />
                <span>Refresh data</span>
              </button>
            )}
            {onStartTour && (
              <div className="d-flex align-items-center justify-content-between gap-1">
                <button
                  type="button"
                  className="crm-profile-item flex-grow-1"
                  onClick={() => {
                    const next = !tourOn;
                    setTourOn(next);
                    setTourEnabled(next);
                    if (next) {
                      setO(false);
                      onStartTour();
                    }
                  }}
                >
                  <i className={"ti ti-" + (tourOn ? "help" : "help-off")} />
                  <span>Tour: {tourOn ? "On" : "Off"}</span>
                </button>
                {tourOn && (
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-light py-0 px-2 me-1"
                    style={{ fontSize: 11 }}
                    title="Replay tour on this page"
                    onClick={() => {
                      setO(false);
                      onStartTour();
                    }}
                  >
                    Replay
                  </button>
                )}
              </div>
            )}
            <button
              type="button"
              className="crm-profile-item"
              onClick={() => {
                const n = !snd;
                setSnd(n);
                setSoundOn(n);
              }}
            >
              <i className={"ti ti-" + (snd ? "volume" : "volume-off")} />
              <span>Sound: {snd ? "On" : "Off"}</span>
            </button>
            <div className="border-top mt-1 pt-1">
              <button
                type="button"
                className="crm-profile-item text-danger"
                title={
                  crm.impersonatingBy
                    ? `Logout as ${crm.me.name} (Return to ${crm.impersonatingBy.name})`
                    : "Logout"
                }
                onClick={() => {
                  setO(false);
                  onLogout();
                }}
              >
                <i className="ti ti-arrow-bar-to-left" />
                <span>
                  {crm.impersonatingBy
                    ? `Logout as ${crm.me.name}`
                    : "Logout"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

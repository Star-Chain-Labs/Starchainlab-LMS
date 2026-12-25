"use client";
import { useEffect, useState } from "react";
import { Field } from "./ui";
export default function Login({ crm }) {
  const [mode, setMode] = useState("pw"),
    [em, setEm] = useState(""),
    [pw, setPw] = useState(""),
    [totp, setTotp] = useState(""),
    [er, setEr] = useState(crm.err || ""),
    [ld, setLd] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const ge = new URLSearchParams(window.location.search).get("gmail_err");
    if (ge) {
      setEr(ge);
      try {
        window.history.replaceState(null, "", window.location.pathname);
      } catch {}
    }
  }, []);
  const go = async (ev) => {
    ev.preventDefault();
    if (!em.trim()) return setEr("Please enter your email");
    if (mode === "pw" && !pw) return setEr("Please enter your password");
    if (mode === "totp" && totp.replace(/\D/g, "").length !== 6)
      return setEr("Please enter 6-digit Microsoft Authenticator code");
    setLd(true);
    setEr("");
    try {
      await crm.login(
        em.trim(),
        mode === "pw" ? pw : "",
        mode === "totp" ? totp.trim() : "",
      );
    } catch (x) {
      setEr(x.msg || "Login failed. Please try again.");
    }
    setLd(false);
  };
  return (
    <div className="crm-login">
      <div className="card mb-0">
        <div className="card-body p-4">
          <img
            src="/logo.png"
            alt="StarChain Labs"
            className="crm-login-logo mb-2"
          />
          <p className="text-muted mb-3">Sign in to your account</p>
          <div className="btn-group w-100 mb-3" role="group">
            <button
              type="button"
              className={
                "btn btn-sm " +
                (mode === "pw" ? "btn-primary" : "btn-outline-light text-dark")
              }
              onClick={() => {
                setMode("pw");
                setEr("");
              }}
            >
              Password
            </button>
            <button
              type="button"
              className={
                "btn btn-sm " +
                (mode === "totp"
                  ? "btn-primary"
                  : "btn-outline-light text-dark")
              }
              onClick={() => {
                setMode("totp");
                setEr("");
              }}
            >
              <i className="ti ti-shield-lock me-1" />
              Authenticator
            </button>
          </div>
          <form onSubmit={go} noValidate>
            <Field l="Email">
              <div className="input-icon input-icon-start position-relative">
                <span className="input-icon-addon text-dark">
                  <i className="ti ti-mail" />
                </span>
                <input
                  className="form-control"
                  type="email"
                  autoComplete="username"
                  value={em}
                  onChange={(x) => setEm(x.target.value)}
                  autoFocus
                />
              </div>
            </Field>
            {mode === "pw" ? (
              <Field l="Password">
                <div className="input-icon input-icon-start position-relative">
                  <span className="input-icon-addon text-dark">
                    <i className="ti ti-lock-square-rounded" />
                  </span>
                  <input
                    className="form-control"
                    type="password"
                    autoComplete="current-password"
                    value={pw}
                    onChange={(x) => setPw(x.target.value)}
                  />
                </div>
              </Field>
            ) : (
              <Field l="Microsoft Authenticator (6-digit code)">
                <div className="input-icon input-icon-start position-relative">
                  <span className="input-icon-addon text-dark">
                    <i className="ti ti-key" />
                  </span>
                  <input
                    className="form-control"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="123456"
                    value={totp}
                    onChange={(x) => setTotp(x.target.value.replace(/\D/g, ""))}
                  />
                </div>
              </Field>
            )}
            {er && <p className="text-danger fw-medium">{er}</p>}
            <button
              className="btn btn-primary w-100 mb-2"
              type="submit"
              disabled={ld}
            >
              {ld ? "Signing in…" : "Login"}
            </button>
          </form>
          <div className="text-center text-muted my-2">
            <small>or</small>
          </div>
          <a
            href="/api/gmail/auth?mode=login"
            className="btn btn-outline-light shadow w-100 d-flex align-items-center justify-content-center gap-2 text-dark"
          >
            <svg width="18" height="18" viewBox="0 0 24 24">
              <path
                fill="#EA4335"
                d="M24 5.457v13.909c0 .904-.732 1.636-1.636 1.636h-3.819V11.73L12 16.64l-6.545-4.91v9.273H1.636A1.636 1.636 0 0 1 0 19.366V5.457c0-2.023 2.309-3.178 3.927-1.964L5.455 4.64 12 9.548l6.545-4.91 1.528-1.145C21.69 2.28 24 3.434 24 5.457z"
              />
            </svg>
            <span>Continue with Gmail</span>
          </a>
        </div>
      </div>
    </div>
  );
}

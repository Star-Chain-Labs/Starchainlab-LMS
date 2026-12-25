"use client";
import { useEffect, useState } from "react";
import { playError, playSuccess } from "../lib/sound";

let seq = 0;

export default function Toaster() {
  const [items, setItems] = useState([]);

  const dismiss = (id) => {
    setItems((prev) =>
      prev.map((x) => (x.id === id ? { ...x, exit: true } : x)),
    );
    setTimeout(() => setItems((prev) => prev.filter((x) => x.id !== id)), 320);
  };

  useEffect(() => {
    const onToast = (e) => {
      const { type = "info", message } = e?.detail || {};
      if (!message) return;
      const id = ++seq;
      if (type === "error") playError();
      else if (type === "success") playSuccess();
      setItems((prev) => [
        ...prev.slice(-3),
        { id, type, message, exit: false },
      ]);
      setTimeout(() => dismiss(id), type === "error" ? 5200 : 3600);
    };
    window.addEventListener("crm:toast", onToast);
    return () => window.removeEventListener("crm:toast", onToast);
  }, []);

  if (!items.length) return null;

  return (
    <div className="crm-toast-stack" role="status" aria-live="polite">
      {items.map((t) => (
        <div
          key={t.id}
          className={`crm-toast crm-toast-${t.type}${t.exit ? " exit" : ""}`}
        >
          <span className="crm-toast-ripple" aria-hidden="true" />
          <span
            className="crm-toast-ripple crm-toast-ripple2"
            aria-hidden="true"
          />
          <span className="crm-toast-ico" aria-hidden="true">
            <i
              className={
                t.type === "error"
                  ? "ti ti-alert-circle"
                  : t.type === "success"
                    ? "ti ti-circle-check"
                    : "ti ti-info-circle"
              }
            />
          </span>
          <div className="crm-toast-msg">{t.message}</div>
          <button
            type="button"
            data-sound="none"
            className="crm-toast-x"
            onClick={() => dismiss(t.id)}
            aria-label="Close notification"
          >
            <i className="ti ti-x" />
          </button>
          <span
            className="crm-toast-bar"
            style={{ animationDuration: t.type === "error" ? "5.2s" : "3.6s" }}
          />
        </div>
      ))}
    </div>
  );
}

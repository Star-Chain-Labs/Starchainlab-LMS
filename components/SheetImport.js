"use client";
import { useState } from "react";
import { DynamicSelect } from "./ui";

export default function SheetImport({ crm }) {
  const [link, setLink] = useState(""),
    [tabs, setTabs] = useState(null),
    [tab, setTab] = useState(""),
    [wa, setWa] = useState(false),
    [bz, setBz] = useState(false),
    [msg, setMsg] = useState(""),
    [er, setEr] = useState("");
  const run = async (fn) => {
    setBz(true);
    setEr("");
    setMsg("");
    try {
      await fn();
    } catch (e) {
      setEr(e.msg || "Something went wrong");
    }
    setBz(false);
  };
  const load = () =>
    run(async () => {
      const r = await crm.api(
        "/leads/import-sheet?link=" + encodeURIComponent(link),
      );
      setTabs(r.tabs);
      setTab(r.tabs[0] || "");
    });
  const go = () =>
    run(async () => {
      const r = await crm.api("/leads/import-sheet", {
        method: "POST",
        body: { link, tab, whatsapp: wa },
      });
      await crm.retry?.();
      setMsg(
        `Added ${r.added}, already present ${r.duplicate}, invalid or repeated ${r.invalid}${r.remaining ? `, ${r.remaining} left (import again)` : ""}.`,
      );
    });
  return (
    <div className="border-top pt-3 mt-1 mb-3">
      <h6 className="mb-2">Import from Google Sheet</h6>
      <input
        className="form-control mb-2"
        placeholder="Sheet link (leave empty for the connected sheet)"
        value={link}
        onChange={(e) => {
          setLink(e.target.value);
          setTabs(null);
        }}
      />
      {!tabs ? (
        <button
          type="button"
          className="btn btn-outline-light shadow"
          disabled={bz}
          onClick={load}
        >
          Show tabs
        </button>
      ) : (
        <>
          <DynamicSelect
            className="mb-2"
            ariaLabel="Sheet tab"
            value={tab}
            onChange={setTab}
            options={tabs}
          />
          <label className="form-check mb-2">
            <input
              type="checkbox"
              className="form-check-input"
              checked={wa}
              onChange={(e) => setWa(e.target.checked)}
            />
            <span className="form-check-label">
              Let AI send a WhatsApp greeting to these leads
            </span>
          </label>
          <button
            type="button"
            className="btn btn-primary"
            disabled={bz || !tab}
            onClick={go}
          >
            {bz ? "Importing…" : "Import leads"}
          </button>
        </>
      )}
      {er && <p className="text-danger mt-2 mb-0">{er}</p>}
      {msg && <div className="alert alert-success py-2 mt-2 mb-0">{msg}</div>}
    </div>
  );
}

"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { crmCache } from "../lib/waCache";
import { playAdd, playDelete, playToggle } from "../lib/sound";
import { toast } from "../lib/toast";
import {
  Modal,
  Field,
  PageHead,
  PageSkeleton,
  Pri,
  DataTable,
  Tr,
  Td,
  Empty,
  PhoneInput,
  fmtPhone,
} from "./ui";
import Users from "./Users";
function NumForm({ n, users, onClose, onDone, crm }) {
  const [f, setF] = useState({
      display: n?.display || "",
      label: n?.label || "",
      phoneNumberId: n?.phoneNumberId || "",
      callyzerApiKey: "",
      callyzerBaseUrl: n?.callyzerBaseUrl || "",
      ownerId: n?.ownerId || "",
      active: n ? n.active : true,
    }),
    [e, setE] = useState(""),
    s = (k) => (x) => setF({ ...f, [k]: x.target.value });
  const go = async () => {
    try {
      await crm.api(n ? "/numbers/" + n.id : "/numbers", {
        method: n ? "PATCH" : "POST",
        body: f,
      });
      if (!n) playAdd();
      else if (f.active !== n.active) playToggle(f.active);
      toast.success(n ? "Number updated" : "Number added");
      onDone();
    } catch (x) {
      const m = x.msg || "Failed to save";
      setE(m);
      toast.error(m);
    }
  };
  return (
    <Modal
      title={
        n ? `Edit number: ${n.display}` : "New Number (WhatsApp & Callyzer)"
      }
      onClose={onClose}
    >
      <Field l="Number (e.g. +91 98260 00001) *">
        <PhoneInput
          value={f.display}
          onChange={(v) => setF({ ...f, display: v })}
        />
      </Field>
      <Field l="Label (optional)">
        <input
          className="form-control"
          value={f.label}
          onChange={s("label")}
          placeholder="e.g. Sales Line 1"
        />
      </Field>
      <Field l="Meta Phone Number ID (from WhatsApp Manager)">
        <input
          className="form-control"
          value={f.phoneNumberId}
          onChange={s("phoneNumberId")}
        />
      </Field>
      <Field l="Callyzer API Key (optional)">
        <input
          className="form-control"
          type="password"
          value={f.callyzerApiKey}
          onChange={s("callyzerApiKey")}
          placeholder={
            n?.hasCallyzerKey
              ? "Saved — leave blank to keep"
              : "Paste Callyzer API key"
          }
        />
      </Field>
      <Field l="Callyzer Base URL (optional)">
        <input
          className="form-control"
          value={f.callyzerBaseUrl}
          onChange={s("callyzerBaseUrl")}
          placeholder="https://api1.callyzer.co/api/v2.2"
        />
      </Field>
      <Field l="Owner (default owner for new leads on this number)">
        <select
          className="form-select"
          value={f.ownerId}
          onChange={s("ownerId")}
        >
          <option value="">— None —</option>
          {users
            .filter((u) => u.active)
            .map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.role})
              </option>
            ))}
        </select>
      </Field>
      {n && (
        <div className="form-check mb-3">
          <input
            className="form-check-input"
            id="na"
            type="checkbox"
            checked={f.active}
            onChange={(x) => setF({ ...f, active: x.target.checked })}
          />
          <label className="form-check-label" htmlFor="na">
            {" "}
            Active
          </label>
        </div>
      )}
      {e && <p className="text-danger fw-medium">{e}</p>}
      <button data-sound="none" className="btn btn-primary" onClick={go}>
        Save
      </button>
    </Modal>
  );
}
function Numbers({ crm }) {
  const [ed, setEd] = useState(null),
    [dl, setDl] = useState(null),
    [bz, setBz] = useState(false),
    [e, setE] = useState("");
  const {
    data: numRes,
    error: numErr,
    refetch: refetchNums,
  } = useQuery(
    { queryKey: ["numbers"], queryFn: () => crm.api("/numbers") },
    crmCache,
  );
  const { data: usrRes } = useQuery(
    { queryKey: ["users"], queryFn: () => crm.api("/users") },
    crmCache,
  );
  const rows = numRes?.numbers || null,
    users = usrRes?.users || [];
  const ld = () => refetchNums();
  const done = () => {
    setEd(null);
    setDl(null);
    ld();
    crm.refresh();
  };
  const del = async () => {
    if (!dl) return;
    setBz(true);
    try {
      await crm.api("/numbers/" + dl.id, { method: "DELETE" });
      playDelete();
      toast.success("Number deleted");
      done();
    } catch (x) {
      const m = x.msg || "Failed to delete number";
      setE(m);
      toast.error(m);
      setDl(null);
    }
    setBz(false);
  };
  return (
    <>
      <div className="mt-4">
        <PageHead title="Numbers (WhatsApp & Callyzer)" count={rows?.length}>
          <Pri i="plus" onClick={() => setEd({})}>
            Add Number
          </Pri>
        </PageHead>
      </div>
      {(e || numErr?.msg) && (
        <p className="text-danger fw-medium">{e || numErr?.msg}</p>
      )}
      {rows ? (
        rows.length ? (
          <DataTable
            head={[
              "#",
              "Number",
              "Label",
              "WhatsApp ID",
              "Callyzer",
              "Owner",
              "Status",
              "Action",
            ]}
          >
            {rows.map((n) => (
              <Tr key={n.id}>
                <Td>{n.idx + 1}</Td>
                <Td>{fmtPhone(n.display)}</Td>
                <Td>{n.label || "—"}</Td>
                <Td>
                  {n.phoneNumberId ? (
                    <code>{n.phoneNumberId}</code>
                  ) : (
                    <span className="badge badge-soft-warning">Not set</span>
                  )}
                </Td>
                <Td>
                  {n.hasCallyzerKey ? (
                    <span className="badge badge-soft-success">Connected</span>
                  ) : (
                    <span className="badge badge-soft-warning">Not set</span>
                  )}
                </Td>
                <Td>{n.owner || "—"}</Td>
                <Td>
                  <span
                    className={
                      "badge badge-soft-" + (n.active ? "success" : "danger")
                    }
                  >
                    {n.active ? "Active" : "Inactive"}
                  </span>
                </Td>
                <Td>
                  <div className="d-flex gap-2">
                    <button
                      className="btn btn-sm btn-outline-light shadow"
                      onClick={() => setEd(n)}
                    >
                      Edit / assign
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-danger shadow"
                      onClick={() => setDl(n)}
                      aria-label="Delete number"
                      title="Delete"
                    >
                      <i className="ti ti-trash" />
                    </button>
                  </div>
                </Td>
              </Tr>
            ))}
          </DataTable>
        ) : (
          <div className="card">
            <Empty t="No numbers found." />
          </div>
        )
      ) : (
        <PageSkeleton />
      )}
      {ed && (
        <NumForm
          crm={crm}
          n={ed.id ? ed : null}
          users={users}
          onClose={() => setEd(null)}
          onDone={done}
        />
      )}
      {dl && (
        <Modal title="Delete Number" onClose={() => !bz && setDl(null)}>
          <p className="mb-3">
            Are you sure you want to delete <b>{fmtPhone(dl.display)}</b>
            {dl.label ? ` (${dl.label})` : ""}?
          </p>
          <div className="d-flex justify-content-end gap-2">
            <button
              type="button"
              className="btn btn-outline-light shadow"
              disabled={bz}
              onClick={() => setDl(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              data-sound="none"
              className="btn btn-danger"
              disabled={bz}
              onClick={del}
            >
              {bz ? "Deleting…" : "Delete"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
export default function TeamNumbers({ crm }) {
  return (
    <>
      <Users crm={crm} />
      <Numbers crm={crm} />
    </>
  );
}

"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { crmCache } from "../lib/waCache";
import { playToggle, playDelete } from "../lib/sound";
import { toast } from "../lib/toast";
import { startCrmDrag, clearCrmDrag } from "../lib/drag";
import {
  Modal,
  Badge,
  Empty,
  Field,
  PageHead,
  PageSkeleton,
  Pri,
  DynamicSelect,
  Avatar,
  DataTable,
  Tr,
  Td,
} from "./ui";
function UserForm({ crm, u, onClose, onDone }) {
  const [f, setF] = useState({
      name: "",
      email: "",
      password: "",
      role: "sales",
    }),
    [pw, setPw] = useState(""),
    [e, setE] = useState(""),
    s = (k) => (x) => setF({ ...f, [k]: x.target.value });
  const go = async () => {
    try {
      if (u)
        await crm.api("/users/" + u.id, {
          method: "PATCH",
          body: { password: pw },
        });
      else await crm.api("/users", { method: "POST", body: f });
      toast.success(u ? "Password updated" : "User created");
      onDone();
    } catch (x) {
      const m = x.msg || "Failed to save";
      setE(m);
      toast.error(m);
    }
  };
  return (
    <Modal
      title={u ? `Reset password: ${u.name}` : "New User"}
      onClose={onClose}
    >
      {u ? (
        <Field l="New password * (minimum 8 characters)">
          <input
            className="form-control"
            type="text"
            value={pw}
            onChange={(x) => setPw(x.target.value)}
            autoFocus
          />
        </Field>
      ) : (
        <>
          <Field l="Name * (displayed as owner name)">
            <input
              className="form-control"
              value={f.name}
              onChange={s("name")}
              autoFocus
            />
          </Field>
          <Field l="Email *">
            <input
              className="form-control"
              type="email"
              value={f.email}
              onChange={s("email")}
            />
          </Field>
          <Field l="Password * (minimum 8 characters)">
            <input
              className="form-control"
              type="text"
              value={f.password}
              onChange={s("password")}
            />
          </Field>
          <Field l="Role">
            <DynamicSelect
              ariaLabel="Role"
              value={f.role}
              onChange={(v) => setF({ ...f, role: v })}
              options={[{ value: "sales", label: "Sales" }, { value: "admin", label: "Admin" }]}
            />
          </Field>
        </>
      )}
      {e && <p className="text-danger fw-medium">{e}</p>}
      <button className="btn btn-primary" onClick={go}>
        Save
      </button>
    </Modal>
  );
}
export default function Users({ crm }) {
  const [nw, setNw] = useState(false),
    [rp, setRp] = useState(null),
    [accessingId, setAccessingId] = useState(null),
    [e, setE] = useState("");
  const {
    data: uRes,
    error: uErr,
    refetch,
  } = useQuery(
    { queryKey: ["users"], queryFn: () => crm.api("/users") },
    crmCache,
  );
  const rows = uRes?.users || null;
  const ld = () => refetch();
  const done = () => {
    setNw(false);
    setRp(null);
    ld();
    crm.refresh();
  };
  const tog = async (u) => {
    try {
      await crm.api("/users/" + u.id, {
        method: "PATCH",
        body: { active: !u.active },
      });
      playToggle(!u.active);
      toast.success(`${u.name} ${u.active ? "deactivated" : "activated"}`);
      done();
    } catch (x) {
      setE(x.msg);
      toast.error(x.msg || "Failed to update user");
    }
  };
  const del = async (u) => {
    if (!window.confirm(`Delete user "${u.name}" (${u.email})?`)) return;
    try {
      await crm.api("/users/" + u.id, { method: "DELETE" });
      playDelete();
      toast.success(`${u.name} deleted`);
      done();
    } catch (x) {
      const m = x.msg || "Failed to delete user";
      setE(m);
      toast.error(m);
    }
  };
  const accessUser = async (u) => {
    if (accessingId) return;
    setAccessingId(u.id);
    setE("");
    try {
      await crm.api(`/users/${u.id}/access`, { method: "POST" });
      try {
        localStorage.removeItem("scl_crm_api_v1");
        ["waweb_ses", "waweb_chats", "waweb_colors", "waweb_groups"].forEach(
          (k) => sessionStorage.removeItem(k),
        );
      } catch {}
      toast.success(`Logged in as ${u.name}`);
      window.location.assign("/dashboard");
    } catch (x) {
      const m = x.msg || "Failed to access user account";
      setE(m);
      toast.error(m);
      setAccessingId(null);
    }
  };
  return (
    <>
      <PageHead title="Users" count={rows?.length}>
        <Pri i="user-plus" onClick={() => setNw(true)}>
          Add User
        </Pri>
      </PageHead>
      {(e || uErr?.msg) && (
        <p className="text-danger fw-medium">{e || uErr?.msg}</p>
      )}
      {rows ? (
        rows.length ? (
          <DataTable head={["User", "Email", "Role", "Status", "Action"]}>
            {rows.map((u) => (
              <Tr
                key={u.id}
                draggable
                onDragStart={(e) =>
                  startCrmDrag(e, {
                    type: "member",
                    name: u.name,
                    email: u.email,
                    source: "Team",
                    meta: { userId: u.id, role: u.role },
                  })
                }
                onDragEnd={clearCrmDrag}
              >
                <Td>
                  <span className="d-flex align-items-center">
                    <Avatar n={u.name} />
                    {u.name}
                  </span>
                </Td>
                <Td>{u.email}</Td>
                <Td>
                  <span
                    className={
                      "badge badge-soft-" +
                      (u.role === "admin" ? "primary" : "info")
                    }
                  >
                    {u.role}
                  </span>
                </Td>
                <Td>
                  <span
                    className={
                      "badge badge-soft-" + (u.active ? "success" : "danger")
                    }
                  >
                    {u.active ? "Active" : "Inactive"}
                  </span>
                </Td>
                <Td>
                  <div className="d-flex gap-2">
                    <button
                      type="button"
                      data-sound="none"
                      className="btn btn-sm btn-outline-primary shadow"
                      disabled={!u.active || u.id === crm.me?.id || accessingId === u.id}
                      onClick={() => accessUser(u)}
                      title={
                        u.id === crm.me?.id
                          ? "Already logged in as this user"
                          : !u.active
                            ? "Activate user first to access"
                            : `Login as ${u.name}`
                      }
                    >
                      <i className="ti ti-login me-1" />
                      {accessingId === u.id ? "Accessing..." : "Access"}
                    </button>
                    <button
                      className="btn btn-sm btn-outline-light shadow"
                      onClick={() => setRp(u)}
                    >
                      Reset password
                    </button>
                    <button
                      data-sound="none"
                      className="btn btn-sm btn-outline-light shadow"
                      disabled={u.id === crm.me?.id}
                      onClick={() => tog(u)}
                    >
                      {u.active ? "Deactivate" : "Activate"}
                    </button>
                    <button
                      type="button"
                      data-sound="none"
                      className="btn btn-sm btn-outline-danger"
                      disabled={u.id === crm.me?.id}
                      onClick={() => del(u)}
                      title="Delete user"
                      aria-label={`Delete ${u.name}`}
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
            <Empty t="No users found." />
          </div>
        )
      ) : (
        <PageSkeleton />
      )}
      {nw && <UserForm crm={crm} onClose={() => setNw(false)} onDone={done} />}
      {rp && (
        <UserForm crm={crm} u={rp} onClose={() => setRp(null)} onDone={done} />
      )}
    </>
  );
}

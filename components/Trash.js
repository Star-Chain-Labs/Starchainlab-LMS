"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { crmCache } from "../lib/waCache";
import { inr } from "../lib/store";
import { toast } from "../lib/toast";
import {
  PageHead,
  PageSkeleton,
  Empty,
  DataTable,
  Tr,
  Td,
  Badge,
  Avatar,
  Modal,
  Btn,
} from "./ui";

const when = (a) =>
  a
    ? new Date(a).toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

export default function Trash({ crm }) {
  const [tab, setTab] = useState("leads"),
    [bz, setBz] = useState(""),
    [confirmDel, setConfirmDel] = useState(null);
  const { data, refetch } = useQuery(
    { queryKey: ["trash"], queryFn: () => crm.api("/trash") },
    crmCache,
  );
  const ld = () => refetch();

  const act = async (type, id, action) => {
    setBz(type + "_" + id);
    try {
      await crm.api("/trash", { method: "POST", body: { type, id, action } });
      toast.success(
        action === "restore" ? "Restored successfully" : "Permanently deleted",
      );
      if (type === "lead" && action === "restore") crm.refresh?.();
      setConfirmDel(null);
      await ld();
    } catch (e) {
      toast.error(e.msg || "Action failed");
    }
    setBz("");
  };

  const leads = data?.leads || [],
    wa = data?.whatsapp || [];

  return (
    <>
      <PageHead title="Trash" count={leads.length + wa.length} />
      <div className="d-flex gap-2 mb-3">
        <button
          type="button"
          className={
            "btn btn-sm " +
            (tab === "leads" ? "btn-primary" : "btn-outline-light text-dark")
          }
          onClick={() => setTab("leads")}
        >
          Deleted Leads ({leads.length})
        </button>
        <button
          type="button"
          className={
            "btn btn-sm " +
            (tab === "wa" ? "btn-primary" : "btn-outline-light text-dark")
          }
          onClick={() => setTab("wa")}
        >
          WhatsApp ({wa.length})
        </button>
      </div>
      {!data ? (
        <PageSkeleton />
      ) : tab === "leads" ? (
        leads.length ? (
          <DataTable
            head={["Lead", "Phone", "Stage", "Value", "Deleted At", "Action"]}
          >
            {leads.map((l) => (
              <Tr key={l.id}>
                <Td>
                  <span className="d-flex align-items-center">
                    <Avatar n={l.name} />
                    <span>
                      <b>{l.name}</b>
                      <br />
                      <small className="text-muted">{l.ownerName}</small>
                    </span>
                  </span>
                </Td>
                <Td>{l.phone}</Td>
                <Td>
                  <Badge s={l.stage} />
                </Td>
                <Td>{inr(l.value)}</Td>
                <Td>{when(l.deletedAt)}</Td>
                <Td>
                  <div className="d-flex gap-2">
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-success"
                      disabled={!!bz}
                      onClick={() => act("lead", l.id, "restore")}
                    >
                      <i className="ti ti-rotate-clockwise me-1" />
                      Restore
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-danger"
                      disabled={!!bz}
                      onClick={() =>
                        setConfirmDel({
                          type: "lead",
                          id: l.id,
                          name: l.name,
                          kind: "lead",
                        })
                      }
                    >
                      <i className="ti ti-trash me-1" />
                      Delete Forever
                    </button>
                  </div>
                </Td>
              </Tr>
            ))}
          </DataTable>
        ) : (
          <div className="card">
            <Empty t="No deleted leads in Trash." />
          </div>
        )
      ) : wa.length ? (
        <DataTable head={["Contact", "Last Message", "Deleted At", "Action"]}>
          {wa.map((w) => (
            <Tr key={w.id}>
              <Td>
                <span className="d-flex align-items-center">
                  <Avatar n={w.name} />
                  <span>
                    <b>{w.name}</b>
                    <br />
                    <small className="text-muted">
                      {String(w.id).split("@")[0]}
                    </small>
                  </span>
                </span>
              </Td>
              <Td wrap>{w.last || "—"}</Td>
              <Td>{when(w.deletedAt)}</Td>
              <Td>
                <div className="d-flex gap-2">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-success"
                    disabled={!!bz}
                    onClick={() => act("wa", w.id, "restore")}
                  >
                    <i className="ti ti-rotate-clockwise me-1" />
                    Restore
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-danger"
                    disabled={!!bz}
                    onClick={() =>
                      setConfirmDel({
                        type: "wa",
                        id: w.id,
                        name: w.name,
                        kind: "WhatsApp chat",
                      })
                    }
                  >
                    <i className="ti ti-trash me-1" />
                    Delete Forever
                  </button>
                </div>
              </Td>
            </Tr>
          ))}
        </DataTable>
      ) : (
        <div className="card">
          <Empty t="No deleted WhatsApp chats in Trash." />
        </div>
      )}
      {confirmDel && (
        <Modal
          title="Permanent Delete"
          onClose={() => !bz && setConfirmDel(null)}
        >
          <div className="d-flex align-items-start gap-3 mb-3">
            <span className="avatar rounded-circle bg-soft-danger flex-shrink-0">
              <span className="avatar-title text-danger">
                <i className="ti ti-alert-triangle fs-20" />
              </span>
            </span>
            <div>
              <div className="fw-semibold text-dark mb-1">
                Permanently delete &ldquo;{confirmDel.name}&rdquo;?
              </div>
              <small className="text-muted">
                This {confirmDel.kind} will be removed forever and cannot be
                restored.
              </small>
            </div>
          </div>
          <div className="d-flex justify-content-end gap-2">
            <Btn onClick={() => !bz && setConfirmDel(null)}>Cancel</Btn>
            <button
              type="button"
              className="btn btn-danger"
              disabled={!!bz}
              onClick={() => act(confirmDel.type, confirmDel.id, "permanent")}
            >
              {bz ? "Deleting…" : "Delete Forever"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

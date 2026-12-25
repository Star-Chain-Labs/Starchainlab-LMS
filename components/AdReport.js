"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { crmCache } from "../lib/waCache";
import { playSync } from "../lib/sound";
import { PageHead, PageSkeleton, Empty, Btn, DataTable, Tr, Td } from "./ui";
const money = (n, c) =>
  n == null
    ? "—"
    : new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: c || "INR",
        maximumFractionDigits: 0,
      }).format(n);
export default function AdReport({ crm }) {
  const [open, setOpen] = useState({}),
    [bz, setBz] = useState(false),
    [syncErr, setSyncErr] = useState("");
  const {
    data: d,
    error: qErr,
    refetch,
  } = useQuery(
    { queryKey: ["ad-report"], queryFn: () => crm.api("/ad-report") },
    crmCache,
  );
  const e = syncErr || qErr?.msg || "";
  const sync = async () => {
    setBz(true);
    setSyncErr("");
    try {
      const r = await crm.api("/admin/run", {
        method: "POST",
        body: { task: "meta" },
      });
      if (r.meta?.ok === false) setSyncErr(r.meta.error);
      else playSync();
      await refetch();
    } catch (x) {
      setSyncErr(x.msg || "Sync failed");
    }
    setBz(false);
  };
  const c = d?.currency,
    T = d?.totals;
  return (
    <>
      <PageHead title="Ad Report">
        <Btn i="refresh" disabled={bz} onClick={sync}>
          {bz ? "Syncing…" : "Sync from Meta"}
        </Btn>
      </PageHead>
      {e && <div className="alert alert-warning">{e}</div>}
      {d && !d.connected && (
        <div className="alert alert-warning">
          <i className="ti ti-plug-off me-1" />
          Not connected: Add META_ACCESS_TOKEN and META_AD_ACCOUNT_ID to .env.
          Ad spend will not load until then, though Ad IDs for WhatsApp leads
          are shown below.
        </div>
      )}
      {!d ? (
        <PageSkeleton />
      ) : (
        <>
          <div className="stat-grid">
            {[
              ["Spend", money(T.spend, c), "report-money", "warning"],
              ["Meta leads", T.metaLeads || 0, "chart-bar", "info"],
              ["CRM leads", T.adLeads, "chart-arcs", "info"],
              ["Cost per lead", money(T.cpl, c), "target", "primary"],
              ["Won leads", T.won, "trophy", "success"],
              [
                "Won revenue",
                money(T.revenue, "INR"),
                "report-money",
                "success",
              ],
            ].map(([l, v, i, k]) => (
              <div key={l} className="card mb-0">
                <div className="card-body d-flex align-items-center justify-content-between">
                  <div>
                    <span className="text-muted fs-13">{l}</span>
                    <h4 className="mb-0 mt-1">{v}</h4>
                  </div>
                  <span className={`avatar rounded bg-soft-${k}`}>
                    <span className={"avatar-title text-" + k}>
                      <i className={"ti ti-" + i + " fs-20"} />
                    </span>
                  </span>
                </div>
              </div>
            ))}
          </div>
          <small className="text-muted d-block my-3">
            Spend &amp; Meta leads from Meta (up to the last 37 months)
            {c ? ` in ${c}` : ""}; CRM leads are those with a Click-to-WhatsApp
            referral Ad ID. Leads without an ad: {T.noAdLeads}.{" "}
            {d.syncedAt
              ? "Last sync: " + new Date(d.syncedAt).toLocaleString("en-IN")
              : "Not synced yet."}
          </small>
          {d.campaigns.length ? (
            <DataTable
              head={[
                "Campaign / Ad",
                "Spend",
                "Meta Leads",
                "CRM Leads",
                "Cost per lead",
                "Won",
                "Won revenue",
              ]}
            >
              {d.campaigns.map((k) => [
                <Tr
                  key={k.campaignId}
                  onClick={() =>
                    setOpen({ ...open, [k.campaignId]: !open[k.campaignId] })
                  }
                >
                  <Td>
                    <i
                      className={
                        "ti me-1 ti-chevron-" +
                        (open[k.campaignId] ? "down" : "right")
                      }
                    />
                    <b>{k.campaign}</b>{" "}
                    <small className="text-muted">({k.ads.length} ads)</small>
                  </Td>
                  <Td>{money(k.spend, c)}</Td>
                  <Td>{k.metaLeads || 0}</Td>
                  <Td>{k.leads}</Td>
                  <Td>{money(k.cpl, c)}</Td>
                  <Td>{k.won}</Td>
                  <Td>{money(k.revenue, "INR")}</Td>
                </Tr>,
                ...(open[k.campaignId]
                  ? k.ads.map((a) => (
                      <Tr key={a.adId}>
                        <Td wrap>
                          <span className="ms-4">{a.name}</span>
                          {a.adset && (
                            <small className="text-muted d-block ms-4">
                              {a.adset}
                            </small>
                          )}
                        </Td>
                        <Td>{money(a.spend, c)}</Td>
                        <Td>{a.metaLeads || 0}</Td>
                        <Td>{a.leads}</Td>
                        <Td>{money(a.cpl, c)}</Td>
                        <Td>{a.won}</Td>
                        <Td>{money(a.revenue, "INR")}</Td>
                      </Tr>
                    ))
                  : []),
              ])}
            </DataTable>
          ) : (
            <div className="card">
              <Empty t="No ad data yet. Sync from Meta or wait for your first WhatsApp ad lead." />
            </div>
          )}
        </>
      )}
    </>
  );
}

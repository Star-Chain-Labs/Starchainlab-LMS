"use client";
import { useState } from "react";
import { STAGES, OWNERS, isOpen, inr, day, followDay } from "../lib/store";
import { computeHeatmapMatrix, computeMetricSeries } from "../lib/dash-series";
import {
  nodeFromLegacyId,
  buildComparisonResult,
  drillDownNode,
  rollUpNode,
  collapseNodeToRoot,
} from "../lib/dash-nodes";
import EChartBox from "./EChartBox";
import NumberTreeBox from "./NumberTreeBox";
import FollowUpTimelineChart from "./FollowUpTimelineChart";
import { STG, DynamicSelect, PRIO_META } from "./ui";

const sum = (a) => a.reduce((s, l) => s + (+l.value || 0), 0);
const money = (n, c) =>
  n == null
    ? "—"
    : new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: c || "INR",
        maximumFractionDigits: 0,
      }).format(n);

const NAV_LABELS = {
  leads: ["Leads", "chart-arcs", "info"],
  waweb: ["WhatsApp Web", "brand-whatsapp", "success"],
  gmail: ["Gmail", "mail", "danger"],
  pipeline: ["Pipeline", "timeline-event-exclamation", "warning"],
  follow: ["Follow-ups", "calendar-time", "info"],
  calls: ["Calls", "phone-call", "primary"],
  tree: ["Number Tree", "hierarchy", "secondary"],
  billing: ["Billing", "file-invoice", "success"],
  upiPayments: ["Payments", "report-money", "success"],
  quotations: ["Quotations", "file-report", "warning"],
  adreport: ["Ad Report", "chart-bar", "primary"],
  users: ["Team & Numbers", "user-shield", "info"],
  integrations: ["Integrations", "settings", "secondary"],
  notifications: ["Notifications", "bell", "warning"],
  trash: ["Trash", "trash", "danger"],
};

export function getStatMeta(id, ctx) {
  const { crm, leads, op, won, todayLeads, due, od, paidTotal, waStats, ad, cbLeads, aiChats, pinIds, go } = ctx;
  const T = ad?.totals;
  const TD = ad?.today;
  const ac = ad?.currency;
  const acts = crm.acts || [];
  const calls = crm.calls || [];
  const inv = crm.inv || [];
  const payments = crm.payments || [];

  const map = {
    "stat:Total leads": {
      label: "Total leads",
      value: leads.length,
      icon: "chart-arcs",
      color: "info",
      onClick: () => go("leads"),
      dragMeta: { leadFilter: {}, waTab: "leads" },
    },
    "stat:Today's leads": {
      label: "Today's leads",
      value: todayLeads,
      icon: "user-plus",
      color: "primary",
      onClick: () => go("leads", { createdToday: true, filterLabel: "Today's leads", filterKey: Date.now() }),
      dragMeta: { leadFilter: { createdToday: true }, waTab: "new" },
    },
    "stat:Open pipeline": {
      label: "Open pipeline",
      value: inr(sum(op)),
      icon: "timeline-event-exclamation",
      color: "warning",
      onClick: () => go("pipeline"),
      dragMeta: { leadFilter: { openOnly: true }, waTab: "leads" },
    },
    "stat:Won revenue": {
      label: "Won revenue",
      value: inr(Math.max(sum(won), paidTotal)),
      icon: "report-money",
      color: "success",
      onClick: () => go("leads", { stage: "Won" }),
      dragMeta: { leadFilter: { stage: "Won" }, waTab: "leads" },
    },
    "stat:Payments received": {
      label: "Payments received",
      value: inr(paidTotal),
      icon: "report-money",
      color: "success",
      onClick: () => go("billing"),
      dragMeta: { leadFilter: { hasPaid: true }, waTab: "leads" },
    },
    "stat:Conversion": {
      label: "Conversion",
      value: (leads.length ? Math.round((won.length / leads.length) * 100) : 0) + "%",
      icon: "chart-pie",
      color: "primary",
      onClick: () => go("pipeline"),
      dragMeta: { leadFilter: { stage: "Won" }, waTab: "leads" },
    },
    "stat:Today's follow-ups": {
      label: "Today's follow-ups",
      value: Math.max(0, due.length - od),
      icon: "calendar-time",
      color: "info",
      onClick: () => go("follow", { followTab: "today" }),
      dragMeta: { leadFilter: { followToday: true }, followTab: "today", waTab: "leads" },
    },
    "stat:Overdue": {
      label: "Overdue",
      value: od,
      icon: "alert-triangle",
      color: "danger",
      onClick: () => go("follow", { followTab: "overdue" }),
      dragMeta: { leadFilter: { followOverdue: true }, followTab: "overdue", waTab: "leads" },
    },
    "chart:activity": {
      label: "Activity & Leads",
      value: `${acts.length} acts`,
      icon: "chart-area-line",
      color: "info",
      onClick: () => go("leads"),
    },
    "chart:pipeline": {
      label: "Pipeline Breakdown",
      value: `${op.length} open`,
      icon: "chart-donut",
      color: "primary",
      onClick: () => go("pipeline"),
    },
    "chart:mix": {
      label: "Activity Mix",
      value: `${acts.length} total`,
      icon: "chart-bar",
      color: "success",
      onClick: () => go("calls"),
    },
    "chart:meta": ad?.campaigns?.length
      ? {
          label: "Top Meta Campaigns",
          value: `${ad.campaigns.length} camps`,
          icon: "speakerphone",
          color: "warning",
          onClick: () => go("adreport"),
        }
      : null,
    "widget:pinned": pinIds.length
      ? {
          label: "Pinned Leads",
          value: pinIds.length,
          icon: "pin",
          color: "primary",
          onClick: () => go("leads"),
        }
      : null,
    "widget:team": {
      label: "Team Performance",
      value: `${OWNERS.length} reps`,
      icon: "users",
      color: "info",
      onClick: () => go("users"),
    },
    "widget:callbacks": {
      label: "WA Callbacks",
      value: cbLeads.length,
      icon: "phone-incoming",
      color: "warning",
      onClick: () => go("waweb"),
    },
    "widget:due": {
      label: "Due Follow-ups",
      value: due.length,
      icon: "calendar-due",
      color: "danger",
      onClick: () => go("follow"),
    },
    "widget:aichats": {
      label: "WhatsApp AI Chats",
      value: aiChats.length,
      icon: "sparkles",
      color: "info",
      onClick: () => go("waweb"),
    },
    "widget:funnel": {
      label: "Stage Funnel",
      value: `${won.length}/${leads.length} won`,
      icon: "filter",
      color: "success",
      onClick: () => go("pipeline"),
    },
    "line:leads": {
      label: "Leads Trend",
      value: leads.length,
      icon: "chart-arcs",
      color: "danger",
      onClick: () => go("leads"),
    },
    "line:calls": {
      label: "Calls Trend",
      value: calls.length,
      icon: "phone-call",
      color: "success",
      onClick: () => go("calls"),
    },
    "line:acts": {
      label: "Activity Trend",
      value: acts.length,
      icon: "activity",
      color: "info",
      onClick: () => go("leads"),
    },
  };

  if (waStats) {
    map["wa:New messages (24h)"] = {
      label: "New messages (24h)",
      value: waStats.newMsgs,
      icon: "message-circle-2",
      color: "info",
      onClick: () => go("waweb", { waTab: "new" }),
      dragMeta: { waTab: "new", leadFilter: { createdToday: true } },
    };
    map["wa:Unread chats"] = {
      label: "Unread chats",
      value: waStats.unread,
      icon: "mail",
      color: "warning",
      onClick: () => go("waweb", { waTab: "unread" }),
      dragMeta: { waTab: "unread", leadFilter: { openOnly: true } },
    };
    map["wa:High conversion chance"] = {
      label: "High conversion chance",
      value: waStats.hot,
      icon: "trending-up",
      color: "success",
      onClick: () => go("waweb", { waTab: "hot" }),
      dragMeta: { waTab: "hot", leadFilter: { stage: "Interested" } },
    };
  }

  if (T) {
    map["meta:Spend"] = { label: "Spend", value: money(T.spend, ac), icon: "report-money", color: "warning", onClick: () => go("adreport"), dragMeta: { leadFilter: { source: "Meta Ad" }, waTab: "leads" } };
    map["meta:Meta leads"] = { label: "Meta leads", value: T.metaLeads || 0, icon: "chart-bar", color: "info", onClick: () => go("adreport"), dragMeta: { leadFilter: { source: "Meta Ad" }, waTab: "leads" } };
    map["meta:CRM leads"] = { label: "CRM leads", value: T.adLeads, icon: "chart-arcs", color: "info", onClick: () => go("adreport"), dragMeta: { leadFilter: { source: "Meta Ad" }, waTab: "leads" } };
    map["meta:Cost per lead"] = { label: "Cost per lead", value: money(T.cpl, ac), icon: "target", color: "primary", onClick: () => go("adreport"), dragMeta: { leadFilter: { source: "Meta Ad" }, waTab: "leads" } };
    map["meta:Won leads"] = { label: "Won leads", value: T.won, icon: "trophy", color: "success", onClick: () => go("adreport"), dragMeta: { leadFilter: { source: "Meta Ad" }, waTab: "leads" } };
    if (TD) {
      map["meta:Today's ad spend"] = { label: "Today's ad spend", value: money(TD.spend, ac), icon: "report-money", color: "warning", onClick: () => go("adreport"), dragMeta: { leadFilter: { source: "Meta Ad" }, waTab: "leads" } };
      map["meta:Today's ad leads"] = { label: "Today's ad leads", value: TD.metaLeads || 0, icon: "users", color: "info", onClick: () => go("adreport"), dragMeta: { leadFilter: { source: "Meta Ad" }, waTab: "leads" } };
      map["meta:Today's cost / lead"] = { label: "Today's cost / lead", value: money(TD.cpl, ac), icon: "target", color: "primary", onClick: () => go("adreport"), dragMeta: { leadFilter: { source: "Meta Ad" }, waTab: "leads" } };
    }
  }

  if (id in map) return map[id];

  if (id.startsWith("nav:")) {
    const k = id.slice(4);
    const [label, icon, color] = NAV_LABELS[k] || [k, "layout-grid", "primary"];
    let value = "Open";
    if (k === "leads") value = leads.length;
    else if (k === "waweb") value = waStats ? `${waStats.unread} unread` : `${aiChats.length} AI`;
    else if (k === "gmail") value = acts.filter((a) => a.type === "email" || /email|mail/i.test(a.text || "")).length;
    else if (k === "pipeline") value = inr(sum(op));
    else if (k === "follow") value = due.length;
    else if (k === "calls") value = calls.length;
    else if (k === "tree") value = new Set(leads.map((l) => l.source).filter(Boolean)).size + " sources";
    else if (k === "billing") value = inr(paidTotal);
    else if (k === "upiPayments") value = `${payments.length} txns`;
    else if (k === "quotations") value = inv.filter((d) => d.type !== "Invoice").length;
    else if (k === "adreport") value = T ? money(T.spend, ac) : "Ads";
    else if (k === "users") value = `${OWNERS.length} reps`;
    else if (k === "notifications") value = `${due.length} due`;
    return { label, value, icon, color, onClick: () => go(k) };
  }

  return null;
}

function buildGraphSpec(id, ctx) {
  const { crm, leads, op, won, due, od, paidTotal, waStats, ad, aiChats, go } = ctx;
  const acts = crm.acts || [];
  const calls = crm.calls || [];
  const inv = crm.inv || [];
  const payments = crm.payments || [];
  const t = day();

  const byStage = (filterFn = () => true, useValue = false) =>
    STAGES.map((s) => {
      const m = leads.filter((l) => l.stage === s && filterFn(l));
      return {
        label: s,
        val: useValue ? sum(m) : m.length,
        disp: useValue ? inr(sum(m)) : String(m.length),
        color: STG[s]?.[1] || "#0dcaf0",
      };
    });

  const bySource = () => {
    const counts = {};
    leads.forEach((l) => {
      const k = l.source || "Direct";
      counts[k] = (counts[k] || 0) + 1;
    });
    const palette = ["#e41f07", "#0dcaf0", "#198754", "#ffc107", "#6f42c1", "#6c757d"];
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([label, val], idx) => ({ label, val, disp: String(val), color: palette[idx % palette.length] }));
  };

  if (id === "stat:Total leads" || id === "nav:leads") {
    return {
      chartType: "donut",
      title: "Leads Breakdown",
      subtitle: `${leads.length} total leads`,
      action: () => go("leads"),
      bars: byStage(),
      footer: `${op.length} open · ${won.length} won`,
    };
  }
  if (id === "stat:Today's leads") {
    const todayList = leads.filter((l) => String(l.created || "").slice(0, 10) === t);
    const counts = {};
    todayList.forEach((l) => {
      const k = l.source || "Direct";
      counts[k] = (counts[k] || 0) + 1;
    });
    const bars = Object.entries(counts).map(([label, val]) => ({
      label,
      val,
      disp: String(val),
      color: "#e41f07",
    }));
    return {
      chartType: "area",
      title: "Today's Leads by Source",
      subtitle: `${todayList.length} today`,
      action: () => go("leads", { createdToday: true }),
      bars: bars.length ? bars : byStage(),
      footer: todayList.length ? `Latest: ${todayList[0].name}` : "No new leads created today",
    };
  }
  if (id === "stat:Open pipeline" || id === "nav:pipeline") {
    return {
      chartType: "column",
      title: "Open Pipeline Value",
      subtitle: inr(sum(op)),
      action: () => go("pipeline"),
      bars: byStage(isOpen, true).filter((b) => b.label !== "Won" && b.label !== "Lost"),
      footer: `${op.length} open deals across active stages`,
    };
  }
  if (id === "stat:Won revenue" || id === "stat:Payments received" || id === "nav:billing" || id === "nav:upiPayments") {
    const paidInv = inv.filter((d) => d.type === "Invoice" && d.status === "Paid");
    const pendInv = inv.filter((d) => d.type === "Invoice" && d.status !== "Paid");
    const quotes = inv.filter((d) => d.type !== "Invoice");
    return {
      chartType: "stacked",
      title: id.includes("upi") ? "UPI Payments & Revenue" : id.includes("billing") ? "Billing & Invoices" : "Won Revenue & Collections",
      subtitle: inr(Math.max(sum(won), paidTotal)),
      action: () => go(id === "nav:upiPayments" ? "upiPayments" : "billing"),
      bars: [
        { label: "Won Pipeline", val: sum(won), disp: inr(sum(won)), color: "#198754" },
        { label: "Payments Received", val: paidTotal, disp: inr(paidTotal), color: "#0dcaf0" },
        { label: `Paid Invoices (${paidInv.length})`, val: paidInv.reduce((s, d) => s + (+d.amount || 0), 0), disp: inr(paidInv.reduce((s, d) => s + (+d.amount || 0), 0)), color: "#6f42c1" },
        { label: `Pending Invoices (${pendInv.length})`, val: pendInv.reduce((s, d) => s + (+d.amount || 0), 0), disp: inr(pendInv.reduce((s, d) => s + (+d.amount || 0), 0)), color: "#ffc107" },
      ],
      footer: `${payments.length} recorded payments · ${quotes.length} quotations`,
    };
  }
  if (id === "stat:Conversion") {
    const convPct = leads.length ? Math.round((won.length / leads.length) * 100) : 0;
    return {
      chartType: "gauge",
      gaugePct: convPct,
      gaugeLabel: "Win Rate",
      title: "Conversion Funnel",
      subtitle: `${convPct}% won`,
      action: () => go("pipeline"),
      bars: byStage(),
      footer: `${won.length} converted out of ${leads.length} leads`,
    };
  }
  if (id === "stat:Overdue") {
    const odLeads = op.filter((l) => l.follow && followDay(l.follow) < t);
    const toDays = (f) => {
      const a = Date.parse(`${followDay(f)}T00:00:00Z`);
      const b = Date.parse(`${t}T00:00:00Z`);
      return Number.isFinite(a) && Number.isFinite(b) ? Math.max(1, Math.round((b - a) / 864e5)) : 1;
    };
    const d12 = odLeads.filter((l) => toDays(l.follow) <= 2).length;
    const d35 = odLeads.filter((l) => { const x = toDays(l.follow); return x >= 3 && x <= 5; }).length;
    const d6p = odLeads.filter((l) => toDays(l.follow) >= 6).length;
    return {
      chartType: "column",
      title: "Overdue Follow-ups (Ageing)",
      subtitle: `${odLeads.length} overdue`,
      action: () => go("follow", { followTab: "overdue" }),
      bars: [
        { label: "1-2 days", val: d12, disp: String(d12), color: "#ffc107" },
        { label: "3-5 days", val: d35, disp: String(d35), color: "#f97316" },
        { label: "6+ days", val: d6p, disp: String(d6p), color: "#e41f07" },
      ],
      footer: `${odLeads.length} overdue leads grouped by ageing`,
    };
  }
  if (id === "stat:Today's follow-ups" || id === "nav:follow" || id === "nav:notifications" || id === "widget:due") {
    const upcoming = op.filter((l) => l.follow && followDay(l.follow) > t).length;
    const todayCnt = Math.max(0, due.length - od);
    const notSet = Math.max(0, op.length - od - todayCnt - upcoming);
    return {
      chartType: "column",
      title: "Follow-ups Status",
      subtitle: `${due.length} due`,
      action: () => go(id === "nav:notifications" ? "notifications" : "follow"),
      bars: [
        { label: "Overdue", val: od, disp: String(od), color: "#e41f07" },
        { label: "Today", val: todayCnt, disp: String(todayCnt), color: "#ffc107" },
        { label: "Upcoming", val: upcoming, disp: String(upcoming), color: "#0dcaf0" },
        { label: "Not Set", val: notSet, disp: String(notSet), color: "#6c757d" },
      ],
      footer: `${od} overdue · ${todayCnt} scheduled today`,
    };
  }
  if (id.startsWith("wa:") || id === "nav:waweb") {
    return {
      chartType: "donut",
      title: "WhatsApp Activity",
      subtitle: waStats ? `${waStats.total} chats` : `${aiChats.length} AI chats`,
      action: () => go("waweb"),
      bars: [
        { label: "New (24h)", val: waStats?.newMsgs || 0, disp: String(waStats?.newMsgs || 0), color: "#0dcaf0" },
        { label: "Unread Chats", val: waStats?.unread || 0, disp: String(waStats?.unread || 0), color: "#ffc107" },
        { label: "High Intent", val: waStats?.hot || 0, disp: String(waStats?.hot || 0), color: "#198754" },
        { label: "AI Replies", val: aiChats.length, disp: String(aiChats.length), color: "#6f42c1" },
      ],
      footer: "Live WhatsApp Web & AI conversation metrics",
    };
  }
  if (id.startsWith("meta:") || id === "nav:adreport") {
    const camps = (ad?.campaigns || []).slice(0, 5);
    return {
      chartType: "hbar",
      title: "Meta Ads Performance",
      subtitle: ad?.totals ? money(ad.totals.spend, ad.currency) : "Ad Report",
      action: () => go("adreport"),
      bars: camps.length
        ? camps.map((c) => ({
            label: c.campaign || c.name || "Campaign",
            val: +c.spend || 0,
            disp: `${money(c.spend, ad?.currency)} · ${c.metaLeads || 0}L`,
            color: "#e41f07",
          }))
        : bySource(),
      footer: ad?.totals ? `${ad.totals.metaLeads || 0} Meta leads · CPL ${money(ad.totals.cpl, ad.currency)}` : "Connect Meta Ads to see campaign spend",
    };
  }
  if (id === "nav:calls") {
    const ans = calls.filter((c) => /ans|connect/i.test(c.status || "")).length;
    const miss = calls.filter((c) => /miss|no|unans/i.test(c.status || "")).length;
    const other = Math.max(0, calls.length - ans - miss);
    return {
      chartType: "column",
      title: "Calls Overview",
      subtitle: `${calls.length} calls`,
      action: () => go("calls"),
      bars: [
        { label: "Answered / Connected", val: ans, disp: String(ans), color: "#198754" },
        { label: "Missed / Not Answered", val: miss, disp: String(miss), color: "#e41f07" },
        { label: "Other Logs", val: other, disp: String(other), color: "#0dcaf0" },
      ],
      footer: `${calls.length} total call logs recorded`,
    };
  }
  if (id === "nav:quotations") {
    const quotes = inv.filter((d) => d.type !== "Invoice");
    const sent = quotes.filter((d) => d.status === "Sent").length;
    const paid = quotes.filter((d) => d.status === "Paid").length;
    const draft = Math.max(0, quotes.length - sent - paid);
    return {
      chartType: "stacked",
      title: "Quotations Overview",
      subtitle: `${quotes.length} estimates`,
      action: () => go("quotations"),
      bars: [
        { label: "Sent", val: sent, disp: String(sent), color: "#0dcaf0" },
        { label: "Paid / Accepted", val: paid, disp: String(paid), color: "#198754" },
        { label: "Draft / Other", val: draft, disp: String(draft), color: "#ffc107" },
      ],
      footer: `Total value: ${inr(quotes.reduce((s, d) => s + (+d.amount || 0), 0))}`,
    };
  }
  if (id === "nav:users") {
    const palette = ["#e41f07", "#0dcaf0", "#198754", "#ffc107", "#6f42c1"];
    return {
      chartType: "radar",
      title: "Team Workload",
      subtitle: `${OWNERS.length} owners`,
      action: () => go("users"),
      bars: OWNERS.map((o, idx) => {
        const m = leads.filter((l) => l.owner === o);
        return { label: o, val: m.length, disp: `${m.length} leads`, color: palette[idx % palette.length] };
      }),
      footer: "Normalized multi-measure team performance",
    };
  }
  if (id === "nav:tree") {
    return {
      chartType: "tree",
      title: "Number Tree",
      subtitle: `${leads.length} leads`,
      action: () => go("tree"),
      bars: bySource(),
      footer: "All Numbers -> WhatsApp Number -> Ad / No ad -> Stage -> Lead",
    };
  }
  if (id === "nav:integrations") {
    return {
      chartType: "stacked",
      title: "Integrations Health",
      subtitle: "Status",
      action: () => go("integrations"),
      bars: [
        { label: "WhatsApp Web", val: waStats ? 1 : 0, disp: waStats ? "Online" : "Idle", color: "#198754" },
        { label: "Meta Ads", val: ad?.totals ? 1 : 0, disp: ad?.totals ? "Synced" : "Idle", color: "#0dcaf0" },
        { label: "CRM Sync", val: 1, disp: "Active", color: "#6366f1" },
      ],
      footer: "Connection status & sync health only (no keys/secrets)",
    };
  }
  if (id === "nav:gmail") {
    const emailActs = acts.filter((a) => a.type === "email" || /email|mail|gmail/i.test(a.text || ""));
    return {
      chartType: "area",
      title: "Email & Outreach",
      subtitle: `${emailActs.length} emails`,
      action: () => go("gmail"),
      bars: [
        { label: "Email Logs", val: emailActs.length, disp: String(emailActs.length), color: "#e41f07" },
        { label: "Leads with Email", val: leads.filter((l) => l.email).length, disp: String(leads.filter((l) => l.email).length), color: "#0dcaf0" },
        { label: "Total Activities", val: acts.length, disp: String(acts.length), color: "#198754" },
      ],
      footer: "Click Open to compose or check Gmail inbox",
    };
  }
  if (id.startsWith("line:")) {
    const last7 = Array.from({ length: 7 }, (_, i) => day(i - 6));
    const vals = computeMetricSeries(id, { leads, acts, calls, inv, payments }, last7);
    const lbl = id === "line:leads" ? "Leads Deep-Dive" : id === "line:calls" ? "Calls Deep-Dive" : "Activity Deep-Dive";
    const col = id === "line:leads" ? "#e41f07" : id === "line:calls" ? "#199d5b" : "#0dcaf0";
    const sum7 = vals.reduce((a, b) => a + b, 0);
    return {
      chartType: "area",
      title: lbl,
      subtitle: `${sum7} in 7d`,
      action: () => go(id === "line:calls" ? "calls" : "leads"),
      bars: last7.map((d, idx) => ({
        label: d.slice(8) + "/" + d.slice(5, 7),
        val: vals[idx],
        disp: String(vals[idx]),
        color: col,
      })),
      footer: `7-day trend + intensity heatmap for ${lbl}`,
    };
  }
  const navInfo = NAV_LABELS[id.replace(/^nav:/, "")];
  return {
    chartType: "treemap",
    title: navInfo ? navInfo[0] : id,
    subtitle: "Source breakdown",
    action: () => go(id.startsWith("nav:") ? id.slice(4) : "leads"),
    bars: bySource(),
    footer: `${leads.length} total leads by source`,
  };
}

const CHART_TYPES = [
  "timeline",
  "tree",
  "column",
  "donut",
  "hbar",
  "area",
  "line",
  "funnel",
  "stacked",
  "gauge",
  "heatmap",
  "radar",
  "lollipop",
  "treemap",
  "waterfall",
  "scatter",
  "sankey",
];

export function getValidChartTypes(node, { hasTarget = false, hasTimestamps = true, hasAds = false } = {}) {
  if (node?.unit === "status") return ["stacked", "column"];
  if (node?.source === "numbers") return ["tree", "stacked", "treemap", "column"];
  const base = ["column", "hbar", "donut", "treemap", "stacked", "lollipop"];
  if (node?.groupBy === "day" || node?.groupBy === "hour" || node?.source === "activities") {
    base.unshift("area", "line");
  }
  if (node?.source === "followups") {
    base.unshift("timeline");
  }
  if (node?.groupBy === "stage" || node?.groupBy === "priority" || node?.source === "leads" || node?.source === "followups") {
    base.push("funnel", "area", "line", "radar", "sankey");
  }
  if (node?.unit === "INR") base.push("waterfall");
  if (node?.unit === "percent") base.unshift("gauge");
  if (node?.source === "users") base.unshift("radar");
  if (node?.source === "ads" || hasAds) base.push("scatter");
  if (hasTimestamps && (node?.source === "calls" || node?.source === "activities" || node?.source === "wa" || node?.source === "leads")) {
    base.push("heatmap");
  }
  if (hasTarget) base.push("bullet");
  return Array.from(new Set(base)).filter((t) => CHART_TYPES.includes(t));
}

export function DashboardGraphCard({
  id,
  ctx,
  headerTools,
  compareIds = [],
  onUnmerge = null,
  isFullWidth = false,
  tier = "medium",
  customNode = null,
  onUpdateNode = null,
  onFocusNode = null,
  openLead = null,
}) {
  const [hov, setHov] = useState(null);
  const [overrideType, setOverrideType] = useState(null);
  const [hiddenSeries, setHiddenSeries] = useState([]);
  const primaryNode = customNode
    ? { ...customNode }
    : nodeFromLegacyId(id, compareIds);
  if (!customNode && compareIds.length) {
    primaryNode.series = (primaryNode.series || []).map((s) => ({
      ...s,
      visible: !hiddenSeries.includes(s.id),
    }));
  }
  const compResult = buildComparisonResult(primaryNode, {
    leads: ctx.leads,
    acts: ctx.crm?.acts,
    calls: ctx.crm?.calls,
    inv: ctx.crm?.inv,
    payments: ctx.crm?.payments,
    waStats: ctx.waStats,
    ad: ctx.ad,
  });
  const baseSpec = buildGraphSpec(id, ctx);
  const spec = customNode
    ? {
        chartType: customNode.chartType || baseSpec.chartType || "column",
        title: customNode.label || baseSpec.title,
        subtitle: compResult.primary.headline,
        action: () => (onFocusNode ? onFocusNode(primaryNode) : baseSpec.action()),
        bars: compResult.primary.buckets.map((b) => ({
          label: b.label,
          val: b.value,
          disp: b.disp,
          color: b.color,
        })),
        footer: compResult.primary.isDeepest
          ? `Deepest level · ${compResult.primary.records.length} actual records`
          : `${compResult.primary.records.length} matching records · Click any bar to drill down`,
      }
    : baseSpec;
  const primaryStat = getStatMeta(id, ctx);
  const compared = compareIds
    .map((cid) => ({ cid, stat: getStatMeta(cid, ctx), spec: buildGraphSpec(cid, ctx) }))
    .filter((x) => x.stat);
  const bars = spec.bars.slice(0, 6);
  const max = Math.max(1, ...bars.map((b) => b.val || 0));
  const total = bars.reduce((s, b) => s + (b.val || 0), 0) || 1;
  const activeBar = hov != null ? bars[hov] : null;
  const chartType = overrideType || spec.chartType || "column";

  const makeDrillChild = (label) => {
    const field =
      primaryNode.groupBy === "stage"
        ? "stage"
        : primaryNode.groupBy === "priority"
          ? "priority"
          : primaryNode.groupBy === "owner"
            ? "owner"
            : primaryNode.groupBy === "source"
              ? "source"
              : primaryNode.groupBy === "day"
                ? "day"
                : primaryNode.groupBy === "hour"
                  ? "hour"
                  : "status";
    return drillDownNode(primaryNode, {
      filter: { field, op: field === "day" ? "day" : "eq", value: label, label },
    });
  };

  const toggleSeriesVis = (cid) => {
    setHiddenSeries((prev) => (prev.includes(cid) ? prev.filter((x) => x !== cid) : [...prev, cid]));
  };

  const validTypes = getValidChartTypes(primaryNode, {
    hasTarget: false,
    hasTimestamps: true,
    hasAds: Boolean(ctx.ad?.campaigns?.length),
  });

  const cycleChartType = (e) => {
    e.stopPropagation();
    const curIdx = validTypes.indexOf(chartType);
    setOverrideType(validTypes[(curIdx + 1) % validTypes.length]);
  };

  const renderComparisonChart = () => {
    const seriesColors = ["#0dcaf0", "#e41f07", "#198754", "#6f42c1", "#ffc107", "#ec4899", "#14b8a6"];
    const visibleCompared = compared.filter((c) => !hiddenSeries.includes(c.cid));
    const allSeries = [
      { key: id, title: primaryStat?.label || spec.title, subtitle: spec.subtitle, bars: spec.bars, color: seriesColors[0] },
      ...visibleCompared.map((c, i) => ({
        key: c.cid,
        title: c.stat.label,
        subtitle: String(c.stat.value),
        bars: c.spec.bars,
        color: seriesColors[(i + 1) % seriesColors.length],
      })),
    ];

    const seriesPills = (
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        <span
          className="badge d-inline-flex align-items-center gap-1"
          style={{ background: "#fff", color: "#1e293b", border: `1.5px solid ${seriesColors[0]}`, fontSize: 11, padding: "3px 7px" }}
        >
          <span style={{ width: 7, height: 7, borderRadius: "50%", background: seriesColors[0] }} />
          <span>{primaryStat?.label || spec.title}:</span>
          <b>{spec.subtitle}</b>
        </span>
        {compared.map((c, i) => {
          const col = seriesColors[(i + 1) % seriesColors.length];
          const isHidden = hiddenSeries.includes(c.cid);
          return (
            <span
              key={c.cid}
              className="badge d-inline-flex align-items-center gap-1 crm-no-drag"
              style={{
                background: "#fff",
                color: "#1e293b",
                border: `1.5px solid ${col}`,
                fontSize: 11,
                padding: "3px 7px",
                opacity: isHidden ? 0.5 : 1,
                cursor: onUnmerge ? "grab" : "default",
                touchAction: "none",
              }}
              title={onUnmerge ? `Drag out to separate ${c.stat.label} into its own card` : undefined}
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => {
                if (!onUnmerge || e.target.closest("button")) return;
                e.stopPropagation();
                if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
                const sx = e.clientX;
                const sy = e.clientY;
                let active = false;
                let ghost = null;
                const onMove = (me) => {
                  if (!active && Math.hypot(me.clientX - sx, me.clientY - sy) >= 8) active = true;
                  if (active) {
                    if (!ghost && typeof document !== "undefined") {
                      ghost = document.createElement("div");
                      ghost.style.cssText =
                        "position:fixed;left:0;top:0;z-index:10060;background:#0f172a;color:#fff;padding:5px 11px;border-radius:99px;font-size:12px;font-weight:600;box-shadow:0 8px 24px rgba(15,23,42,.28);pointer-events:none;will-change:transform;";
                      ghost.textContent = `Drop to separate ${c.stat.label}`;
                      document.body.appendChild(ghost);
                    }
                    if (ghost) ghost.style.transform = `translate3d(${Math.round(me.clientX + 14)}px,${Math.round(me.clientY - 14)}px,0)`;
                  }
                };
                const cleanup = () => {
                  window.removeEventListener("pointermove", onMove);
                  window.removeEventListener("pointerup", onUp);
                  window.removeEventListener("mouseup", onUp);
                  window.removeEventListener("pointercancel", cleanup);
                  if (ghost) {
                    ghost.remove();
                    ghost = null;
                  }
                };
                const onUp = (ue) => {
                  const moved = Math.hypot((ue.clientX ?? sx) - sx, (ue.clientY ?? sy) - sy);
                  cleanup();
                  if (active && moved >= 36) onUnmerge(c.cid);
                };
                window.addEventListener("pointermove", onMove, { passive: true });
                window.addEventListener("pointerup", onUp);
                window.addEventListener("mouseup", onUp);
                window.addEventListener("pointercancel", cleanup);
              }}
            >
              <span style={{ width: 7, height: 7, borderRadius: "50%", background: col }} />
              <span>{c.stat.label}:</span>
              <b>{c.stat.value}</b>
              <button
                type="button"
                className="btn btn-sm p-0 border-0 ms-1"
                style={{ color: "#475569", lineHeight: 1, fontSize: 11 }}
                title={isHidden ? "Show series" : "Hide series"}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleSeriesVis(c.cid);
                }}
              >
                <i className={`ti ti-${isHidden ? "eye-off" : "eye"}`} />
              </button>
              {onUnmerge && (
                <button
                  type="button"
                  className="btn btn-sm p-0 border-0"
                  style={{ color: "#dc2626", lineHeight: 1, fontSize: 13 }}
                  title="Remove from comparison"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUnmerge(c.cid);
                  }}
                >
                  ×
                </button>
              )}
            </span>
          );
        })}
      </div>
    );

    const compatBar = (
      <div className="d-flex flex-wrap align-items-center gap-2 fs-11">
        {compResult.incompatibilityNotes.length > 0 && (
          <div className="alert alert-warning py-1 px-2 mb-0 w-100 fs-11">
            <i className="ti ti-info-circle me-1" />
            {compResult.incompatibilityNotes[0]}
          </div>
        )}
        {compResult.extras.map((ex) =>
          ex.diffText ? (
            <span key={ex.node.id} className="badge badge-soft-secondary">
              {ex.node.label}: Diff {ex.diffText} · Ratio {ex.ratioText}
            </span>
          ) : (
            <span key={ex.node.id} className="badge badge-soft-info">
              {ex.compat.reason}
            </span>
          ),
        )}
      </div>
    );

    if (compResult.layoutMode === "small_multiples" || compResult.layoutMode === "side_by_side") {
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {seriesPills}
          {compatBar}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
            {allSeries.map((s) => {
              const sMax = Math.max(1, ...s.bars.map((b) => b.val || 0));
              return (
                <div key={s.key} className="rounded-2 p-2 bg-white border">
                  <div className="d-flex justify-content-between align-items-center mb-1 fs-11">
                    <b className="text-truncate">{s.title}</b>
                    <span style={{ color: s.color, fontWeight: 700 }}>{s.subtitle}</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 48 }}>
                    {s.bars.slice(0, 6).map((b) => (
                      <div
                        key={b.label}
                        title={`${b.label}: ${b.disp}`}
                        style={{
                          flex: 1,
                          height: `${b.val ? Math.max(12, Math.round((b.val / sMax) * 100)) : 6}%`,
                          background: s.color,
                          borderRadius: "3px 3px 0 0",
                          opacity: b.val ? 0.9 : 0.25,
                        }}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    const primaryLabels = bars.map((b) => b.label);
    const sharesLabels = compared.some((c) =>
      c.spec.bars.some((b) => primaryLabels.includes(b.label))
    );

    const categories = sharesLabels
      ? primaryLabels
      : allSeries.map((s) => s.title);

    const groupedRows = sharesLabels
      ? categories.map((cat) => ({
          label: cat,
          values: allSeries.map((s) => {
            const match = s.bars.find((b) => b.label === cat);
            return {
              series: s.title,
              val: match?.val || 0,
              disp: match?.disp || "0",
              color: s.color,
            };
          }),
        }))
      : allSeries.map((s) => {
          const sumVal = s.bars.reduce((acc, b) => acc + (b.val || 0), 0);
          return {
            label: s.title,
            values: [
              {
                series: s.title,
                val: sumVal,
                disp: s.subtitle,
                color: s.color,
              },
            ],
          };
        });

    const gMax = Math.max(
      1,
      ...groupedRows.flatMap((r) => r.values.map((v) => v.val || 0))
    );

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {seriesPills}
        {compatBar}

        <div
          style={{
            position: "relative",
            height: isFullWidth ? 186 : 152,
            display: "grid",
            gridTemplateColumns: `repeat(${Math.max(1, groupedRows.length)}, minmax(0, 1fr))`,
            gap: 10,
            alignItems: "end",
            paddingTop: 20,
          }}
        >
          {[0.25, 0.5, 0.75, 1].map((g) => (
            <div
              key={g}
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                bottom: Math.round(g * (isFullWidth ? 138 : 108)) + 22,
                borderTop: "1px dashed #e2e8f0",
                pointerEvents: "none",
              }}
            />
          ))}
          {groupedRows.map((row) => (
            <div
              key={row.label}
              style={{
                position: "relative",
                zIndex: 1,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "flex-end",
                height: "100%",
                minWidth: 0,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "flex-end",
                  justifyContent: "center",
                  gap: 6,
                  width: "100%",
                  height: isFullWidth ? 144 : 112,
                }}
              >
                {row.values.map((v) => {
                  const pct = v.val ? Math.max(8, Math.round((v.val / gMax) * 100)) : 4;
                  const h = Math.round((pct / 100) * (isFullWidth ? 124 : 96));
                  return (
                    <div
                      key={v.series}
                      title={`${v.series} (${row.label}): ${v.disp}`}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        flex: isFullWidth ? "0 1 38px" : "0 1 28px",
                        minWidth: 12,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 9.5,
                          fontWeight: 700,
                          color: "#334155",
                          marginBottom: 2,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {v.disp}
                      </span>
                      <div
                        style={{
                          width: "100%",
                          height: h,
                          borderRadius: "6px 6px 2px 2px",
                          background: v.color,
                          opacity: v.val ? 0.92 : 0.22,
                        }}
                      />
                    </div>
                  );
                })}
              </div>
              <span
                className="text-truncate w-100 text-center"
                style={{ fontSize: 11, color: "#64748b", marginTop: 6 }}
                title={row.label}
              >
                {row.label}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const renderChartVisual = () => {
    if (compared.length > 0) return renderComparisonChart();
    if (chartType === "stacked" || chartType === "lollipop") {
      // Keep crisp custom renderers below
    } else {
      const hmData =
        chartType === "heatmap"
          ? computeHeatmapMatrix(id, {
              leads: ctx.leads,
              acts: ctx.crm?.acts,
              calls: ctx.crm?.calls,
              inv: ctx.crm?.inv,
              payments: ctx.crm?.payments,
            })
          : null;
      const scatterData =
        chartType === "scatter"
          ? (ctx.ad?.campaigns || []).slice(0, 12).map((c) => ({
              name: c.campaign || c.name || "Campaign",
              value: [+c.spend || 0, +(c.metaLeads || c.leads || 0)],
            }))
          : null;
      const sankeyData =
        chartType === "sankey"
          ? (() => {
              const srcNames = Array.from(new Set(ctx.leads.map((l) => l.source || "Direct"))).slice(0, 4);
              const stgNames = STAGES;
              const nodes = [...srcNames, ...stgNames].map((name) => ({ name }));
              const links = [];
              srcNames.forEach((src) => {
                stgNames.forEach((stg) => {
                  const cnt = ctx.leads.filter((l) => (l.source || "Direct") === src && l.stage === stg).length;
                  if (cnt > 0) links.push({ source: src, target: stg, value: cnt });
                });
              });
              return links.length ? { nodes, links } : null;
            })()
          : null;
      const radarData =
        chartType === "radar"
          ? (() => {
              const maxL = Math.max(1, ...OWNERS.map((o) => ctx.leads.filter((l) => l.owner === o).length));
              return {
                indicators: [
                  { name: "Leads", max: maxL },
                  { name: "Open", max: maxL },
                  { name: "Won", max: maxL },
                ],
                series: OWNERS.slice(0, 3).map((o) => {
                  const m = ctx.leads.filter((l) => l.owner === o);
                  return {
                    name: o,
                    value: [m.length, m.filter(isOpen).length, m.filter((l) => l.stage === "Won").length],
                  };
                }),
              };
            })()
          : null;

      if (chartType === "timeline") {
        const srcLeads = compResult.primary.records.length ? compResult.primary.records : (ctx.leads || []);
        return <FollowUpTimelineChart leads={srcLeads} compact />;
      }

      if (chartType === "tree") {
        return (
          <NumberTreeBox
            crm={ctx}
            tier={tier}
            openLead={openLead}
            height={isFullWidth ? 360 : tier === "large" ? 280 : 210}
          />
        );
      }

      return (
        <EChartBox
          type={chartType}
          bars={bars}
          heatmap={hmData}
          sankey={sankeyData}
          scatter={scatterData}
          radar={radarData}
          subtitle={spec.subtitle}
          gaugePct={spec.gaugePct ?? Math.min(100, Math.round(((bars[0]?.val || 0) / total) * 100))}
          height={isFullWidth ? 210 : 172}
          onClickItem={(name) => {
            if (onUpdateNode) onUpdateNode(makeDrillChild(name));
          }}
        />
      );
    }
    if (chartType === "donut") {
      const R = 50;
      const C = 2 * Math.PI * R;
      let off = 0;
      const arcs = bars
        .filter((b) => b.val > 0)
        .map((b, idx) => {
          const len = (b.val / total) * C;
          const arc = { ...b, idx, len, off };
          off += len;
          return arc;
        });
      return (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-around",
            gap: 16,
            flexWrap: "wrap",
            padding: "4px 0",
          }}
        >
          <svg width="132" height="132" viewBox="0 0 132 132" style={{ flexShrink: 0 }}>
            <circle cx="66" cy="66" r={R} fill="none" stroke="#e2e8f0" strokeWidth="18" />
            {arcs.map((a) => (
              <circle
                key={a.label}
                cx="66"
                cy="66"
                r={R}
                fill="none"
                stroke={a.color}
                strokeWidth={hov === a.idx ? "22" : "18"}
                strokeDasharray={`${a.len} ${C}`}
                strokeDashoffset={-a.off}
                transform="rotate(-90 66 66)"
                style={{
                  transition: "stroke-width .15s ease, opacity .15s ease",
                  opacity: hov != null && hov !== a.idx ? 0.4 : 1,
                }}
                onMouseEnter={() => setHov(a.idx)}
                onMouseLeave={() => setHov(null)}
              />
            ))}
            <text x="66" y="63" textAnchor="middle" fontSize="15" fontWeight="700" fill="#1e293b">
              {activeBar ? activeBar.disp : spec.subtitle}
            </text>
            <text x="66" y="80" textAnchor="middle" fontSize="10" fill="#64748b">
              {activeBar ? activeBar.label.slice(0, 12) : "Total"}
            </text>
          </svg>
          <div style={{ flex: "1 1 160px", display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
            {bars.map((b, idx) => (
              <div
                key={b.label}
                onMouseEnter={() => setHov(idx)}
                onMouseLeave={() => setHov(null)}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  fontSize: 12,
                  opacity: hov != null && hov !== idx ? 0.45 : 1,
                }}
              >
                <span className="text-truncate" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ width: 8, height: 8, borderRadius: "50%", background: b.color, flexShrink: 0 }} />
                  <span className="text-truncate">{b.label}</span>
                </span>
                <b>{b.disp}</b>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (chartType === "hbar") {
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          {bars.map((b, idx) => {
            const pct = b.val ? Math.max(6, Math.round((b.val / max) * 100)) : 0;
            const isHov = hov === idx;
            return (
              <div
                key={b.label}
                onMouseEnter={() => setHov(idx)}
                onMouseLeave={() => setHov(null)}
                style={{ opacity: hov != null && !isHov ? 0.5 : 1, transition: "opacity .15s ease" }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 3, gap: 8 }}>
                  <span className="text-truncate fw-medium">{b.label}</span>
                  <b className="flex-shrink-0">{b.disp}</b>
                </div>
                <div style={{ height: 10, background: "#e2e8f0", borderRadius: 99, overflow: "hidden" }}>
                  <div
                    style={{
                      width: `${pct}%`,
                      height: "100%",
                      borderRadius: 99,
                      background: b.color,
                      transition: "width .3s ease",
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      );
    }

    if (chartType === "area" || chartType === "line") {
      const W = 440;
      const H = 148;
      const padL = 32;
      const padR = 16;
      const padT = 16;
      const baseY = 122;
      const spanH = baseY - padT;
      const pts = bars.map((b, idx) => {
        const x =
          bars.length > 1
            ? padL + (idx / (bars.length - 1)) * (W - padL - padR)
            : (padL + W - padR) / 2;
        const y = baseY - (b.val ? Math.max(8, (b.val / max) * spanH) : 0);
        return { x, y, b, idx };
      });
      const smoothCurve = (points) => {
        if (!points.length) return "";
        if (points.length === 1) return `M${points[0].x.toFixed(1)},${points[0].y.toFixed(1)}`;
        return points.reduce((acc, pt, i) => {
          if (i === 0) return `M${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
          const p0 = points[i - 1];
          const cx = (p0.x + pt.x) / 2;
          return (
            acc +
            ` C${cx.toFixed(1)},${p0.y.toFixed(1)} ${cx.toFixed(1)},${pt.y.toFixed(1)} ${pt.x.toFixed(1)},${pt.y.toFixed(1)}`
          );
        }, "");
      };
      const lineD = smoothCurve(pts);
      const areaD = pts.length
        ? `${lineD} L${pts[pts.length - 1].x.toFixed(1)},${baseY} L${pts[0].x.toFixed(1)},${baseY} Z`
        : "";
      const strokeC = bars[0]?.color || "#0dcaf0";
      const gradId = `grad-${id.replace(/[^a-z0-9]/gi, "")}`;
      return (
        <div>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            style={{ width: "100%", height: 152, display: "block" }}
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={strokeC} stopOpacity={chartType === "line" ? "0" : "0.34"} />
                <stop offset="100%" stopColor={strokeC} stopOpacity={chartType === "line" ? "0" : "0.02"} />
              </linearGradient>
            </defs>
            {[0, 0.33, 0.66, 1].map((g) => {
              const y = baseY - g * spanH;
              const tickVal = Math.round(max * g);
              return (
                <g key={g}>
                  <line
                    x1={padL}
                    x2={W - padR}
                    y1={y}
                    y2={y}
                    stroke="#e2e8f0"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={padL - 6}
                    y={y + 3}
                    textAnchor="end"
                    fontSize="9.5"
                    fill="#94a3b8"
                  >
                    {tickVal}
                  </text>
                </g>
              );
            })}
            {areaD && <path d={areaD} fill={`url(#${gradId})`} />}
            {lineD && (
              <path
                d={lineD}
                fill="none"
                stroke={strokeC}
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            {pts.map((p) => (
              <g key={p.b.label}>
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={hov === p.idx ? 5.5 : 4}
                  fill="#fff"
                  stroke={p.b.color}
                  strokeWidth="2.5"
                  onMouseEnter={() => setHov(p.idx)}
                  onMouseLeave={() => setHov(null)}
                />
                <text
                  x={p.x}
                  y={140}
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight={hov === p.idx ? "700" : "500"}
                  fill={hov === p.idx ? "#1e293b" : "#64748b"}
                >
                  {p.b.label.length > 10 ? p.b.label.slice(0, 9) + "…" : p.b.label}
                </text>
              </g>
            ))}
          </svg>
        </div>
      );
    }

    if (chartType === "funnel") {
      return (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 7, padding: "4px 0" }}>
          {bars.map((b, idx) => {
            const wPct = Math.max(26, Math.round((b.val / max) * 100));
            return (
              <div
                key={b.label}
                onMouseEnter={() => setHov(idx)}
                onMouseLeave={() => setHov(null)}
                style={{
                  width: `${wPct}%`,
                  minWidth: 140,
                  background: b.color,
                  color: "#fff",
                  borderRadius: 8,
                  padding: "5px 12px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  fontSize: 12,
                  fontWeight: 600,
                  opacity: hov != null && hov !== idx ? 0.55 : 1,
                  transition: "width .25s ease, opacity .15s ease",
                }}
              >
                <span className="text-truncate">{b.label}</span>
                <span>{b.disp}</span>
              </div>
            );
          })}
        </div>
      );
    }

    if (chartType === "stacked") {
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: "6px 0" }}>
          <div style={{ display: "flex", height: 26, borderRadius: 10, overflow: "hidden", background: "#e2e8f0" }}>
            {bars.map((b, idx) => {
              const pct = (b.val / total) * 100;
              if (!pct) return null;
              return (
                <div
                  key={b.label}
                  onMouseEnter={() => setHov(idx)}
                  onMouseLeave={() => setHov(null)}
                  title={`${b.label}: ${b.disp}`}
                  style={{
                    width: `${pct}%`,
                    background: b.color,
                    opacity: hov != null && hov !== idx ? 0.45 : 1,
                    transition: "opacity .15s ease",
                  }}
                />
              );
            })}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 8 }}>
            {bars.map((b, idx) => (
              <div
                key={b.label}
                onMouseEnter={() => setHov(idx)}
                onMouseLeave={() => setHov(null)}
                className="rounded-2 p-2"
                style={{ background: "#fff", border: `1px solid ${hov === idx ? b.color : "#e2e8f0"}` }}
              >
                <div style={{ fontSize: 11, color: "#64748b" }} className="text-truncate">
                  {b.label}
                </div>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: b.color }}>{b.disp}</div>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (chartType === "heatmap") {
      const hm = computeHeatmapMatrix(id, {
        leads: ctx.leads,
        acts: ctx.crm?.acts,
        calls: ctx.crm?.calls,
        inv: ctx.crm?.inv,
        payments: ctx.crm?.payments,
      });
      const baseColor = bars[0]?.color || "#0dcaf0";
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: "4px 0" }}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "72px repeat(7, minmax(0, 1fr))",
              gap: 5,
              alignItems: "center",
            }}
          >
            <span />
            {hm.days.map((d) => (
              <span key={d} className="text-center" style={{ fontSize: 10, color: "#64748b", fontWeight: 600 }}>
                {d}
              </span>
            ))}
            {hm.slots.map((slot, rIdx) => (
              <div key={slot} style={{ display: "contents" }}>
                <span style={{ fontSize: 10.5, color: "#64748b", fontWeight: 500 }}>{slot}</span>
                {hm.grid[rIdx].map((cnt, cIdx) => {
                  const alpha = cnt ? Math.max(0.22, cnt / hm.max) : 0.06;
                  return (
                    <div
                      key={`${rIdx}-${cIdx}`}
                      title={`${hm.days[cIdx]} ${slot}: ${cnt}`}
                      style={{
                        height: 22,
                        borderRadius: 5,
                        background: cnt ? baseColor : "#e2e8f0",
                        opacity: cnt ? alpha : 0.45,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: 10,
                        fontWeight: 700,
                        color: alpha > 0.55 ? "#fff" : "#334155",
                      }}
                    >
                      {cnt || ""}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (chartType === "radar") {
      const n = Math.max(3, bars.length);
      const cx = 90;
      const cy = 74;
      const R = 54;
      const polyPts = (scale) =>
        bars
          .map((b, i) => {
            const ang = (Math.PI * 2 * i) / n - Math.PI / 2;
            const r = R * scale * (b.val ? Math.max(0.18, b.val / max) : 0.12);
            return `${(cx + Math.cos(ang) * r).toFixed(1)},${(cy + Math.sin(ang) * r).toFixed(1)}`;
          })
          .join(" ");
      const strokeC = bars[0]?.color || "#7b4bd6";
      return (
        <div style={{ display: "flex", justifyContent: "center" }}>
          <svg width="210" height="154" viewBox="0 0 180 148">
            {[0.33, 0.66, 1].map((s) => (
              <polygon
                key={s}
                points={Array.from({ length: n }, (_, i) => {
                  const ang = (Math.PI * 2 * i) / n - Math.PI / 2;
                  return `${(cx + Math.cos(ang) * R * s).toFixed(1)},${(cy + Math.sin(ang) * R * s).toFixed(1)}`;
                }).join(" ")}
                fill="none"
                stroke="#e2e8f0"
              />
            ))}
            <polygon points={polyPts(1)} fill={strokeC} fillOpacity="0.22" stroke={strokeC} strokeWidth="2" />
            {bars.map((b, i) => {
              const ang = (Math.PI * 2 * i) / n - Math.PI / 2;
              const lx = cx + Math.cos(ang) * (R + 14);
              const ly = cy + Math.sin(ang) * (R + 12);
              return (
                <text key={b.label} x={lx} y={ly} textAnchor="middle" fontSize="8.5" fill="#64748b">
                  {b.label.slice(0, 8)}
                </text>
              );
            })}
          </svg>
        </div>
      );
    }

    if (chartType === "lollipop") {
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          {bars.map((b, idx) => {
            const pct = b.val ? Math.max(8, Math.round((b.val / max) * 100)) : 4;
            return (
              <div
                key={b.label}
                onMouseEnter={() => setHov(idx)}
                onMouseLeave={() => setHov(null)}
                style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12 }}
              >
                <span className="text-truncate" style={{ width: 92, color: "#475569" }}>{b.label}</span>
                <div style={{ flex: 1, position: "relative", height: 14, display: "flex", alignItems: "center" }}>
                  <div style={{ width: `${pct}%`, height: 3, background: b.color, borderRadius: 4 }} />
                  <div style={{ width: 11, height: 11, borderRadius: "50%", background: "#fff", border: `3px solid ${b.color}`, marginLeft: -5 }} />
                </div>
                <b style={{ fontSize: 11.5 }}>{b.disp}</b>
              </div>
            );
          })}
        </div>
      );
    }

    if (chartType === "tree") {
      return (
        <NumberTreeBox
          crm={ctx}
          tier={tier}
          openLead={openLead}
          height={isFullWidth ? 360 : tier === "large" ? 280 : 210}
        />
      );
    }

    if (chartType === "treemap") {
      return (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, minHeight: 132 }}>
          {bars.map((b, idx) => {
            const share = Math.max(18, Math.round(((b.val || 0) / total) * 100));
            return (
              <div
                key={b.label}
                onMouseEnter={() => setHov(idx)}
                onMouseLeave={() => setHov(null)}
                style={{
                  flex: `${share} 1 95px`,
                  background: b.color,
                  color: "#fff",
                  borderRadius: 8,
                  padding: "8px 10px",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  opacity: hov != null && hov !== idx ? 0.55 : 0.92,
                }}
              >
                <span className="text-truncate" style={{ fontSize: 11, opacity: 0.9 }}>{b.label}</span>
                <b style={{ fontSize: 14 }}>{b.disp}</b>
              </div>
            );
          })}
        </div>
      );
    }

    if (chartType === "waterfall") {
      let running = 0;
      return (
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(1, bars.length)}, minmax(0, 1fr))`, gap: 8, height: 148, alignItems: "end", paddingTop: 18 }}>
          {bars.map((b, idx) => {
            const prevPct = Math.round((running / total) * 90);
            running += b.val || 0;
            const hPct = b.val ? Math.max(10, Math.round(((b.val || 0) / total) * 90)) : 5;
            return (
              <div
                key={b.label}
                onMouseEnter={() => setHov(idx)}
                onMouseLeave={() => setHov(null)}
                style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%" }}
              >
                <span style={{ fontSize: 10.5, fontWeight: 700, color: "#334155", marginBottom: 3 }}>{b.disp}</span>
                <div style={{ width: "68%", height: `${hPct}%`, marginBottom: `${Math.min(60, prevPct)}%`, background: b.color, borderRadius: 5, opacity: b.val ? 0.9 : 0.25 }} />
                <span className="text-truncate w-100 text-center" style={{ fontSize: 10.5, color: "#64748b", marginTop: 4 }}>{b.label}</span>
              </div>
            );
          })}
        </div>
      );
    }

    if (chartType === "gauge") {
      const pct = spec.gaugePct ?? Math.min(100, Math.round(((bars[0]?.val || 0) / total) * 100));
      const r = 52;
      const halfC = Math.PI * r;
      const dash = (pct / 100) * halfC;
      return (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", padding: "4px 0" }}>
          <svg width="180" height="102" viewBox="0 0 180 102">
            <path d="M 28 86 A 62 62 0 0 1 152 86" fill="none" stroke="#e2e8f0" strokeWidth="14" strokeLinecap="round" />
            <path
              d="M 28 86 A 62 62 0 0 1 152 86"
              fill="none"
              stroke="#198754"
              strokeWidth="14"
              strokeLinecap="round"
              strokeDasharray={`${dash * 1.19} ${halfC * 1.5}`}
            />
            <text x="90" y="72" textAnchor="middle" fontSize="22" fontWeight="700" fill="#1e293b">
              {pct}%
            </text>
            <text x="90" y="90" textAnchor="middle" fontSize="11" fill="#64748b">
              {spec.gaugeLabel || spec.subtitle}
            </text>
          </svg>
        </div>
      );
    }

    const colH = isFullWidth ? 196 : 158;
    const barMaxPx = isFullWidth ? 142 : 110;
    return (
      <div
        style={{
          position: "relative",
          height: colH,
          display: "grid",
          gridTemplateColumns: `repeat(${Math.max(1, bars.length)}, minmax(0, 1fr))`,
          gap: 12,
          alignItems: "end",
          paddingTop: 22,
          paddingLeft: 6,
          paddingRight: 6,
        }}
      >
        {[0.25, 0.5, 0.75, 1].map((g) => (
          <div
            key={g}
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: Math.round(g * (barMaxPx + 4)) + 24,
              borderTop: "1px dashed #e2e8f0",
              pointerEvents: "none",
            }}
          />
        ))}
        {bars.map((b, idx) => {
          const pct = b.val ? Math.max(10, Math.round((b.val / max) * 100)) : 5;
          const barH = Math.round((pct / 100) * barMaxPx);
          const isHov = hov === idx;
          const dimmed = hov != null && !isHov;
          return (
            <div
              key={b.label}
              onMouseEnter={() => setHov(idx)}
              onMouseLeave={() => setHov(null)}
              style={{
                position: "relative",
                zIndex: 1,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "flex-end",
                height: "100%",
                minWidth: 0,
                opacity: dimmed ? 0.5 : 1,
                transition: "opacity .15s ease, transform .15s ease",
                transform: isHov ? "translateY(-2px)" : "none",
              }}
            >
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: isHov ? b.color : "#334155",
                  marginBottom: 5,
                  whiteSpace: "nowrap",
                }}
              >
                {b.disp}
              </span>
              <div
                style={{
                  width: isFullWidth ? "min(56px, 64%)" : "min(42px, 70%)",
                  height: barH,
                  borderRadius: "8px 8px 3px 3px",
                  background: b.color,
                  boxShadow: isHov ? "0 6px 16px rgba(15,23,42,.18)" : b.val ? "0 3px 8px rgba(15,23,42,.10)" : "none",
                  opacity: b.val ? 0.92 : 0.25,
                  transition: "height .25s ease, box-shadow .15s ease",
                }}
              />
              <span
                className="text-truncate w-100 text-center"
                style={{
                  fontSize: 11,
                  fontWeight: isHov ? 600 : 500,
                  color: isHov ? "#1e293b" : "#64748b",
                  marginTop: 7,
                }}
                title={b.label}
              >
                {b.label}
              </span>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="card mb-0 h-100 d-flex flex-column" style={{ minWidth: 0, overflow: "hidden" }}>
      <div className="card-header py-2 px-3 d-flex justify-content-between align-items-center gap-2 crm-rgl-handle">
        <div className="min-width-0">
          <h6 className="mb-0 fw-semibold text-truncate">{spec.title}</h6>
        </div>
        <div className="d-flex align-items-center gap-1 flex-shrink-0 crm-no-drag">
          <span className="badge badge-soft-secondary" style={{ fontSize: 10.5 }}>
            {compResult.primary.timeLabel}
          </span>
          {compResult.primary.delta && (
            <span className="badge badge-soft-success" style={{ fontSize: 10.5 }}>
              {compResult.primary.delta}
            </span>
          )}
          <span className="badge badge-soft-info">{spec.subtitle}</span>
          {onFocusNode && (
            <button
              type="button"
              className="btn btn-sm py-0 px-1 crm-no-drag"
              title="Focus mode (double-click)"
              style={{
                background: "#fff",
                border: "1px solid #e2e8f0",
                color: "#475569",
                fontSize: 11,
              }}
              onClick={(e) => {
                e.stopPropagation();
                onFocusNode(primaryNode);
              }}
            >
              ⛶
            </button>
          )}
          <div style={{ minWidth: 112 }} onClick={(e) => e.stopPropagation()}>
            <DynamicSelect
              sm
              ariaLabel="Switch graph style"
              value={chartType}
              onChange={(v) => setOverrideType(v)}
              options={validTypes.map((t) => ({
                value: t,
                label: t === "hbar" ? "Bar (H)" : t[0].toUpperCase() + t.slice(1),
              }))}
            />
          </div>
          <button
            type="button"
            className="btn btn-sm py-0 px-2"
            style={{
              background: "#fff",
              border: "1px solid #e2e8f0",
              color: "#334155",
              fontSize: 12,
            }}
            onClick={spec.action}
          >
            Open
          </button>
          {headerTools}
        </div>
      </div>
      <div
        className="card-body p-3 crm-no-drag"
        onDoubleClick={() => onFocusNode && onFocusNode(primaryNode)}
        style={{
          display: "flex",
          flexDirection: "column",
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          gap: 10,
        }}
      >
        {(primaryNode.history?.length || 0) > 0 && (
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 px-2 py-1 rounded bg-light border fs-11 crm-no-drag">
            <div className="d-flex flex-wrap align-items-center gap-1">
              {[...(primaryNode.history || []), primaryNode].map((b, i, arr) => (
                <span key={`${b.id}-${i}`} className="d-inline-flex align-items-center gap-1">
                  {i > 0 && <i className="ti ti-chevron-right fs-10 text-muted" />}
                  <span className={i === arr.length - 1 ? "fw-bold text-dark" : "text-muted"}>
                    {b.label}
                  </span>
                </span>
              ))}
            </div>
            {onUpdateNode && (
              <div className="d-flex align-items-center gap-1">
                <button
                  type="button"
                  className="btn btn-sm py-0 px-1 bg-white border"
                  style={{ fontSize: 10.5 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdateNode(rollUpNode(primaryNode));
                  }}
                >
                  ← Back
                </button>
                <button
                  type="button"
                  className="btn btn-sm py-0 px-1 bg-white border"
                  style={{ fontSize: 10.5 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdateNode(collapseNodeToRoot(primaryNode));
                  }}
                >
                  ↺ Root
                </button>
              </div>
            )}
          </div>
        )}
        <div
          className="rounded-3 p-3 crm-click position-relative"
          style={{
            background: "linear-gradient(180deg, #f8fafc 0%, #ffffff 100%)",
            border: "1px solid #e8eef5",
          }}
          onClick={chartType === "tree" ? undefined : spec.action}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 8,
              minHeight: 20,
            }}
          >
            <span style={{ fontSize: 11, color: "#64748b", fontWeight: 500 }}>
              {activeBar
                ? `${activeBar.label}: ${activeBar.disp} (${Math.round(((activeBar.val || 0) / total) * 100)}%)`
                : "Hover to inspect · Switch graph style above"}
            </span>
            <div className="d-flex align-items-center gap-1 flex-wrap" onClick={(e) => e.stopPropagation()}>
              {(primaryNode.source === "followups" || primaryNode.source === "leads") && onUpdateNode && (
                [
                  ...(primaryNode.source === "followups" ? [{ key: "status", label: "Status" }] : [{ key: "stage", label: "Stage" }]),
                  { key: "priority", label: "Priority" },
                  ...(primaryNode.source === "followups" ? [{ key: "stage", label: "Stage" }] : []),
                  { key: "owner", label: "Owner" },
                ].map((gb) => {
                  const act = primaryNode.groupBy === gb.key;
                  return (
                    <button
                      key={gb.key}
                      type="button"
                      className="btn btn-sm py-0 px-2"
                      style={{
                        fontSize: 10.5,
                        fontWeight: 600,
                        background: act ? "#eff6ff" : "#fff",
                        color: act ? "#1d4ed8" : "#64748b",
                        border: `1px solid ${act ? "#93c5fd" : "#e2e8f0"}`,
                        borderRadius: 6,
                      }}
                      onClick={() => onUpdateNode({ ...primaryNode, groupBy: gb.key })}
                    >
                      {gb.label}
                    </button>
                  );
                })
              )}
              {activeBar && (
                <span
                  className="badge badge-soft-info"
                  style={{ fontSize: 10.5 }}
                >
                  {Math.round(((activeBar.val || 0) / total) * 100)}%
                </span>
              )}
            </div>
          </div>

          {renderChartVisual()}
        </div>

        {(id.startsWith("line:") ||
          (isFullWidth &&
            (id === "nav:calls" ||
              id === "nav:waweb" ||
              id.startsWith("wa:") ||
              id === "stat:Today's leads"))) &&
          chartType !== "heatmap" && (() => {
          const hm = computeHeatmapMatrix(id, {
            leads: ctx.leads,
            acts: ctx.crm?.acts,
            calls: ctx.crm?.calls,
            inv: ctx.crm?.inv,
            payments: ctx.crm?.payments,
          });
          const baseColor = bars[0]?.color || "#0dcaf0";
          return (
            <div className="rounded-3 p-2" style={{ background: "#f8fafc", border: "1px solid #eef2f7" }}>
              <div className="d-flex justify-content-between align-items-center mb-2 px-1">
                <span style={{ fontSize: 11, fontWeight: 600, color: "#475569" }}>
                  Intensity Heat Graph (Time Slot × Day)
                </span>
                <span style={{ fontSize: 10.5, color: "#64748b" }}>Peak: {hm.max}</span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "66px repeat(7, minmax(0, 1fr))", gap: 4, alignItems: "center" }}>
                <span />
                {hm.days.map((d) => (
                  <span key={d} className="text-center" style={{ fontSize: 9.5, color: "#64748b", fontWeight: 600 }}>{d}</span>
                ))}
                {hm.slots.map((slot, rIdx) => (
                  <div key={slot} style={{ display: "contents" }}>
                    <span style={{ fontSize: 10, color: "#64748b" }}>{slot}</span>
                    {hm.grid[rIdx].map((cnt, cIdx) => {
                      const alpha = cnt ? Math.max(0.22, cnt / hm.max) : 0.08;
                      return (
                        <div
                          key={`${rIdx}-${cIdx}`}
                          title={`${hm.days[cIdx]} ${slot}: ${cnt}`}
                          style={{
                            height: 18,
                            borderRadius: 4,
                            background: cnt ? baseColor : "#e2e8f0",
                            opacity: cnt ? alpha : 0.45,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: 9.5,
                            fontWeight: 700,
                            color: alpha > 0.55 ? "#fff" : "#334155",
                          }}
                        >
                          {cnt || ""}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))",
            gap: 8,
          }}
        >
          {bars.map((b, idx) => {
            const share = Math.round(((b.val || 0) / total) * 100);
            const barPct = b.val ? Math.max(6, Math.round((b.val / max) * 100)) : 0;
            const isHov = hov === idx;
            return (
              <div
                key={b.label}
                className="crm-click rounded-2 px-2 py-2 crm-no-drag"
                draggable
                title={`Click to drill into ${b.label} · Drag to empty space to open as a new card`}
                onDragStart={(e) => {
                  e.stopPropagation();
                  e.dataTransfer.effectAllowed = "copy";
                  e.dataTransfer.setData(
                    "application/x-crm-drill",
                    JSON.stringify(makeDrillChild(b.label)),
                  );
                }}
                onMouseEnter={() => setHov(idx)}
                onMouseLeave={() => setHov(null)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (onUpdateNode) onUpdateNode(makeDrillChild(b.label));
                  else spec.action();
                }}
                style={{
                  minWidth: 0,
                  background: isHov ? "#f8fafc" : "#fff",
                  border: `1px solid ${isHov ? b.color : "#eef2f7"}`,
                  transition: "border-color .15s ease, background .15s ease",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 6,
                    fontSize: 12,
                    marginBottom: 4,
                  }}
                >
                  <span
                    className="text-truncate"
                    style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}
                  >
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: "50%",
                        background: b.color,
                        flexShrink: 0,
                      }}
                    />
                    <span className="text-truncate fw-medium">{b.label}</span>
                  </span>
                  <span className="flex-shrink-0" style={{ fontSize: 11.5 }}>
                    <b>{b.disp}</b>{" "}
                    <span className="text-muted">({share}%)</span>
                  </span>
                </div>
                <div className="crm-bar" style={{ height: 5 }}>
                  <i style={{ width: `${barPct}%`, background: b.color }} />
                </div>
              </div>
            );
          })}
        </div>

        {(tier === "large" || tier === "full") && compResult.primary.records.length > 0 && (
          <div className="d-flex flex-wrap gap-2 fs-11 crm-no-drag">
            {["owner", "stage", "priority"].map((dim) => {
              const counts = new Map();
              compResult.primary.records.forEach((r) => {
                const k = dim === "owner" ? r.owner || "Unassigned" : dim === "priority" ? r.followPriority || "Unset" : r.stage || r.status || "";
                if (k) counts.set(k, (counts.get(k) || 0) + 1);
              });
              const entries = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5);
              if (!entries.length) return null;
              return (
                <div key={dim} className="flex-grow-1 rounded border p-2 bg-light" style={{ minWidth: 160 }}>
                  <div className="fw-semibold text-muted mb-1 text-capitalize">By {dim}</div>
                  <div className="d-flex flex-wrap gap-1">
                    {entries.map(([k, v]) => {
                      const pm = dim === "priority" ? PRIO_META[k] : null;
                      return (
                        <button
                          key={k}
                          type="button"
                          draggable
                          className="btn btn-sm py-0 px-2 border d-inline-flex align-items-center gap-1"
                          style={{ fontSize: 11, background: pm ? pm.bg : "#fff", color: pm ? pm.color : "#334155", borderColor: pm ? pm.color + "55" : "#dee2e6" }}
                          title={`Click or drag ${k} to drill down`}
                          onDragStart={(e) => {
                            e.stopPropagation();
                            e.dataTransfer.setData(
                              "application/x-crm-drill",
                              JSON.stringify(drillDownNode(primaryNode, { filter: { field: dim, op: "eq", value: k, label: k } })),
                            );
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onUpdateNode) onUpdateNode(drillDownNode(primaryNode, { filter: { field: dim, op: "eq", value: k, label: k } }));
                          }}
                        >
                          {k}: <b>{v}</b>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {(isFullWidth || tier === "full") && compResult.primary.records.length > 0 && (
          <div className="table-responsive border rounded crm-no-drag" style={{ maxHeight: 170 }}>
            <table className="table table-sm table-hover mb-0 fs-12">
              <thead className="table-light">
                <tr>
                  <th>Name / Item</th>
                  <th>Phone</th>
                  <th>Stage / Status</th>
                  <th>Priority</th>
                  <th>Owner</th>
                  <th>Follow-up</th>
                  <th>Overdue</th>
                  <th>Value</th>
                </tr>
              </thead>
              <tbody>
                {compResult.primary.records.slice(0, 10).map((r, rIdx) => {
                  const lid = r.leadId || (r.phone ? r.id : "");
                  const pm = PRIO_META[r.followPriority];
                  return (
                    <tr
                      key={r.id || rIdx}
                      className={lid && openLead ? "crm-click" : ""}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (lid && openLead) openLead(lid);
                      }}
                    >
                      <td className="text-truncate" style={{ maxWidth: 160 }}>
                        {r.name || r.campaign || r.text || r.phone || r.id}
                      </td>
                      <td className="text-muted">{r.phone || "—"}</td>
                      <td>{r.stage || r.status || r.type || "—"}</td>
                      <td>{pm ? <span className="badge" style={{ background: pm.bg, color: pm.color, fontWeight: 600 }}>{r.followPriority}</span> : <span className="text-muted">—</span>}</td>
                      <td>{r.owner || r.by || "—"}</td>
                      <td>{r.follow ? String(r.follow).slice(0, 10) : "—"}</td>
                      <td className={r.daysOverdue ? "text-danger fw-semibold" : "text-muted"}>
                        {r.daysOverdue ? `${r.daysOverdue}d` : "—"}
                      </td>
                      <td>{r.value != null ? inr(r.value) : r.amount != null ? inr(r.amount) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="pt-2 border-top fs-12 text-muted">{spec.footer}</div>
      </div>
    </div>
  );
}

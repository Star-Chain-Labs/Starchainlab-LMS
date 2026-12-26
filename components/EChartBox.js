"use client";
import { useEffect, useRef } from "react";
import * as echarts from "echarts";

function buildEChartOption(type, { bars = [], heatmap = null, sankey = null, scatter = null, radar = null, subtitle = "", gaugePct = 0 }) {
  const reduced =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  const animDur = reduced ? 0 : 260;

  const baseTooltip = {
    trigger: type === "donut" || type === "funnel" || type === "treemap" || type === "sankey" || type === "gauge" ? "item" : "axis",
    backgroundColor: "#ffffff",
    borderColor: "#e2e8f0",
    borderWidth: 1,
    textStyle: { color: "#1e293b", fontSize: 12 },
  };

  if (type === "line" || type === "area") {
    const col = bars[0]?.color || "#0dcaf0";
    return {
      animationDuration: animDur,
      tooltip: baseTooltip,
      grid: { left: 40, right: 16, top: 18, bottom: 26 },
      xAxis: {
        type: "category",
        data: bars.map((b) => b.label),
        axisLine: { lineStyle: { color: "#e2e8f0" } },
        axisLabel: { color: "#64748b", fontSize: 11 },
      },
      yAxis: {
        type: "value",
        splitLine: { lineStyle: { color: "#eef2f7", type: "dashed" } },
        axisLabel: { color: "#94a3b8", fontSize: 10 },
      },
      series: [
        {
          type: "line",
          smooth: true,
          symbolSize: 7,
          data: bars.map((b) => b.val || 0),
          lineStyle: { width: 2.8, color: col },
          itemStyle: { color: col },
          areaStyle:
            type === "area"
              ? {
                  color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                    { offset: 0, color: "rgba(13, 202, 240, 0.28)" },
                    { offset: 1, color: "rgba(13, 202, 240, 0.02)" },
                  ]),
                }
              : undefined,
        },
      ],
    };
  }

  if (type === "column") {
    return {
      animationDuration: animDur,
      tooltip: baseTooltip,
      grid: { left: 44, right: 14, top: 18, bottom: 28 },
      xAxis: {
        type: "category",
        data: bars.map((b) => b.label),
        axisLine: { lineStyle: { color: "#e2e8f0" } },
        axisLabel: { color: "#64748b", fontSize: 11, interval: 0, overflow: "truncate", width: 72 },
      },
      yAxis: {
        type: "value",
        splitLine: { lineStyle: { color: "#eef2f7", type: "dashed" } },
        axisLabel: { color: "#94a3b8", fontSize: 10 },
      },
      series: [
        {
          type: "bar",
          barMaxWidth: 38,
          data: bars.map((b) => ({
            value: b.val || 0,
            itemStyle: { color: b.color || "#0dcaf0", borderRadius: [6, 6, 2, 2] },
          })),
        },
      ],
    };
  }

  if (type === "bar" || type === "hbar") {
    return {
      animationDuration: animDur,
      tooltip: baseTooltip,
      grid: { left: 96, right: 24, top: 10, bottom: 20 },
      xAxis: {
        type: "value",
        splitLine: { lineStyle: { color: "#eef2f7", type: "dashed" } },
        axisLabel: { color: "#94a3b8", fontSize: 10 },
      },
      yAxis: {
        type: "category",
        inverse: true,
        data: bars.map((b) => b.label),
        axisLine: { lineStyle: { color: "#e2e8f0" } },
        axisLabel: { color: "#334155", fontSize: 11, width: 88, overflow: "truncate" },
      },
      series: [
        {
          type: "bar",
          barMaxWidth: 16,
          data: bars.map((b) => ({
            value: b.val || 0,
            itemStyle: { color: b.color || "#e41f07", borderRadius: [0, 6, 6, 0] },
          })),
        },
      ],
    };
  }

  if (type === "donut") {
    const shortCenter = String(subtitle || "").replace(/\s+total\s+/i, " ").slice(0, 14);
    return {
      animationDuration: animDur,
      tooltip: { ...baseTooltip, formatter: "{b}: {c} ({d}%)" },
      title: {
        text: shortCenter,
        left: "center",
        top: "center",
        textStyle: { fontSize: 12, fontWeight: 700, color: "#1e293b" },
      },
      series: [
        {
          type: "pie",
          radius: ["54%", "78%"],
          avoidLabelOverlap: true,
          label: { show: false },
          itemStyle: { borderColor: "#fff", borderWidth: 2 },
          data: bars.map((b) => ({
            name: b.label,
            value: b.val || 0,
            itemStyle: { color: b.color || "#0dcaf0" },
          })),
        },
      ],
    };
  }

  if (type === "treemap") {
    return {
      animationDuration: animDur,
      tooltip: baseTooltip,
      series: [
        {
          type: "treemap",
          roam: false,
          breadcrumb: { show: false },
          label: { show: true, formatter: "{b}\n{c}", fontSize: 11 },
          itemStyle: { borderColor: "#fff", borderWidth: 2, gapWidth: 2 },
          data: bars.map((b) => ({
            name: b.label,
            value: Math.max(1, b.val || 0),
            itemStyle: { color: b.color || "#0dcaf0" },
          })),
        },
      ],
    };
  }

  if (type === "funnel") {
    return {
      animationDuration: animDur,
      tooltip: { ...baseTooltip, formatter: "{b}: {c}" },
      series: [
        {
          type: "funnel",
          left: "10%",
          top: 10,
          bottom: 10,
          width: "80%",
          minSize: "20%",
          maxSize: "100%",
          sort: "none",
          gap: 4,
          label: { show: true, position: "inside", color: "#fff", fontSize: 11, fontWeight: 600 },
          data: bars.map((b) => ({
            name: b.label,
            value: b.val || 0,
            itemStyle: { color: b.color || "#0dcaf0", borderWidth: 0 },
          })),
        },
      ],
    };
  }

  if (type === "gauge") {
    return {
      animationDuration: animDur,
      tooltip: baseTooltip,
      series: [
        {
          type: "gauge",
          startAngle: 180,
          endAngle: 0,
          min: 0,
          max: 100,
          radius: "95%",
          center: ["50%", "72%"],
          progress: { show: true, width: 14, roundCap: true, itemStyle: { color: "#198754" } },
          axisLine: { lineStyle: { width: 14, color: [[1, "#e2e8f0"]] } },
          pointer: { show: false },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: { show: false },
          detail: {
            valueAnimation: !reduced,
            formatter: "{value}%",
            offsetCenter: [0, "-12%"],
            fontSize: 22,
            fontWeight: 700,
            color: "#1e293b",
          },
          data: [{ value: Math.max(0, Math.min(100, Math.round(gaugePct))) }],
        },
      ],
    };
  }

  if (type === "radar" && radar) {
    return {
      animationDuration: animDur,
      tooltip: baseTooltip,
      legend: { bottom: 0, textStyle: { fontSize: 10 } },
      radar: {
        radius: "58%",
        center: ["50%", "44%"],
        indicator: radar.indicators,
        axisName: { color: "#64748b", fontSize: 10 },
      },
      series: [
        {
          type: "radar",
          data: radar.series,
        },
      ],
    };
  }

  if (type === "scatter" && scatter) {
    return {
      animationDuration: animDur,
      tooltip: {
        ...baseTooltip,
        trigger: "item",
        formatter: (p) => `${p.data.name}<br/>Spend: ${p.data.value[0]} · Leads: ${p.data.value[1]}`,
      },
      grid: { left: 48, right: 18, top: 18, bottom: 28 },
      xAxis: { name: "Spend", nameLocation: "middle", nameGap: 18, splitLine: { lineStyle: { type: "dashed" } }, axisLabel: { fontSize: 10 } },
      yAxis: { name: "Leads", splitLine: { lineStyle: { type: "dashed" } }, axisLabel: { fontSize: 10 } },
      series: [
        {
          type: "scatter",
          symbolSize: (val) => Math.max(10, Math.min(28, Math.sqrt(val[1] || 1) * 2.2)),
          itemStyle: { color: "#e41f07", opacity: 0.85 },
          data: scatter,
        },
      ],
    };
  }

  if (type === "sankey" && sankey) {
    return {
      animationDuration: animDur,
      tooltip: { ...baseTooltip, trigger: "item" },
      series: [
        {
          type: "sankey",
          left: 10,
          right: 70,
          top: 8,
          bottom: 8,
          emphasis: { focus: "adjacency" },
          nodeAlign: "left",
          label: { fontSize: 10.5, color: "#334155" },
          data: sankey.nodes,
          links: sankey.links,
          lineStyle: { color: "gradient", curveness: 0.5, opacity: 0.45 },
        },
      ],
    };
  }

  if (type === "waterfall") {
    let acc = 0;
    const helpers = [];
    const vals = [];
    bars.forEach((b) => {
      helpers.push(acc);
      const v = b.val || 0;
      acc += v;
      vals.push({ value: v, itemStyle: { color: b.color || "#198754", borderRadius: [4, 4, 0, 0] } });
    });
    return {
      animationDuration: animDur,
      tooltip: baseTooltip,
      grid: { left: 46, right: 14, top: 16, bottom: 26 },
      xAxis: { type: "category", data: bars.map((b) => b.label), axisLabel: { fontSize: 10.5, color: "#64748b" } },
      yAxis: { type: "value", splitLine: { lineStyle: { color: "#eef2f7", type: "dashed" } }, axisLabel: { fontSize: 10 } },
      series: [
        { type: "bar", stack: "wf", itemStyle: { color: "transparent" }, emphasis: { itemStyle: { color: "transparent" } }, data: helpers },
        { type: "bar", stack: "wf", data: vals },
      ],
    };
  }

  if (type === "heatmap" && heatmap) {
    const pts = [];
    heatmap.grid.forEach((row, rIdx) => {
      row.forEach((val, cIdx) => {
        pts.push([cIdx, rIdx, val]);
      });
    });
    return {
      animationDuration: animDur,
      tooltip: {
        ...baseTooltip,
        trigger: "item",
        formatter: (p) => `${heatmap.days[p.value[0]]} ${heatmap.slots[p.value[1]]}: ${p.value[2]}`,
      },
      grid: { left: 66, right: 12, top: 10, bottom: 24 },
      xAxis: { type: "category", data: heatmap.days, axisLabel: { fontSize: 10, color: "#64748b" } },
      yAxis: { type: "category", data: heatmap.slots, axisLabel: { fontSize: 10, color: "#64748b" } },
      visualMap: { min: 0, max: heatmap.max, show: false, inRange: { color: ["#f1f5f9", "#0dcaf0", "#0284c7"] } },
      series: [{ type: "heatmap", data: pts, label: { show: true, fontSize: 10, formatter: (p) => p.value[2] || "" } }],
    };
  }

  return null;
}

export default function EChartBox({
  type,
  bars = [],
  heatmap = null,
  sankey = null,
  scatter = null,
  radar = null,
  subtitle = "",
  gaugePct = 0,
  height = 172,
  onClickItem = null,
}) {
  const ref = useRef(null);
  const instRef = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!instRef.current) {
      instRef.current = echarts.init(el);
    }
    const opt = buildEChartOption(type, { bars, heatmap, sankey, scatter, radar, subtitle, gaugePct });
    if (opt) {
      instRef.current.setOption(opt, true);
    }
    instRef.current.off("click");
    if (onClickItem) {
      instRef.current.on("click", (params) => {
        if (params?.name) onClickItem(params.name);
      });
    }
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => instRef.current?.resize()) : null;
    if (ro) ro.observe(el);
    return () => {
      if (ro) ro.disconnect();
    };
  }, [type, bars, heatmap, sankey, scatter, radar, subtitle, gaugePct, onClickItem]);

  useEffect(() => {
    return () => {
      if (instRef.current) {
        instRef.current.dispose();
        instRef.current = null;
      }
    };
  }, []);

  return <div ref={ref} style={{ width: "100%", height }} />;
}

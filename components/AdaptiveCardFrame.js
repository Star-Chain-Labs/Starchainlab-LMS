"use client";
import { useEffect, useRef, useState } from "react";

export function computeCardTier(width, gridW, gridH) {
  if (gridH <= 1 || (width > 0 && width < 210)) return "micro";
  if (gridH <= 2 || gridW <= 5 || (width > 0 && width < 270)) return "small";
  if (width > 0 && width < 520) return "medium";
  if (width > 0 && width < 840) return "large";
  return "full";
}

export function MiniSparkline({ values = [], color = "#0dcaf0" }) {
  const pts = values.length >= 2 ? values : [0, 0, 0, 0];
  const max = Math.max(1, ...pts);
  const W = 44;
  const H = 20;
  const coords = pts.map((v, i) => {
    const x = (i / Math.max(1, pts.length - 1)) * (W - 4) + 2;
    const y = H - 3 - (v / max) * (H - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true" style={{ flexShrink: 0, display: "block" }}>
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords.join(" ")}
      />
    </svg>
  );
}

export default function AdaptiveCardFrame({ gridW, gridH, children }) {
  const ref = useRef(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r) setSize({ width: Math.round(r.width), height: Math.round(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const tier = computeCardTier(size.width, gridW, gridH);
  return (
    <div ref={ref} className="crm-rgl-card" style={{ containerType: "inline-size" }}>
      {children({ tier, width: size.width, height: size.height })}
    </div>
  );
}

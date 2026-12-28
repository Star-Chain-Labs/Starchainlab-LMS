"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { waCache } from "../lib/waCache";
import { day, last10 } from "../lib/store";
import { startCrmDrag, clearCrmDrag } from "../lib/drag";
import { preloadLeadDetail } from "../lib/preload";
import { toast } from "../lib/toast";
import { Avatar, Modal, Field, Btn } from "./ui";
import WhatsAppIcon from "./WhatsAppIcon";
import { CallingSetupCard, WaCallModal, useCallingStatus } from "./WaCalling";
import { MeetModal } from "./Modals";
import WaAiPlaybookModal from "./WaAiPlaybookModal";

const timeStr = (a) =>
  a
    ? new Date(a)
        .toLocaleTimeString("en-IN", {
          hour: "numeric",
          minute: "2-digit",
          hour12: true,
        })
        .toLowerCase()
    : "";
const dayKey = (a) => {
  const d = new Date(a);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};
const dayLabel = (a) => {
  if (!a) return "";
  const d = new Date(a),
    now = new Date();
  const t0 = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const d0 = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((t0 - d0) / 864e5);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff > 1 && diff < 7)
    return d.toLocaleDateString("en-IN", { weekday: "long" });
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
};
const chatWhen = (a) => {
  if (!a) return "";
  const l = dayLabel(a);
  return l === "Today" ? timeStr(a) : l;
};
const mediaUrl = (p) =>
  p ? "/api/wa-web/media?path=" + encodeURIComponent(p) : "";
const phoneOf = (id) => (id ? String(id).split("@")[0] : "");
const fmtPhone = (v) => {
  const d = String(v || "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) return `+91 ${d.slice(2)}`;
  if (d.length === 10) return `+91 ${d}`;
  return d ? "+" + d : String(v || "");
};
const isNumName = (s) => !s || /^\+?\d[\d\s-]{6,}$/.test(String(s).trim());
const dispName = (c, ld) => {
  const n = String(c?.name || "").trim();
  if (!isNumName(n)) return n;
  if (ld?.name && !isNumName(ld.name)) return ld.name;
  return fmtPhone(phoneOf(c?.id) || n);
};
const Tick = ({ ack = 1 }) =>
  ack >= 2 ? (
    <svg
      width="16"
      height="11"
      viewBox="0 0 18 11"
      fill="none"
      style={{ color: ack >= 3 ? "#53bdeb" : "#8696a0", flexShrink: 0 }}
    >
      <path
        d="M11.76.76L5.5 7.02 2.74 4.26a.75.75 0 1 0-1.06 1.06l3.29 3.29a.75.75 0 0 0 1.06 0l6.79-6.79A.75.75 0 1 0 11.76.76zm4.5 0L10 7.02l-.72-.72-1.06 1.06 1.25 1.25a.75.75 0 0 0 1.06 0l6.79-6.79a.75.75 0 1 0-1.06-1.06z"
        fill="currentColor"
      />
    </svg>
  ) : (
    <svg
      width="12"
      height="11"
      viewBox="0 0 14 11"
      fill="none"
      style={{ color: "#8696a0", flexShrink: 0 }}
    >
      <path
        d="M11.76.76L5.5 7.02 2.74 4.26a.75.75 0 1 0-1.06 1.06l3.29 3.29a.75.75 0 0 0 1.06 0l6.79-6.79A.75.75 0 1 0 11.76.76z"
        fill="currentColor"
      />
    </svg>
  );

const fmtBytes = (b) =>
  !b
    ? ""
    : b < 1024
      ? b + " B"
      : b < 1048576
        ? Math.round(b / 1024) + " kB"
        : (b / 1048576).toFixed(1) + " MB";
const fileExt = (name) => {
  const m = String(name || "").match(/\.([a-z0-9]{1,5})$/i);
  return m ? m[1].toUpperCase() : "FILE";
};
const OG_MEM = new Map();
const EMPTY = [],
  NONE = {};

function WaLinkPreview({ url, crm }) {
  const [og, setOg] = useState(() => OG_MEM.get(url) || null);
  useEffect(() => {
    if (!url || OG_MEM.has(url)) return;
    let ok = true;
    crm
      .api("/wa-web/preview?url=" + encodeURIComponent(url))
      .then((r) => {
        if (ok && r?.ok) {
          OG_MEM.set(url, r);
          setOg(r);
        }
      })
      .catch(() => {});
    return () => {
      ok = false;
    };
  }, [url, crm]);
  if (!og) return null;
  return (
    <a
      href={og.url}
      target="_blank"
      rel="noopener noreferrer"
      className="wa-link-card"
    >
      {og.img && (
        <img
          src={og.img}
          alt=""
          className="wa-link-img"
          onError={(e) => {
            e.currentTarget.style.display = "none";
          }}
        />
      )}
      <div className="wa-link-body">
        <div className="wa-link-title text-truncate">{og.title}</div>
        {og.desc && <div className="wa-link-desc">{og.desc}</div>}
        <div className="wa-link-host">{og.host}</div>
      </div>
    </a>
  );
}

function WaAudioBubble({ src }) {
  const [pct, setPct] = useState(null),
    [blobUrl, setBlobUrl] = useState(""),
    [playing, setPlaying] = useState(false),
    [cur, setCur] = useState(0),
    [dur, setDur] = useState(0),
    audRef = useRef(null);
  const fmtT = (s) => {
    const t = Math.max(0, Math.floor(Number.isFinite(s) ? s : 0));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
  };
  const startDl = async (e) => {
    e.stopPropagation();
    if (pct !== null || blobUrl) return;
    setPct(0);
    try {
      const r = await fetch(src, { credentials: "include" });
      const total = Number(r.headers.get("content-length") || 0);
      if (!r.body) {
        const b = await r.blob();
        setBlobUrl(URL.createObjectURL(b));
        setPct(null);
        return;
      }
      const reader = r.body.getReader(),
        chunks = [];
      let got = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        got += value.length;
        if (total) setPct(Math.min(99, Math.round((got / total) * 100)));
      }
      const b = new Blob(chunks, {
        type: r.headers.get("content-type") || "audio/ogg",
      });
      setBlobUrl(URL.createObjectURL(b));
      setPct(null);
    } catch {
      setPct(null);
      toast.error("Audio download failed");
    }
  };
  const togglePlay = (e) => {
    e.stopPropagation();
    const a = audRef.current;
    if (!a) return;
    if (a.paused) {
      a.play();
      setPlaying(true);
    } else {
      a.pause();
      setPlaying(false);
    }
  };
  if (!blobUrl)
    return (
      <div className="wa-audio-dl" onClick={startDl}>
        <button
          type="button"
          className="wa-audio-btn"
          aria-label="Download audio"
        >
          {pct !== null ? (
            <span style={{ fontSize: 11, fontWeight: 700 }}>{pct}%</span>
          ) : (
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
          )}
        </button>
        <div className="wa-audio-track">
          <div className="wa-audio-bar" style={{ width: (pct || 0) + "%" }} />
        </div>
        <small className="wa-web-sub">
          {pct !== null ? "Downloading…" : "Voice note"}
        </small>
      </div>
    );
  const prog = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;
  const seek = (e) => {
    e.stopPropagation();
    const a = audRef.current;
    if (!a || !dur) return;
    const r = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(
      0,
      Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)),
    );
    a.currentTime = ratio * dur;
    setCur(a.currentTime);
  };
  return (
    <div className="wa-audio-dl" style={{ minWidth: 210, gap: 10 }}>
      <audio
        ref={audRef}
        src={blobUrl}
        preload="metadata"
        onLoadedMetadata={(e) => setDur(e.currentTarget.duration || 0)}
        onDurationChange={(e) => setDur(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => setCur(e.currentTarget.currentTime || 0)}
        onEnded={() => {
          setPlaying(false);
          setCur(0);
        }}
      />
      <button
        type="button"
        className="wa-audio-btn flex-shrink-0"
        onClick={togglePlay}
        aria-label={playing ? "Pause" : "Play"}
      >
        {playing ? (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <rect x="6" y="4" width="4" height="16" />
            <rect x="14" y="4" width="4" height="16" />
          </svg>
        ) : (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <polygon points="6 4 20 12 6 20 6 4" />
          </svg>
        )}
      </button>
      <div style={{ flex: 1, minWidth: 145, display: "flex", flexDirection: "column", gap: 4 }}>
        <div
          onClick={seek}
          role="slider"
          aria-label="Audio progress"
          aria-valuemin={0}
          aria-valuemax={Math.round(dur || 0)}
          aria-valuenow={Math.round(cur || 0)}
          tabIndex={0}
          style={{
            position: "relative",
            width: "100%",
            height: 16,
            display: "flex",
            alignItems: "center",
            cursor: dur ? "pointer" : "default",
          }}
        >
          <div
            style={{
              width: "100%",
              height: 4,
              borderRadius: 99,
              background: "rgba(15,23,42,0.16)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                width: `${prog}%`,
                height: "100%",
                borderRadius: 99,
                background: "#00a884",
                transition: "width .1s linear",
              }}
            />
          </div>
          <span
            style={{
              position: "absolute",
              left: `calc(${prog}% - 6px)`,
              width: 12,
              height: 12,
              borderRadius: "50%",
              background: "#00a884",
              boxShadow: "0 1px 3px rgba(0,0,0,0.28)",
              pointerEvents: "none",
              transition: "left .1s linear",
            }}
          />
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            width: "100%",
            gap: 8,
            fontSize: 11,
            lineHeight: 1.1,
            color: "#64748b",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          <span>{fmtT(cur)}</span>
          <span>{fmtT(dur)}</span>
        </div>
      </div>
    </div>
  );
}

const renderBody = (text) => {
  const parts = String(text || "").split(/(https?:\/\/[^\s]+)/g);
  return parts.map((p, i) =>
    /^https?:\/\//.test(p) ? (
      <a
        key={i}
        href={p}
        target="_blank"
        rel="noopener noreferrer"
        className="text-decoration-underline"
        style={{ color: "#027eb5", wordBreak: "break-all" }}
        onClick={(e) => e.stopPropagation()}
      >
        {p}
      </a>
    ) : (
      p
    ),
  );
};
const isHotMsg = (t) =>
  /price|cost|quote|demo|interested|chahiye|details|plan|buy/i.test(t || "");
const isUnnamed = (name, id) =>
  !name ||
  /^\+?\d[\d\s-]{6,}$/.test(String(name).trim()) ||
  String(name).trim() === phoneOf(id);

function WaZoomModal({ img, gallery, selName, selPic, onClose }) {
  const items = gallery?.length
    ? gallery
    : [{ src: img.src, name: img.name, at: img.at, out: img.out }];
  const [idx, setIdx] = useState(() =>
    Math.max(
      0,
      items.findIndex((x) => x.src === img.src),
    ),
  );
  const cur = items[idx] || items[0];
  const [z, setZ] = useState(1),
    [pos, setPos] = useState({ x: 0, y: 0 }),
    drag = useRef(null),
    pinch = useRef(null),
    lastTap = useRef(0);
  const clampZ = (v) => Math.min(5, Math.max(0.5, +v.toFixed(2)));
  const reset = () => {
    setZ(1);
    setPos({ x: 0, y: 0 });
  };
  const goIdx = (n) => {
    setIdx(n);
    reset();
  };
  const zoomBy = (d) =>
    setZ((prev) => {
      const nx = clampZ(prev + d);
      if (nx <= 1) setPos({ x: 0, y: 0 });
      return nx;
    });
  const copyImg = useCallback(async () => {
    try {
      const res = await fetch(cur.src, { credentials: "include" });
      const raw = await res.blob();
      const bmp = await createImageBitmap(raw);
      const cv = document.createElement("canvas");
      cv.width = bmp.width;
      cv.height = bmp.height;
      cv.getContext("2d").drawImage(bmp, 0, 0);
      const png = await new Promise((r) => cv.toBlob(r, "image/png"));
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": png }),
      ]);
      toast.success("Image copied to clipboard!");
    } catch {
      toast.error("Unable to copy image in this browser");
    }
  }, [cur.src]);
  useEffect(() => {
    const k = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        e.preventDefault();
        copyImg();
        return;
      }
      if (e.key === "ArrowLeft" && idx > 0) goIdx(idx - 1);
      if (e.key === "ArrowRight" && idx < items.length - 1) goIdx(idx + 1);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [copyImg, idx, items.length]);
  const onWheel = (e) => {
    e.preventDefault();
    zoomBy(e.deltaY < 0 ? 0.25 : -0.25);
  };
  const onDown = (e) => {
    if (z <= 1) return;
    e.preventDefault();
    drag.current = { sx: e.clientX, sy: e.clientY, ox: pos.x, oy: pos.y };
  };
  const onMove = (e) => {
    if (!drag.current) return;
    setPos({
      x: drag.current.ox + (e.clientX - drag.current.sx),
      y: drag.current.oy + (e.clientY - drag.current.sy),
    });
  };
  const onUp = () => {
    drag.current = null;
  };
  const dist = (ts) =>
    Math.hypot(ts[0].clientX - ts[1].clientX, ts[0].clientY - ts[1].clientY);
  const onTStart = (e) => {
    if (e.touches.length === 2) {
      drag.current = null;
      pinch.current = { d: dist(e.touches), z };
      return;
    }
    if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTap.current < 280) {
        lastTap.current = 0;
        if (z > 1) reset();
        else setZ(2.5);
        return;
      }
      lastTap.current = now;
      if (z > 1)
        drag.current = {
          sx: e.touches[0].clientX,
          sy: e.touches[0].clientY,
          ox: pos.x,
          oy: pos.y,
        };
    }
  };
  const onTMove = (e) => {
    if (e.touches.length === 2 && pinch.current) {
      e.preventDefault();
      const nx = clampZ(pinch.current.z * (dist(e.touches) / pinch.current.d));
      setZ(nx);
      if (nx <= 1) setPos({ x: 0, y: 0 });
      return;
    }
    if (e.touches.length === 1 && drag.current) {
      e.preventDefault();
      setPos({
        x: drag.current.ox + (e.touches[0].clientX - drag.current.sx),
        y: drag.current.oy + (e.touches[0].clientY - drag.current.sy),
      });
    }
  };
  const onTEnd = (e) => {
    if (e.touches.length < 2) pinch.current = null;
    if (e.touches.length === 0) drag.current = null;
  };
  return (
    <div className="wa-zoom-ov" onClick={onClose}>
      <div className="wa-zoom-bar" onClick={(e) => e.stopPropagation()}>
        <div className="d-flex align-items-center gap-2 min-width-0">
          <WaAvatar
            name={cur.out ? "You" : selName}
            pic={cur.out ? "" : selPic}
          />
          <div className="min-width-0">
            <div
              className="text-white fw-semibold text-truncate"
              style={{ fontSize: 14 }}
            >
              {cur.out ? "You" : selName}
            </div>
            <small
              className="text-white-50 d-block text-truncate"
              style={{ fontSize: 12 }}
            >
              {cur.at ? `${dayLabel(cur.at)} at ${timeStr(cur.at)}` : ""}
            </small>
          </div>
        </div>
        <div className="d-flex align-items-center gap-1 flex-shrink-0">
          <button
            type="button"
            className="wa-zoom-ico"
            onClick={() => zoomBy(-0.25)}
            title="Zoom out"
            aria-label="Zoom out"
          >
            <i className="ti ti-zoom-out" />
          </button>
          <span className="wa-zoom-pct">{Math.round(z * 100)}%</span>
          <button
            type="button"
            className="wa-zoom-ico"
            onClick={() => zoomBy(0.25)}
            title="Zoom in"
            aria-label="Zoom in"
          >
            <i className="ti ti-zoom-in" />
          </button>
          <button
            type="button"
            className="wa-zoom-ico"
            onClick={reset}
            title="Reset zoom"
            aria-label="Reset zoom"
          >
            <i className="ti ti-refresh" />
          </button>
          <button
            type="button"
            className="wa-zoom-ico"
            onClick={copyImg}
            title="Copy image (Ctrl+C)"
            aria-label="Copy image"
          >
            <i className="ti ti-copy" />
          </button>
          <a
            href={cur.src}
            download={cur.name || "image.png"}
            className="wa-zoom-ico"
            title="Download"
            aria-label="Download"
          >
            <i className="ti ti-download" />
          </a>
          <button
            type="button"
            className="wa-zoom-ico"
            onClick={onClose}
            title="Close (Esc)"
            aria-label="Close"
          >
            <i className="ti ti-x" />
          </button>
        </div>
      </div>
      <div
        className="wa-zoom-stage"
        style={{ cursor: z > 1 ? "grab" : "zoom-in" }}
        onClick={(e) => e.stopPropagation()}
        onWheel={onWheel}
        onMouseDown={onDown}
        onMouseMove={onMove}
        onMouseUp={onUp}
        onMouseLeave={onUp}
        onDoubleClick={() => (z > 1 ? reset() : setZ(2.5))}
        onTouchStart={onTStart}
        onTouchMove={onTMove}
        onTouchEnd={onTEnd}
      >
        {idx > 0 && (
          <button
            type="button"
            className="wa-zoom-nav left"
            onClick={() => goIdx(idx - 1)}
            aria-label="Previous image"
          >
            <i className="ti ti-chevron-left" />
          </button>
        )}
        <img
          src={cur.src}
          alt={cur.name}
          draggable={false}
          style={{
            transform: `translate3d(${pos.x}px,${pos.y}px,0) scale(${z})`,
            transition:
              drag.current || pinch.current ? "none" : "transform .12s ease",
            maxWidth: "86vw",
            maxHeight: "70vh",
            objectFit: "contain",
            userSelect: "none",
            pointerEvents: "none",
          }}
        />
        {idx < items.length - 1 && (
          <button
            type="button"
            className="wa-zoom-nav right"
            onClick={() => goIdx(idx + 1)}
            aria-label="Next image"
          >
            <i className="ti ti-chevron-right" />
          </button>
        )}
      </div>
      <div className="wa-zoom-foot" onClick={(e) => e.stopPropagation()}>
        {items.length > 1 && (
          <div className="text-white-50 mb-2" style={{ fontSize: 13 }}>
            {idx + 1} of {items.length}
          </div>
        )}
        {items.length > 1 && (
          <div className="wa-zoom-strip">
            {items.map((it, i) => (
              <button
                key={it.src + i}
                type="button"
                className={"wa-zoom-thumb" + (i === idx ? " active" : "")}
                onClick={() => goIdx(i)}
              >
                <img src={it.src} alt={it.name || ""} />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const GROUP_COLORS = [
  { id: "#dc2626", label: "Most Important" },
  { id: "#f59e0b", label: "Important" },
  { id: "#2563eb", label: "Follow-up" },
  { id: "#16a34a", label: "Good / VIP" },
  { id: "#64748b", label: "Waste" },
];
const LIST_SUGGESTIONS = [
  { id: "#2563eb", label: "New customer" },
  { id: "#f59e0b", label: "New order" },
  { id: "#ef4444", label: "Pending payment" },
  { id: "#a855f7", label: "Paid" },
  { id: "#84cc16", label: "Order complete" },
  { id: "#f472b6", label: "Important" },
  { id: "#2dd4bf", label: "Follow up" },
  { id: "#64748b", label: "Waste" },
];
function WaAvatar({ name, pic, ring }) {
  const [bad, setBad] = useState(false);
  if (pic && !bad)
    return (
      <img
        src={pic}
        alt={name || ""}
        className="wa-pic-avatar"
        style={
          ring
            ? {
                border: `2px solid ${ring}`,
                padding: "1px",
                background: "#fff",
              }
            : undefined
        }
        onError={() => setBad(true)}
      />
    );
  return ring ? (
    <span className="wa-av-ring" style={{ border: `2px solid ${ring}` }}>
      <Avatar n={name} />
    </span>
  ) : (
    <Avatar n={name} />
  );
}

export default function WhatsAppWeb({ crm, filter, openNav, openLead }) {
  const [pbOpen, setPbOpen] = useState(false);
  const sesQ = useQuery(
    {
      queryKey: ["wa", "ses"],
      queryFn: () => crm.api("/wa-web/session"),
      refetchInterval: (x) =>
        x.state.data?.status === "WORKING" ? 20000 : 3000,
    },
    waCache,
  );
  const ses = sesQ.data || null,
    on = ses?.status === "WORKING";
  const setSes = useCallback((v) => waCache.setQueryData(["wa", "ses"], v), []);
  const chatsQ = useQuery(
    {
      queryKey: ["wa", "chats"],
      queryFn: () => crm.api("/wa-web/chats"),
      enabled: on,
      refetchInterval: 5000,
    },
    waCache,
  );
  const bcQ = useQuery(
    {
      queryKey: ["wa", "broadcasts"],
      queryFn: () =>
        crm.api("/wa-web/broadcasts").then((r) => r.broadcasts || []),
      enabled: on,
    },
    waCache,
  );
  const broadcasts = bcQ.data || EMPTY;
  const setBroadcasts = useCallback(
    (v) =>
      waCache.setQueryData(["wa", "broadcasts"], (d) =>
        typeof v === "function" ? v(d || []) : v,
      ),
    [],
  );
  const chats = chatsQ.data?.chats || EMPTY,
    chatColors = chatsQ.data?.colors || NONE,
    chatGroups = chatsQ.data?.groups || EMPTY,
    pins = chatsQ.data?.pins || EMPTY,
    chatsSyncing = on && chatsQ.isPending;
  const patch = useCallback(
    (k, v) =>
      waCache.setQueryData(["wa", "chats"], (d) => ({
        ...d,
        [k]: typeof v === "function" ? v(d?.[k] || []) : v,
      })),
    [],
  );
  const setChats = useCallback((v) => patch("chats", v), [patch]),
    setChatColors = useCallback((v) => patch("colors", v), [patch]),
    setChatGroups = useCallback((v) => patch("groups", v), [patch]),
    setPins = useCallback((v) => patch("pins", v), [patch]);
  const [tab, setTab] = useState(filter?.waTab || "chats"),
    [contacts, setContacts] = useState([]),
    [contactsLoading, setContactsLoading] = useState(false),
    [sel, setSel] = useState(null),
    [q, setQ] = useState(""),
    [txt, setTxt] = useState(""),
    [er, setEr] = useState(""),
    [bz, setBz] = useState(false),
    [files, setFiles] = useState([]),
    [fIdx, setFIdx] = useState(0),
    [ctx, setCtx] = useState(null),
    [msgCtx, setMsgCtx] = useState(null),
    [replyTo, setReplyTo] = useState(null),
    [selMode, setSelMode] = useState(false),
    [picked, setPicked] = useState([]),
    [delModal, setDelModal] = useState(null),
    [chatDel, setChatDel] = useState(null),
    [bcDel, setBcDel] = useState(null),
    [nameModal, setNameModal] = useState(null),
    [newChat, setNewChat] = useState(null),
    [grpModal, setGrpModal] = useState(null),
    [bcModal, setBcModal] = useState(null),
    [rec, setRec] = useState(null),
    [zoomImg, setZoomImg] = useState(null),
    [picModal, setPicModal] = useState(null),
    [profModal, setProfModal] = useState(null),
    [setModal, setSetModal] = useState(null),
    [draftOg, setDraftOg] = useState(null),
    [skipUrl, setSkipUrl] = useState(""),
    [emojiOpen, setEmojiOpen] = useState(false),
    [epTab, setEpTab] = useState("emoji"),
    [epQ, setEpQ] = useState(""),
    [schedOpen, setSchedOpen] = useState(false),
    [waCall, setWaCall] = useState(null),
    [meetCtx, setMeetCtx] = useState(null),
    [schedDate, setSchedDate] = useState(() =>
      new Date(Date.now() + 19800000).toISOString().slice(0, 10),
    ),
    [schedTime, setSchedTime] = useState("17:00"),
    end = useRef(null),
    selId = useRef(null),
    fileRef = useRef(null),
    holdT = useRef(null),
    recRef = useRef(null),
    recInt = useRef(null),
    prevPhone = useRef("");

  const msgsQ = useQuery(
    {
      queryKey: ["wa", "msgs", sel?.id],
      queryFn: () =>
        crm
          .api("/wa-web/messages?chatId=" + encodeURIComponent(sel.id))
          .then((r) => r.messages || []),
      enabled: on && !!sel?.id && !sel?.isBroadcast,
      refetchInterval: 3000,
      staleTime: 0,
    },
    waCache,
  );
  const curBc = sel?.isBroadcast
    ? broadcasts.find((b) => b.id === sel.id) || sel
    : null;
  const msgs = curBc ? curBc.messages || EMPTY : msgsQ.data || EMPTY,
    msgsLoading = !!sel?.id && !sel?.isBroadcast && on && msgsQ.isPending;
  const setMsgs = useCallback(
    (v) =>
      waCache.setQueryData(["wa", "msgs", selId.current], (d) =>
        typeof v === "function" ? v(d || []) : v,
      ),
    [],
  );
  const { status: callingSt } = useCallingStatus(on);
  selId.current = sel?.id;

  useEffect(() => {
    if (filter?.waTab) setTab(filter.waTab);
  }, [filter?.waTab]);
  useEffect(() => {
    if (
      Array.isArray(filter?.waBroadcastMembers) &&
      filter.waBroadcastMembers.length
    ) {
      setBcModal({ name: "", members: filter.waBroadcastMembers, q: "" });
    }
  }, [filter?.waBroadcastKey, filter?.waBroadcastMembers]);
  useEffect(() => {
    const p = last10(filter?.waPhone || "");
    if (!p) return;
    const match = chats.find((c) => last10(phoneOf(c.id)) === p);
    const target = match || {
      id: `91${p}@c.us`,
      name: filter?.waName || p,
      phone: p,
      last: "",
      at: Date.now(),
      unread: 0,
    };
    openChat(target);
    if (filter?.waText) setTxt(filter.waText);
  }, [filter?.waPhone, filter?.waName, filter?.waText]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const vv = window.visualViewport;
    const sync = () => {
      document.documentElement.style.setProperty(
        "--vvh",
        (vv?.height || window.innerHeight) + "px",
      );
    };
    sync();
    vv?.addEventListener("resize", sync);
    window.addEventListener("resize", sync);
    return () => {
      vv?.removeEventListener("resize", sync);
      window.removeEventListener("resize", sync);
      document.documentElement.style.removeProperty("--vvh");
    };
  }, []);

  const [listW, setListW] = useState(() => {
    try {
      const v = Number(localStorage.getItem("waweb_list_w"));
      return v >= 220 && v <= 640 ? v : 340;
    } catch {
      return 340;
    }
  });
  const startResize = (e) => {
    if (window.innerWidth < 992) return;
    e.preventDefault();
    const box = e.currentTarget.previousElementSibling?.getBoundingClientRect();
    const sx = e.clientX,
      sw = box ? box.width : listW;
    let cur = sw;
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {}
    const move = (ev) => {
      cur = Math.round(
        Math.min(
          Math.max(220, sw + (ev.clientX - sx)),
          Math.min(640, window.innerWidth * 0.56),
        ),
      );
      setListW(cur);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      try {
        localStorage.setItem("waweb_list_w", String(cur));
      } catch {}
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const openSettings = () => {
    setSetModal({
      name: ses?.me?.name || "",
      about: ses?.me?.about || "",
      pic: ses?.me?.pic || "",
      fileData: "",
      fileMime: "",
      saving: false,
    });
  };
  const saveMyProfile = async () => {
    if (!setModal) return;
    setSetModal((s) => ({ ...s, saving: true }));
    try {
      await crm.api("/wa-web/session", {
        method: "POST",
        body: {
          action: "profile",
          name: setModal.name,
          status: setModal.about,
          ...(setModal.fileData
            ? { picture: { data: setModal.fileData, mime: setModal.fileMime } }
            : {}),
        },
      });
      toast.success("WhatsApp profile updated!");
      setSetModal(null);
      loadSes();
    } catch (e) {
      toast.error(e.msg || "Failed to update profile");
      setSetModal((s) => (s ? { ...s, saving: false } : null));
    }
  };
  const run = useCallback(async (fn, silent = false) => {
    try {
      await fn();
      setEr("");
      return true;
    } catch (e) {
      if (!silent) setEr(e.msg || "Something went wrong");
      return false;
    }
  }, []);
  const loadSes = useCallback(() => sesQ.refetch(), [sesQ.refetch]);
  useEffect(() => {
    const curP = ses?.me?.phone || "";
    if (!curP) return;
    if (prevPhone.current && prevPhone.current !== curP) {
      waCache.removeQueries({ queryKey: ["wa", "chats"] });
      waCache.removeQueries({ queryKey: ["wa", "msgs"] });
      setSel(null);
      setContacts([]);
    }
    prevPhone.current = curP;
  }, [ses?.me?.phone]);
  useEffect(() => {
    if (sel?.id && chats.some((c) => c.id === sel.id && c.unread))
      setChats((p) =>
        p.map((c) => (c.id === sel.id ? { ...c, unread: 0 } : c)),
      );
  }, [chats, sel?.id, setChats]);
  const PinIcon = ({ size = 15, className = "", title }) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={{ flexShrink: 0 }}
    >
      {title ? <title>{title}</title> : null}
      <path d="M12 17v5" />
      <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
    </svg>
  );
  const TagIcon = ({ size = 15 }) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flexShrink: 0 }}
    >
      <path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z" />
      <circle cx="7.5" cy="7.5" r=".5" fill="currentColor" />
    </svg>
  );
  const UnreadIcon = ({ size = 15 }) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flexShrink: 0 }}
    >
      <rect width="20" height="16" x="2" y="4" rx="2" />
      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
    </svg>
  );
  const togglePin = async (cid) => {
    try {
      const r = await crm.api("/wa-web/chats", {
        method: "POST",
        body: { action: "pin", chatId: cid },
      });
      if (Array.isArray(r.pins)) {
        setPins(r.pins);
        toast.success(r.pins.includes(cid) ? "Chat pinned" : "Chat unpinned");
      }
    } catch (e) {
      toast.error(e.msg || "Failed");
    }
  };
  const toggleUnread = async (c) => {
    const next = !(c.unread > 0);
    try {
      const r = await crm.api("/wa-web/chats", {
        method: "POST",
        body: { action: "unread", chatId: c.id, unread: next },
      });
      setChats((cs) =>
        cs.map((x) =>
          x.id === c.id ? { ...x, unread: r.unread ?? (next ? 1 : 0) } : x,
        ),
      );
      toast.success(next ? "Marked as unread" : "Marked as read");
    } catch (e) {
      toast.error(e.msg || "Failed");
    }
  };
  const ringOf = (c) =>
    c ? chatColors[c.id] || chatColors[last10(phoneOf(c.id))] || "" : "";
  const fetchMsgs = useCallback(
    (id) =>
      crm
        .api("/wa-web/messages?chatId=" + encodeURIComponent(id))
        .then((r) => r.messages || []),
    [crm],
  );
  const loadMsgs = useCallback(() => msgsQ.refetch(), [msgsQ.refetch]);
  const prefetchMsgs = useCallback(
    (id) => {
      if (on && id)
        waCache.prefetchQuery({
          queryKey: ["wa", "msgs", id],
          queryFn: () => fetchMsgs(id),
          staleTime: 15000,
        });
    },
    [on, fetchMsgs],
  );
  useEffect(() => {
    if (on) chats.slice(0, 4).forEach((c) => prefetchMsgs(c.id));
  }, [on, chats.length, prefetchMsgs]);
  useEffect(() => {
    if (on && tab === "contacts") {
      setContactsLoading(true);
      run(async () =>
        setContacts(
          (await crm.api("/wa-web/chats?type=contacts")).contacts || [],
        ),
      ).finally(() => setContactsLoading(false));
    }
  }, [on, tab, run]);
  useEffect(() => {
    setFiles([]);
    setReplyTo(null);
    setSelMode(false);
    setPicked([]);
  }, [sel?.id]);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "nearest" });
  }, [sel?.id, msgs.length]);
  useEffect(() => {
    const u = txt.match(/https?:\/\/[^\s]+/)?.[0] || "";
    if (!u || u === skipUrl) {
      setDraftOg(null);
      return;
    }
    if (OG_MEM.has(u)) {
      setDraftOg(OG_MEM.get(u));
      return;
    }
    const t = setTimeout(() => {
      crm
        .api("/wa-web/preview?url=" + encodeURIComponent(u))
        .then((r) => {
          if (r?.ok) {
            OG_MEM.set(u, r);
            setDraftOg(r);
          } else setDraftOg(null);
        })
        .catch(() => setDraftOg(null));
    }, 350);
    return () => clearTimeout(t);
  }, [txt, skipUrl, crm]);
  useEffect(() => {
    if (!ctx && !msgCtx) return;
    const close = () => {
      setCtx(null);
      setMsgCtx(null);
    };
    const k = (e) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", k);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", k);
    };
  }, [ctx, msgCtx]);
  useEffect(() => {
    const onEsc = (e) => {
      if (e.key !== "Escape" && e.key !== "Esc" && e.keyCode !== 27) return;
      if (ctx || msgCtx) {
        setCtx(null);
        setMsgCtx(null);
        return;
      }
      if (emojiOpen) {
        setEmojiOpen(false);
        return;
      }
      if (schedOpen) {
        setSchedOpen(false);
        return;
      }
      if (zoomImg) {
        setZoomImg(null);
        return;
      }
      if (
        picModal ||
        profModal ||
        setModal ||
        chatDel ||
        delModal ||
        nameModal ||
        newChat ||
        grpModal
      )
        return;
      if (selMode) {
        setSelMode(false);
        setPicked([]);
        return;
      }
      if (replyTo) {
        setReplyTo(null);
        return;
      }
      if (files.length) {
        setFiles([]);
        return;
      }
      if (sel) setSel(null);
    };
    document.addEventListener("keydown", onEsc);
    return () => document.removeEventListener("keydown", onEsc);
  }, [
    ctx,
    msgCtx,
    emojiOpen,
    schedOpen,
    zoomImg,
    picModal,
    profModal,
    chatDel,
    delModal,
    nameModal,
    newChat,
    grpModal,
    selMode,
    replyTo,
    files,
    sel,
  ]);

  const act = async (action, extra) => {
    setEr("");
    setBz(true);
    if (action === "logout") {
      prevPhone.current = "";
      setSel(null);
      setContacts([]);
      waCache.removeQueries({ queryKey: ["wa", "chats"] });
      waCache.removeQueries({ queryKey: ["wa", "msgs"] });
      setSes({ configured: true, status: "STARTING", qr: "" });
    }
    const ok = await run(() =>
      crm.api("/wa-web/session", {
        method: "POST",
        body: { action, ...extra },
      }),
    );
    if (ok) await loadSes();
    setBz(false);
    return ok;
  };
  const openChat = (c) => {
    setSel(c);
    if (c?.unread)
      setChats((prev) =>
        prev.map((x) => (x.id === c.id ? { ...x, unread: 0 } : x)),
      );
  };

  const leadByPhone = new Map(
    (crm.leads || []).map((l) => [last10(l.phone), l]),
  );
  const findLead = (c) => {
    const p = last10(phoneOf(c?.id));
    return p.length === 10 ? leadByPhone.get(p) : null;
  };

  const saveLead = (c, customName) => {
    const p = last10(phoneOf(c?.id));
    if (p.length !== 10) {
      toast.error("Valid 10-digit phone number not found");
      return null;
    }
    const ex = leadByPhone.get(p);
    if (ex) return { lead: ex, existed: true };
    const owner = crm.me?.name || "",
      nm =
        String(customName || "").trim() ||
        (!isUnnamed(c?.name, c?.id) ? c.name : p);
    if (
      !crm.addLead?.({
        name: nm,
        phone: p,
        owner,
        follow: day(1),
        source: "WhatsApp",
      })
    )
      return null;
    return {
      lead: { id: "l_" + p, name: nm, phone: p, owner },
      existed: false,
    };
  };
  const addToLeads = (c) => {
    const p = last10(phoneOf(c?.id)),
      ex = p.length === 10 ? leadByPhone.get(p) : null;
    if (ex) {
      toast.info(`${ex.name} is already in Leads (${ex.owner})`);
      return;
    }
    if (isUnnamed(c?.name, c?.id)) {
      setNameModal({ chat: c, name: "" });
      return;
    }
    const r = saveLead(c);
    if (r && !r.existed)
      toast.success(`Lead created & assigned to ${crm.me?.name || "you"}`);
  };
  const callChat = async (c) => {
    const r = saveLead(c);
    if (!r) return;
    const l = r.lead,
      p = last10(l.phone);
    crm.startCall?.(l);
    const ap = last10(crm.me?.phone || "");
    if (ap.length === 10) {
      try {
        await crm.api("/exotel/call", {
          method: "POST",
          body: { leadId: l.id, agentPhone: ap },
        });
        toast.success(
          `Calling ${l.name} via Exotel (recording & transcription active)`,
        );
        return;
      } catch {}
    }
    toast.info(
      "In-page Call & Record bar opened — click Record to record & transcribe audio",
    );
  };
  const removeChat = async (c) => {
    if (!c) return;
    setBz(true);
    if (
      await run(() =>
        crm.api(
          `/wa-web/chats?chatId=${encodeURIComponent(c.id)}&name=${encodeURIComponent(c.name || "")}&last=${encodeURIComponent((c.last || "").slice(0, 120))}&at=${c.at || 0}`,
          { method: "DELETE" },
        ),
      )
    ) {
      setChats((prev) => prev.filter((x) => x.id !== c.id));
      if (sel?.id === c.id) setSel(null);
      setChatDel(null);
      toast.success("Chat moved to Trash");
    }
    setBz(false);
  };

  const startHold = (e, fn) => {
    clearTimeout(holdT.current);
    const t = e.touches?.[0];
    if (!t) return;
    const x = t.clientX,
      y = t.clientY;
    holdT.current = setTimeout(() => fn(x, y), 500);
  };
  const endHold = () => clearTimeout(holdT.current);

  const loadFiles = (list) => {
    const arr = [...(list || [])].filter(Boolean);
    if (!arr.length) return;
    for (const f of arr) {
      if (f.size > 8 * 1024 * 1024) {
        setEr(`${f.name} must be under 8 MB`);
        continue;
      }
      const rd = new FileReader();
      rd.onload = () => {
        const res = String(rd.result || ""),
          i = res.indexOf(",");
        setFiles((prev) => {
          const next = [
            ...prev,
            {
              name: f.name || "pasted-file",
              mime: f.type || "application/octet-stream",
              size: f.size || 0,
              data: i >= 0 ? res.slice(i + 1) : res,
              preview: f.type?.startsWith("image/") ? res : "",
              caption: "",
            },
          ];
          setFIdx(next.length - 1);
          return next;
        });
      };
      rd.readAsDataURL(f);
    }
  };
  const pickFile = (e) => {
    loadFiles(e.target.files);
    e.target.value = "";
  };
  const onPaste = (e) => {
    const fl = e.clipboardData?.files;
    if (fl && fl.length) {
      e.preventDefault();
      loadFiles(fl);
    }
  };
  const openProfile = async (c) => {
    const ld = findLead(c);
    setProfModal({
      chat: c,
      loading: true,
      name: dispName(c, ld),
      about: "",
      pic: c.pic || "",
    });
    try {
      const r = await crm.api(
        `/wa-web/chats?type=profile&chatId=${encodeURIComponent(c.id)}`,
      );
      const realName = r.name && !isNumName(r.name) ? r.name : "";
      setProfModal((p) =>
        p
          ? {
              ...p,
              loading: false,
              name: realName || p.name,
              about: r.about || "",
              pic: r.pic || p.pic,
            }
          : null,
      );
      if (realName && isNumName(c.name)) {
        setChats((prev) =>
          prev.map((x) =>
            x.id === c.id ? { ...x, name: realName, pic: r.pic || x.pic } : x,
          ),
        );
        setSel((s) =>
          s?.id === c.id ? { ...s, name: realName, pic: r.pic || s.pic } : s,
        );
      }
    } catch {
      setProfModal((p) => (p ? { ...p, loading: false } : null));
    }
  };
  const send = async () => {
    if (!txt.trim() || !sel) return;
    const msgTxt = txt.trim(),
      curReply = replyTo,
      cid = sel.id,
      tmpId = "tmp_" + Date.now();
    setEr("");
    setTxt("");
    setReplyTo(null);
    if (sel.isBroadcast) {
      const tmpMsg = {
        id: tmpId,
        body: msgTxt,
        out: true,
        ack: 0,
        at: Date.now(),
        media: null,
      };
      setBroadcasts((bs) =>
        bs.map((b) =>
          b.id === cid
            ? {
                ...b,
                messages: [...(b.messages || []), tmpMsg],
                last: msgTxt,
                at: tmpMsg.at,
              }
            : b,
        ),
      );
      try {
        const r = await crm.api("/wa-web/broadcasts", {
          method: "POST",
          body: { action: "send", broadcastId: cid, text: msgTxt },
        });
        if (Array.isArray(r.broadcasts)) setBroadcasts(r.broadcasts);
        toast.success(`Broadcast sent to ${r.sent || 0} contact(s) personally`);
      } catch (e) {
        setEr(e.msg || "Broadcast failed");
      }
      return;
    }
    setMsgs((prev) => [
      ...prev,
      {
        id: tmpId,
        body: msgTxt,
        out: true,
        ack: 0,
        at: Date.now(),
        media: null,
      },
    ]);
    const ok = await run(() =>
      crm.api("/wa-web/messages", {
        method: "POST",
        body: {
          chatId: cid,
          text: msgTxt,
          ...(curReply ? { replyTo: curReply.id } : {}),
        },
      }),
    );
    if (ok) {
      setMsgs((prev) =>
        prev.map((m) => (m.id === tmpId ? { ...m, ack: 1 } : m)),
      );
      loadMsgs();
    } else setMsgs((prev) => prev.filter((m) => m.id !== tmpId));
  };
  const sendFiles = async () => {
    if (!files.length || !sel || bz) return;
    const batch = [...files],
      cid = sel.id;
    setFiles([]);
    setBz(true);
    if (sel.isBroadcast) {
      for (const f of batch) {
        try {
          const r = await crm.api("/wa-web/broadcasts", {
            method: "POST",
            body: {
              action: "send",
              broadcastId: cid,
              text: (f.caption || "").trim(),
              media: { data: f.data, mime: f.mime, name: f.name },
            },
          });
          if (Array.isArray(r.broadcasts)) setBroadcasts(r.broadcasts);
        } catch (e) {
          setEr(e.msg || "Broadcast media failed");
        }
      }
      setBz(false);
      toast.success("Broadcast media sent personally");
      return;
    }
    for (const f of batch) {
      await run(() =>
        crm.api("/wa-web/messages", {
          method: "POST",
          body: {
            chatId: cid,
            text: (f.caption || "").trim(),
            media: { data: f.data, mime: f.mime, name: f.name },
          },
        }),
      );
    }
    setBz(false);
    loadMsgs();
  };
  const reactMsg = async (m, emoji) => {
    await run(() =>
      crm.api("/wa-web/messages", {
        method: "POST",
        body: { action: "react", messageId: m.id, reaction: emoji },
      }),
    );
    toast.success(`Reacted ${emoji}`);
  };
  const doDeleteMsgs = async (ids, everyone) => {
    if (!ids.length || !sel) return;
    setBz(true);
    if (
      await run(() =>
        crm.api(
          `/wa-web/messages?chatId=${encodeURIComponent(sel.id)}&messageIds=${encodeURIComponent(ids.join(","))}&everyone=${everyone ? "true" : "false"}`,
          { method: "DELETE" },
        ),
      )
    ) {
      setMsgs((prev) => prev.filter((x) => !ids.includes(x.id)));
      setSelMode(false);
      setPicked([]);
      setDelModal(null);
      toast.success(everyone ? "Deleted for everyone" : "Deleted for me");
    }
    setBz(false);
  };

  const startRec = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setEr("Microphone not supported in this browser");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      const chunks = [];
      mr.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        clearInterval(recInt.current);
        if (recRef.current?.cancel) {
          setRec(null);
          return;
        }
        const blob = new Blob(chunks, { type: mr.mimeType || "audio/webm" });
        const rd = new FileReader();
        rd.onload = async () => {
          const res = String(rd.result || ""),
            i = res.indexOf(",");
          setRec(null);
          setBz(true);
          await run(() =>
            crm.api("/wa-web/messages", {
              method: "POST",
              body: {
                chatId: sel.id,
                media: {
                  data: i >= 0 ? res.slice(i + 1) : res,
                  mime: blob.type || "audio/webm",
                  name: "voice-note.webm",
                },
              },
            }),
          );
          await loadMsgs();
          setBz(false);
        };
        rd.readAsDataURL(blob);
      };
      recRef.current = { mr, cancel: false };
      mr.start();
      setRec({ sec: 0 });
      recInt.current = setInterval(
        () => setRec((r) => (r ? { sec: r.sec + 1 } : null)),
        1000,
      );
    } catch {
      setEr("Microphone permission denied");
    }
  };
  const stopRec = (cancel) => {
    if (!recRef.current) return;
    recRef.current.cancel = cancel;
    recRef.current.mr.stop();
  };

  const EMOJIS = [
    ["😀", "smile happy"],
    ["😃", "smile"],
    ["😄", "laugh"],
    ["😁", "grin"],
    ["😆", "haha"],
    ["😅", "sweat"],
    ["😂", "lol"],
    ["🤣", "rofl"],
    ["😊", "blush"],
    ["😇", "angel"],
    ["🙂", "slight smile"],
    ["😉", "wink"],
    ["😍", "love heart"],
    ["🥰", "hearts"],
    ["😘", "kiss"],
    ["😋", "yum"],
    ["😎", "cool"],
    ["🤩", "star"],
    ["🥳", "party"],
    ["🤔", "think"],
    ["😮", "wow"],
    ["😢", "sad"],
    ["😭", "cry"],
    ["😡", "angry"],
    ["👍", "thumbs up ok"],
    ["👎", "thumbs down"],
    ["🙏", "namaste please thanks"],
    ["👏", "clap"],
    ["🤝", "handshake deal"],
    ["🔥", "fire hot"],
    ["💯", "100"],
    ["❤️", "heart love"],
    ["✅", "check done"],
    ["🎉", "celebrate"],
    ["📞", "call phone"],
    ["💼", "work business"],
    ["💰", "money price"],
    ["📄", "document quote"],
    ["⏰", "time clock"],
    ["🚀", "rocket launch"],
  ];
  const STICKERS = [
    "Hello Sir! 👋",
    "Thank you 🙏",
    "Price & Details 💰",
    "Demo Scheduled 📅",
    "Call me 📞",
    "Deal Done! 🤝",
    "Sending Quote 📄",
    "Welcome to StarChain Labs 🚀",
  ];

  const scheduleSend = async () => {
    const hasFiles = files.length > 0;
    const bodyTxt = hasFiles
      ? (files[fIdx]?.caption || txt).trim()
      : txt.trim();
    if ((!bodyTxt && !hasFiles) || !schedDate || !schedTime || !sel) return;
    setBz(true);
    const when = `${schedDate}T${schedTime}:00+05:30`;
    try {
      if (sel.isBroadcast) {
        if (hasFiles) {
          for (const f of files) {
            await crm.api("/wa-web/broadcasts", {
              method: "POST",
              body: {
                action: "send",
                broadcastId: sel.id,
                text: (f.caption || txt).trim(),
                media: { data: f.data, mime: f.mime, name: f.name },
                scheduleAt: when,
              },
            });
          }
        } else {
          await crm.api("/wa-web/broadcasts", {
            method: "POST",
            body: {
              action: "send",
              broadcastId: sel.id,
              text: bodyTxt,
              scheduleAt: when,
            },
          });
        }
        toast.success(`Broadcast scheduled for ${schedDate} ${schedTime}`);
      } else {
        if (hasFiles) {
          for (const f of files) {
            await crm.api("/wa-web/messages", {
              method: "POST",
              body: {
                chatId: sel.id,
                text: (f.caption || txt).trim(),
                media: { data: f.data, mime: f.mime, name: f.name },
                scheduleAt: when,
              },
            });
          }
        } else {
          await crm.api("/wa-web/messages", {
            method: "POST",
            body: {
              chatId: sel.id,
              text: bodyTxt,
              replyTo: replyTo?.id || "",
              scheduleAt: when,
            },
          });
        }
        toast.success(`Scheduled for ${schedDate} ${schedTime}`);
      }
      setTxt("");
      setFiles([]);
      setReplyTo(null);
      setSchedOpen(false);
    } catch (e) {
      toast.error(e.msg || "Failed to schedule");
    }
    setBz(false);
  };

  const ql = q.trim().toLowerCase();
  const unreadChats = chats.filter((c) => c.unread > 0).length;
  const hotChats = chats.filter((c) => isHotMsg(c.last)).length;
  const inLeadsChats = chats.filter((c) => !!findLead(c)).length;
  const newMsgChats = chats.filter(
    (c) => c.at && Date.now() - c.at < 864e5,
  ).length;
  const nonLeadChats = chats.filter((c) => !findLead(c)).length;
  const inGroup = (g, c) => {
    if (!g || !c) return false;
    const p = last10(phoneOf(c.id));
    return (
      (Array.isArray(g.chatIds) && g.chatIds.includes(c.id)) ||
      (p.length === 10 && Array.isArray(g.members) && g.members.includes(p))
    );
  };
  const activeGrp = chatGroups.find((g) => g.id === tab);
  const allContacts = (() => {
    const byP = new Map();
    for (const c of contacts) {
      const p = last10(phoneOf(c.id));
      if (p.length === 10) byP.set(p, c);
    }
    for (const l of crm.leads || []) {
      const p = last10(l.phone);
      if (p.length === 10) {
        const ex = byP.get(p);
        if (!ex)
          byP.set(p, {
            id: `91${p}@c.us`,
            name: l.name || p,
            pic: "",
            tag: "Lead",
          });
        else if (isNumName(ex.name) && l.name)
          byP.set(p, { ...ex, name: l.name, tag: "Lead" });
      }
    }
    return [...byP.values()].sort((a, b) =>
      (a.name || "").localeCompare(b.name || ""),
    );
  })();
  const chatPhones = new Set(
    chats.map((c) => last10(phoneOf(c.id))).filter((p) => p.length === 10),
  );
  const extraContacts = ql
    ? allContacts.filter((c) => {
        const p = last10(phoneOf(c.id));
        return p.length === 10 && !chatPhones.has(p);
      })
    : [];
  const base = activeGrp
    ? chats.filter((c) => inGroup(activeGrp, c))
    : tab === "contacts"
      ? [...broadcasts, ...allContacts]
      : tab === "unread"
        ? chats.filter((c) => c.unread > 0)
        : tab === "hot"
          ? chats.filter((c) => isHotMsg(c.last))
          : tab === "leads"
            ? ql
              ? [
                  ...chats.filter((c) => !!findLead(c)),
                  ...extraContacts.filter((c) => !!findLead(c)),
                ]
              : chats.filter((c) => !!findLead(c))
            : tab === "new"
              ? chats.filter((c) => c.at && Date.now() - c.at < 864e5)
              : tab === "other"
                ? chats.filter((c) => !findLead(c))
                : ql
                  ? [...broadcasts, ...chats, ...extraContacts]
                  : [...broadcasts, ...chats];
  const list = base
    .filter((c) => {
      if (!ql) return true;
      const ld = findLead(c);
      return [
        c.name,
        dispName(c, ld),
        ld?.name,
        c.id,
        phoneOf(c.id),
        fmtPhone(phoneOf(c.id)),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(ql);
    })
    .sort(
      (a, b) => (pins.includes(b.id) ? 1 : 0) - (pins.includes(a.id) ? 1 : 0),
    );
  const selLead = sel && !sel.isBroadcast ? findLead(sel) : null;
  const mobMenuBtn = openNav ? (
    <button
      type="button"
      className="btn btn-sm btn-outline-light shadow d-lg-none position-fixed"
      style={{ top: 12, left: 12, zIndex: 1050 }}
      onClick={openNav}
      aria-label="Open menu"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      >
        <line x1="3" y1="6" x2="21" y2="6" />
        <line x1="3" y1="12" x2="21" y2="12" />
        <line x1="3" y1="18" x2="21" y2="18" />
      </svg>
    </button>
  ) : null;

  return (
    <>
      {er && (
        <div
          className="alert alert-warning m-2"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <span>{er}</span>
          <button
            className="btn btn-sm border-0 p-1"
            onClick={() => setEr("")}
            aria-label="Close"
          >
            <i className="ti ti-x" />
          </button>
        </div>
      )}
      {!ses ? (
        <>
          {mobMenuBtn}
          <div
            style={{
              display: "grid",
              placeItems: "center",
              minHeight: "calc(100dvh - 70px)",
              width: "100%",
              background: "#fff",
              padding: 24,
              textAlign: "center",
            }}
          >
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 10,
              }}
            >
              <div className="spin" />
              <span className="text-muted">Checking connection…</span>
            </div>
          </div>
        </>
      ) : ses.offline ? (
        <>
          {mobMenuBtn}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              alignItems: "center",
              textAlign: "center",
              gap: 12,
              minHeight: "calc(100dvh - 70px)",
              width: "100%",
              padding: 24,
              background: "#fff",
            }}
          >
            <WhatsAppIcon style={{ width: 56, height: 56 }} />
            <h5 className="mb-0">WhatsApp Web (WAHA) server unreachable</h5>
            <p className="text-muted mb-1" style={{ maxWidth: 400 }}>
              {ses.error || "Unable to reach WAHA server right now."}
            </p>
            <button type="button" className="btn btn-primary" onClick={loadSes}>
              Retry
            </button>
          </div>
        </>
      ) : !ses.configured ? (
        <>
          {mobMenuBtn}
          <div
            style={{
              display: "grid",
              placeItems: "center",
              minHeight: "calc(100dvh - 70px)",
              width: "100%",
              background: "#fff",
              padding: 24,
              textAlign: "center",
            }}
          >
            WhatsApp Web is not set up yet. Deploy the WAHA server on Render
            (see render.yaml), then add WAHA_URL and WAHA_API_KEY to your
            environment variables and redeploy.
          </div>
        </>
      ) : !on ? (
        <>
          {mobMenuBtn}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              alignItems: "center",
              textAlign: "center",
              gap: 12,
              minHeight: "calc(100dvh - 70px)",
              width: "100%",
              padding: 24,
              background: "#fff",
            }}
          >
            <WhatsAppIcon style={{ width: 56, height: 56 }} />
            <h5 className="mb-0">Link your WhatsApp</h5>
            <p className="text-muted mb-1" style={{ maxWidth: 380 }}>
              On your phone, open WhatsApp → Linked devices → Link a device,
              then scan the QR code.
            </p>
            {ses.status === "SCAN_QR_CODE" && ses.qr ? (
              <img
                src={ses.qr}
                alt="WhatsApp login QR code"
                width={264}
                height={264}
                style={{
                  background: "#fff",
                  padding: 8,
                  borderRadius: 10,
                  border: "1px solid #e9edef",
                  maxWidth: "80vw",
                  height: "auto",
                }}
              />
            ) : ses.status === "STARTING" || ses.status === "SCAN_QR_CODE" ? (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <div className="spin" />
                <p className="text-muted mb-0">Preparing QR code…</p>
              </div>
            ) : (
              <button
                className="btn btn-primary"
                disabled={bz}
                onClick={() => act("start")}
              >
                Show QR code
              </button>
            )}
          </div>
        </>
      ) : (
        <div
          className={"wa-wrap wa-web-full mb-0" + (sel ? " has-sel" : "")}
          style={{ "--wa-list-w": `${listW}px` }}
        >
          <div className="wa-list">
            <div className="wa-side-top">
              <div className="wa-web-brand">
                <div className="d-flex align-items-center gap-2 min-width-0">
                  {openNav && (
                    <button
                      type="button"
                      className="btn btn-sm border-0 p-1 d-lg-none wa-web-iconbtn"
                      onClick={openNav}
                      aria-label="Menu"
                    >
                      <svg
                        width="20"
                        height="20"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                      >
                        <line x1="3" y1="6" x2="21" y2="6" />
                        <line x1="3" y1="12" x2="21" y2="12" />
                        <line x1="3" y1="18" x2="21" y2="18" />
                      </svg>
                    </button>
                  )}
                  <div
                    className="d-flex align-items-center gap-2 min-width-0"
                    style={{ cursor: "pointer" }}
                    onClick={openSettings}
                    title="My WhatsApp Profile & Settings"
                  >
                    <WaAvatar
                      name={ses.me?.name || ses.me?.phone || "WhatsApp"}
                      pic={ses.me?.pic}
                    />
                    <div className="min-width-0">
                      <div
                        className="wa-web-title text-truncate"
                        style={{ fontSize: 14, lineHeight: 1.2 }}
                      >
                        {ses.me?.name || "WhatsApp"}
                      </div>
                      <small className="wa-web-sub d-block text-truncate">
                        {ses.me?.phone ? fmtPhone(ses.me.phone) : "Connected"}
                      </small>
                    </div>
                  </div>
                </div>
                <div className="d-flex align-items-center gap-1 flex-shrink-0">
                  <button
                    type="button"
                    className="btn btn-sm border-0 p-1 wa-web-iconbtn"
                    onClick={() => setBcModal({ name: "", members: [], q: "" })}
                    title="New Broadcast"
                    aria-label="New Broadcast"
                  >
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="m3 11 18-5v12L3 14v-3z" />
                      <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm border-0 p-1 wa-web-iconbtn"
                    onClick={() =>
                      setGrpModal({
                        step: 1,
                        name: "",
                        members: [],
                        q: "",
                        color: "#2563eb",
                      })
                    }
                    title="New list"
                    aria-label="New list"
                  >
                    <i className="ti ti-tag fs-18" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm border-0 p-1 wa-web-iconbtn"
                    onClick={() => setNewChat({ phone: "", name: "" })}
                    title="New contact / chat"
                    aria-label="New chat"
                  >
                    <i className="ti ti-message-plus fs-18" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm border-0 p-1 wa-web-iconbtn"
                    onClick={openSettings}
                    title="WhatsApp Profile & Settings"
                    aria-label="Settings"
                  >
                    <i className="ti ti-settings fs-18" />
                  </button>
                </div>
              </div>
              <div className="wa-search-box mb-2">
                <i className="ti ti-search" />
                <input
                  placeholder="Search or start a new chat"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>
              <div className="wa-pills">
                {[
                  ["chats", "All"],
                  [
                    "unread",
                    unreadChats ? `Unread (${unreadChats})` : "Unread",
                  ],
                  ["hot", hotChats ? `Hot (${hotChats})` : "Hot"],
                  ["leads", `Leads (${inLeadsChats})`],
                  ...chatGroups.map((g) => {
                    const n = chats.filter((c) => inGroup(g, c)).length;
                    return [
                      g.id,
                      <>
                        <span
                          className="wa-pill-dot"
                          style={{ background: g.color || "#64748b" }}
                        />
                        {g.name}
                        {n ? ` (${n})` : ""}
                      </>,
                      g,
                    ];
                  }),
                  ["new", newMsgChats ? `Today (${newMsgChats})` : "Today"],
                  ["other", `Not in Leads (${nonLeadChats})`],
                  ["contacts", "Contacts"],
                ].map(([k, l, grp]) => (
                  <button
                    key={k}
                    type="button"
                    className={"wa-pill" + (tab === k ? " active" : "")}
                    draggable={!!grp}
                    onDragStart={(e) => {
                      if (!grp) return;
                      const gItems = chats
                        .filter((c) => inGroup(grp, c))
                        .map((c) => {
                          const ld = findLead(c),
                            p = last10(phoneOf(c.id));
                          return {
                            leadId: ld?.id || "",
                            name: dispName(c, ld),
                            phone: p,
                            email: ld?.email || "",
                            stage: ld?.stage || "",
                            source: "WhatsApp",
                          };
                        })
                        .filter((x) => x.phone.length === 10);
                      if (!gItems.length) return;
                      startCrmDrag(e, {
                        type: "lead",
                        leadId: gItems[0].leadId,
                        name: `${grp.name} (${gItems.length})`,
                        phone: gItems[0].phone,
                        email: gItems[0].email,
                        items: gItems,
                      });
                    }}
                    onDragEnd={clearCrmDrag}
                    onClick={() => setTab(k)}
                  >
                    {l}
                  </button>
                ))}
                <button
                  type="button"
                  className="wa-pill"
                  title="New list"
                  aria-label="New list"
                  onClick={() =>
                    setGrpModal({
                      step: 1,
                      name: "",
                      members: [],
                      q: "",
                      color: "#2563eb",
                    })
                  }
                >
                  +
                </button>
              </div>
            </div>
            <div className="wa-scroll">
              {list.map((c) => {
                const ld = c.isBroadcast ? null : findLead(c);
                const bcItems = c.isBroadcast
                  ? (c.members || [])
                      .map((m) => {
                        const p = last10(m.phone),
                          mLd = (crm.leads || []).find(
                            (x) => last10(x.phone) === p,
                          );
                        return {
                          leadId: mLd?.id || "",
                          name: m.name || mLd?.name || p,
                          phone: p,
                          email: mLd?.email || "",
                          stage: mLd?.stage || "",
                          source: "WhatsApp",
                        };
                      })
                      .filter((x) => x.phone.length === 10)
                  : null;
                return (
                  <div
                    key={c.id}
                    className={"wa-item" + (sel?.id === c.id ? " active" : "")}
                    draggable={!c.isBroadcast || bcItems.length > 0}
                    onDragStart={(e) => {
                      if (c.isBroadcast) {
                        if (!bcItems.length) return;
                        startCrmDrag(e, {
                          type: "lead",
                          leadId: bcItems[0].leadId,
                          name: `${c.name} (${bcItems.length})`,
                          phone: bcItems[0].phone,
                          email: bcItems[0].email,
                          items: bcItems,
                        });
                        return;
                      }
                      startCrmDrag(e, {
                        leadId: ld?.id || "",
                        name: dispName(c, ld),
                        phone: last10(phoneOf(c.id)),
                        email: ld?.email || "",
                        stage: ld?.stage || "",
                        source: "WhatsApp",
                      });
                    }}
                    onDragEnd={clearCrmDrag}
                    role="button"
                    tabIndex={0}
                    onMouseEnter={() => !c.isBroadcast && prefetchMsgs(c.id)}
                    onClick={() => (c.isBroadcast ? setSel(c) : openChat(c))}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      const w = 210,
                        h = 230;
                      setCtx({
                        x:
                          e.clientX + w > window.innerWidth - 8
                            ? Math.max(8, e.clientX - w)
                            : Math.max(8, e.clientX),
                        y:
                          e.clientY + h > window.innerHeight - 8
                            ? Math.max(8, e.clientY - h)
                            : Math.max(8, e.clientY),
                        chat: c,
                      });
                    }}
                    onTouchStart={(e) => {
                      if (!c.isBroadcast) prefetchMsgs(c.id);
                      startHold(e, (x, y) => {
                        const w = 210,
                          h = 230;
                        setCtx({
                          x:
                            x + w > window.innerWidth - 8
                              ? Math.max(8, x - w)
                              : Math.max(8, x),
                          y:
                            y + h > window.innerHeight - 8
                              ? Math.max(8, y - h)
                              : Math.max(8, y),
                          chat: c,
                        });
                      });
                    }}
                    onTouchEnd={endHold}
                    onTouchMove={endHold}
                    onKeyDown={(e) =>
                      e.key === "Enter" &&
                      (c.isBroadcast ? setSel(c) : openChat(c))
                    }
                  >
                    <span
                      onClick={(e) => {
                        if (c.isBroadcast) return;
                        e.stopPropagation();
                        openProfile(c);
                      }}
                      style={{ cursor: "pointer" }}
                    >
                      {c.isBroadcast ? (
                        <span className="avatar rounded-circle bg-soft-success flex-shrink-0 me-2">
                          <span className="avatar-title text-success">
                            <svg
                              width="18"
                              height="18"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="m3 11 18-5v12L3 14v-3z" />
                              <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
                            </svg>
                          </span>
                        </span>
                      ) : (
                        <WaAvatar
                          name={dispName(c, ld)}
                          pic={c.pic}
                          ring={ringOf(c)}
                        />
                      )}
                    </span>
                    <div className="wa-t">
                      <div className="wa-item-top">
                        <span className="wa-item-name text-truncate">
                          {c.isBroadcast ? c.name : dispName(c, ld)}
                          {c.isBroadcast && (
                            <span
                              className="badge badge-soft-info ms-1"
                              style={{ fontSize: 9.5 }}
                            >
                              Broadcast · {c.members?.length || 0}
                            </span>
                          )}
                          {ld && (
                            <span
                              className="badge badge-soft-success ms-1"
                              style={{ fontSize: 9.5 }}
                            >
                              Lead
                            </span>
                          )}
                          {c.tag === "Team" && (
                            <span
                              className="badge badge-soft-info ms-1"
                              style={{ fontSize: 9.5 }}
                            >
                              Team
                            </span>
                          )}
                        </span>
                        <span className="d-inline-flex align-items-center gap-1 flex-shrink-0">
                          {c.at ? (
                            <span
                              className={
                                "wa-time" + (c.unread > 0 ? " unread" : "")
                              }
                            >
                              {chatWhen(c.at)}
                            </span>
                          ) : null}
                        </span>
                      </div>
                      <div className="wa-item-bottom">
                        <span
                          className={
                            "wa-item-sub text-truncate" +
                            (c.unread > 0 ? " unread" : "")
                          }
                        >
                          {c.isBroadcast
                            ? c.last || `${c.members?.length || 0} recipients`
                            : tab === "contacts"
                              ? fmtPhone(phoneOf(c.id))
                              : c.last}
                        </span>
                        <span className="d-inline-flex align-items-center gap-1 flex-shrink-0">
                          {pins.includes(c.id) && (
                            <PinIcon
                              size={13}
                              className="text-muted"
                              title="Pinned"
                            />
                          )}
                          {c.unread > 0 && (
                            <span className="wa-unread-badge">{c.unread}</span>
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
              {!list.length &&
                (tab === "contacts" && contactsLoading ? (
                  <div className="p-4 text-center">
                    <div className="spin mx-auto mb-2" />
                    <div className="wa-web-sub">Loading contacts…</div>
                  </div>
                ) : chatsSyncing && !chats.length ? (
                  <div className="p-4 text-center">
                    <div className="spin mx-auto mb-2" />
                    <div className="wa-web-sub">
                      Syncing chats from your phone…
                    </div>
                  </div>
                ) : activeGrp ? (
                  <div className="p-4 text-center">
                    <div className="fs-15 fw-medium mb-2">
                      &ldquo;{activeGrp.name}&rdquo; chats
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-link text-success fw-semibold p-0"
                      onClick={() =>
                        setGrpModal({
                          step: 2,
                          name: activeGrp.name,
                          members: activeGrp.members || [],
                          q: "",
                          color: activeGrp.color || "",
                        })
                      }
                    >
                      Add to list
                    </button>
                  </div>
                ) : (
                  <div className="p-4 wa-web-sub text-center">
                    <div>No chats yet.</div>
                    {last10(ql).length === 10 && (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-success mt-2"
                        onClick={() => {
                          const p = last10(ql);
                          openChat({
                            id: `91${p}@c.us`,
                            name: p,
                            last: "",
                            at: Date.now(),
                            unread: 0,
                          });
                        }}
                      >
                        + Start chat with {last10(ql)}
                      </button>
                    )}
                  </div>
                ))}
            </div>
          </div>
          <div
            className="wa-resizer d-none d-lg-flex"
            role="separator"
            aria-orientation="vertical"
            title="Drag to resize • Double-click to reset"
            onPointerDown={startResize}
            onDoubleClick={() => {
              setListW(340);
              try {
                localStorage.setItem("waweb_list_w", "340");
              } catch {}
            }}
          >
            <span className="wa-resizer-grip" />
          </div>
          <div className="wa-chat">
            {!sel ? (
              <div className="wa-empty">
                <WhatsAppIcon
                  style={{
                    width: 56,
                    height: 56,
                    marginBottom: 14,
                    opacity: 0.85,
                  }}
                />
                <h5 className="wa-web-title mb-1">WhatsApp Web</h5>
                <p className="wa-web-sub mb-0">
                  Select a chat, or right-click / long-press any number to Add
                  to Leads or Call.
                </p>
              </div>
            ) : (
              <>
                <div className="wa-head d-flex align-items-center justify-content-between gap-2">
                  <div className="d-flex align-items-center gap-2 min-width-0">
                    <button
                      type="button"
                      className="btn btn-sm border-0 p-1 d-lg-none wa-web-iconbtn"
                      onClick={() => setSel(null)}
                      aria-label="Back to chats"
                    >
                      <svg
                        width="20"
                        height="20"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <polyline points="15 18 9 12 15 6" />
                      </svg>
                    </button>
                    <div
                      className="d-flex align-items-center gap-2 min-width-0"
                      style={{
                        cursor: sel.isBroadcast ? "default" : "pointer",
                      }}
                      onClick={() => !sel.isBroadcast && openProfile(sel)}
                    >
                      {sel.isBroadcast ? (
                        <span className="avatar rounded-circle bg-soft-success flex-shrink-0">
                          <span className="avatar-title text-success">
                            <svg
                              width="18"
                              height="18"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="m3 11 18-5v12L3 14v-3z" />
                              <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
                            </svg>
                          </span>
                        </span>
                      ) : (
                        <WaAvatar
                          name={dispName(sel, selLead)}
                          pic={sel.pic}
                          ring={ringOf(sel)}
                        />
                      )}
                      <div className="min-width-0">
                        <div className="wa-head-name text-truncate">
                          {sel.isBroadcast ? sel.name : dispName(sel, selLead)}
                        </div>
                        <small className="wa-web-sub d-block text-truncate">
                          {sel.isBroadcast
                            ? `Broadcast · ${(
                                curBc?.members ||
                                sel.members ||
                                []
                              )
                                .map((m) => m.name)
                                .slice(0, 4)
                                .join(
                                  ", ",
                                )}${(curBc?.members || sel.members || []).length > 4 ? "…" : ""} (1-to-1 personal)`
                            : fmtPhone(phoneOf(sel.id))}
                        </small>
                      </div>
                    </div>
                  </div>
                  <div className="d-flex align-items-center gap-1 flex-shrink-0">
                    {sel.isBroadcast ? (
                      <div className="d-flex align-items-center gap-1 flex-wrap">
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-success py-1 px-2"
                          onClick={() =>
                            setBcModal({
                              id: sel.id,
                              name: sel.name || "",
                              q: "",
                              members: curBc?.members || sel.members || [],
                            })
                          }
                          title="Add or remove contacts"
                        >
                          <i className="ti ti-user-plus me-1" />
                          Add People
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-primary py-1 px-2"
                          onClick={() => {
                            setSchedOpen((o) => !o);
                            setEmojiOpen(false);
                          }}
                          title="Schedule broadcast message"
                        >
                          <i className="ti ti-clock me-1" />
                          Schedule
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger py-1 px-2"
                          onClick={() => setBcDel(sel)}
                        >
                          Delete
                        </button>
                      </div>
                    ) : (
                      <>
                        {selLead ? (
                          <button
                            type="button"
                            className="btn btn-sm border-0 badge badge-soft-success px-2 py-1"
                            style={{
                              cursor: "pointer",
                              fontSize: 12,
                              padding: "4px 9px",
                              lineHeight: 1.2,
                              minHeight: 0,
                              height: "auto",
                            }}
                            onMouseEnter={preloadLeadDetail}
                            onTouchStart={preloadLeadDetail}
                            onClick={() => openLead?.(selLead.id)}
                            title="Open Lead Detail"
                          >
                            In Leads <i className="ti ti-external-link ms-1" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-success"
                            style={{
                              fontSize: 12,
                              padding: "4px 9px",
                              lineHeight: 1.2,
                              minHeight: 0,
                              height: "auto",
                            }}
                            onClick={() => addToLeads(sel)}
                          >
                            <i className="ti ti-user-plus me-1" />
                            Add to Leads
                          </button>
                        )}
                        {selLead && selLead.stage !== "Lost" && (
                          <button
                            type="button"
                            className="btn btn-sm border-0 badge badge-soft-danger"
                            style={{
                              cursor: "pointer",
                              fontSize: 12,
                              padding: "4px 9px",
                              lineHeight: 1.2,
                              minHeight: 0,
                              height: "auto",
                              background: "#fef2f2",
                              color: "#dc2626",
                            }}
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Mark "${dispName(sel, selLead)}" as Not Interested (Lost)?`,
                                )
                              ) {
                                crm.moveStage(
                                  selLead.id,
                                  "Lost",
                                  "Marked Not Interested from WhatsApp",
                                  "",
                                );
                                crm.updateLead(selLead.id, { optedOut: true });
                                toast.success("Lead marked Not Interested");
                              }
                            }}
                            title="Mark Not Interested (Lost)"
                          >
                            Not Interested
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-sm border-0 badge badge-soft-primary"
                          style={{
                            cursor: "pointer",
                            fontSize: 12,
                            padding: "4px 9px",
                            lineHeight: 1.2,
                            minHeight: 0,
                            height: "auto",
                            background: "#eff6ff",
                            color: "#1d4ed8",
                          }}
                          onClick={() =>
                            setMeetCtx({
                              lead: selLead || null,
                              phone: last10(phoneOf(sel.id)),
                              name: dispName(sel, selLead),
                              email: selLead?.email || "",
                            })
                          }
                          title="Schedule Google Meet"
                        >
                          <i className="ti ti-video me-1" />
                          Meet
                        </button>
                        {callingSt.state === "connected" && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-success py-1 px-2"
                            onClick={() =>
                              setWaCall({
                                lead: {
                                  ...(selLead || {}),
                                  name: dispName(sel, selLead),
                                  pic: sel.pic || "",
                                },
                                phone: last10(phoneOf(sel.id)),
                              })
                            }
                            title="WhatsApp Voice Call (Recorded)"
                            aria-label="WhatsApp Voice Call"
                          >
                            <i className="ti ti-phone-calling me-1" />
                            WA Call
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-sm border-0 wa-web-iconbtn"
                          onClick={() => callChat(sel)}
                          title="Call & record"
                          aria-label="Call"
                        >
                          <i className="ti ti-phone fs-18" />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm border-0 wa-web-iconbtn"
                          onClick={loadMsgs}
                          title="Refresh chat"
                          aria-label="Refresh chat"
                        >
                          <i className="ti ti-refresh fs-18" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <div className="wa-msgs">
                  {msgsLoading && !msgs.length && (
                    <div className="p-4 text-center">
                      <div className="spin mx-auto mb-2" />
                      <small className="text-muted">Loading messages…</small>
                    </div>
                  )}
                  {msgs.map((m, idx) => {
                    const dk = m.at ? dayKey(m.at) : "",
                      prev =
                        idx > 0 && msgs[idx - 1].at
                          ? dayKey(msgs[idx - 1].at)
                          : "";
                    const src = mediaUrl(m.media?.path),
                      mime = m.media?.mime || "";
                    const isChk = picked.includes(m.id);
                    return [
                      dk && dk !== prev && (
                        <div key={"d_" + m.id} className="wa-day-pill">
                          {dayLabel(m.at)}
                        </div>
                      ),
                      m.type === "wa_call_log" ? (
                        <div
                          key={m.id}
                          className="d-flex justify-content-center my-2"
                        >
                          <div
                            className="px-3 py-1 rounded-3 border bg-white shadow-sm small text-center"
                            style={{ maxWidth: 360 }}
                          >
                            <div
                              className={
                                "fw-semibold " +
                                (m.answered ? "text-success" : "text-danger")
                              }
                            >
                              <i
                                className={
                                  "ti " +
                                  (m.answered
                                    ? "ti-phone-calling"
                                    : "ti-phone-x") +
                                  " me-1"
                                }
                              />
                              {m.out
                                ? "Outgoing WhatsApp Call"
                                : "Incoming WhatsApp Call"}{" "}
                              ·{" "}
                              {m.answered
                                ? `Connected (${Math.floor((m.duration || 0) / 60)}m ${(m.duration || 0) % 60}s)`
                                : m.status && m.status !== "ended"
                                  ? m.status
                                  : "Not Answered"}
                            </div>
                            <div className="text-muted">
                              {timeStr(m.at)}
                              {m.rec && (
                                <>
                                  {" "}
                                  ·{" "}
                                  <a
                                    href={m.rec}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    Recording
                                  </a>
                                </>
                              )}
                            </div>
                            {m.note && (
                              <div
                                className="text-dark mt-1"
                                style={{ whiteSpace: "pre-wrap" }}
                              >
                                {m.note}
                              </div>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div
                          key={m.id}
                          className={
                            "wa-msg-row d-flex align-items-center gap-2 " +
                            (m.out
                              ? "justify-content-end"
                              : "justify-content-start") +
                            (selMode ? " selectable" : "") +
                            (isChk ? " picked" : "")
                          }
                          onClick={() => {
                            if (selMode)
                              setPicked((p) =>
                                isChk
                                  ? p.filter((x) => x !== m.id)
                                  : [...p, m.id],
                              );
                          }}
                        >
                          {selMode && (
                            <input
                              type="checkbox"
                              className="form-check-input d-none d-lg-inline-flex flex-shrink-0 me-auto"
                              checked={isChk}
                              onChange={() => {}}
                              aria-label="Select message"
                            />
                          )}
                          <div
                            className={"wa-msg" + (m.out ? " out" : "")}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              if (selMode) return;
                              const w = 220,
                                h = 155;
                              setMsgCtx({
                                x:
                                  e.clientX + w > window.innerWidth - 8
                                    ? Math.max(8, e.clientX - w)
                                    : Math.max(8, e.clientX),
                                y:
                                  e.clientY + h > window.innerHeight - 8
                                    ? Math.max(8, e.clientY - h)
                                    : Math.max(8, e.clientY),
                                msg: m,
                              });
                            }}
                            onTouchStart={(e) => {
                              if (selMode) return;
                              startHold(e, (x, y) => {
                                const w = 220,
                                  h = 155;
                                setMsgCtx({
                                  x:
                                    x + w > window.innerWidth - 8
                                      ? Math.max(8, x - w)
                                      : Math.max(8, x),
                                  y:
                                    y + h > window.innerHeight - 8
                                      ? Math.max(8, y - h)
                                      : Math.max(8, y),
                                  msg: m,
                                });
                              });
                            }}
                            onTouchEnd={endHold}
                            onTouchMove={endHold}
                          >
                            {src &&
                              (mime.startsWith("image/") ? (
                                <img
                                  src={src}
                                  alt={m.media?.name || "Image"}
                                  className="wa-media-img"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setZoomImg({
                                      src,
                                      name: m.media?.name || "Image",
                                      at: m.at,
                                      out: m.out,
                                    });
                                  }}
                                />
                              ) : mime.startsWith("video/") ? (
                                <video
                                  src={src}
                                  controls
                                  className="wa-media-video"
                                />
                              ) : mime.startsWith("audio/") ? (
                                <WaAudioBubble src={src} />
                              ) : (
                                <div
                                  className="wa-doc-card"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="wa-doc-top">
                                    <div className="wa-doc-badge">
                                      {fileExt(m.media?.name)}
                                    </div>
                                    <div className="min-width-0 flex-1">
                                      <div className="wa-doc-name">
                                        {m.media?.name || "Document"}
                                      </div>
                                      <small className="wa-web-sub">
                                        {fileExt(m.media?.name)}
                                        {m.media?.size
                                          ? ` · ${fmtBytes(m.media.size)}`
                                          : ""}
                                      </small>
                                    </div>
                                  </div>
                                  <div className="wa-doc-actions">
                                    <a
                                      href={src}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                    >
                                      Open
                                    </a>
                                    <a
                                      href={src}
                                      download={m.media?.name || "file"}
                                    >
                                      Save as...
                                    </a>
                                  </div>
                                </div>
                              ))}
                            {!src && m.media && !m.body && (
                              <span className="wa-web-sub">📎 Media</span>
                            )}
                            {(() => {
                              const u = m.body?.match(/https?:\/\/[^\s]+/)?.[0];
                              return u ? (
                                <WaLinkPreview url={u} crm={crm} />
                              ) : null;
                            })()}
                            {m.body && <span>{renderBody(m.body)}</span>}
                            <div className="wa-msg-meta">
                              <span>{timeStr(m.at)}</span>
                              {m.out && <Tick ack={m.ack} />}
                            </div>
                          </div>
                        </div>
                      ),
                    ];
                  })}
                  <div ref={end} />
                </div>
                {replyTo && (
                  <div className="wa-attach-bar justify-content-between">
                    <div className="min-width-0">
                      <small className="text-success fw-semibold d-block">
                        Replying to
                      </small>
                      <small className="text-muted text-truncate d-block">
                        {replyTo.body || "Media"}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm border-0 p-1"
                      onClick={() => setReplyTo(null)}
                      aria-label="Cancel reply"
                    >
                      <i className="ti ti-x" />
                    </button>
                  </div>
                )}
                {files.length > 0 &&
                  (() => {
                    const curF = files[fIdx] || files[0];
                    return (
                      <div className="wa-file-overlay">
                        <div className="wa-file-top">
                          <button
                            type="button"
                            className="wa-pill-icon"
                            onClick={() => setFiles([])}
                            aria-label="Close preview"
                          >
                            <svg
                              width="20"
                              height="20"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                            >
                              <line x1="18" y1="6" x2="6" y2="18" />
                              <line x1="6" y1="6" x2="18" y2="18" />
                            </svg>
                          </button>
                          <span className="fw-semibold text-truncate">
                            {curF.name}
                          </span>
                          <span style={{ width: 34 }} />
                        </div>
                        <div className="wa-file-stage">
                          {curF.preview ? (
                            <img
                              src={curF.preview}
                              alt={curF.name}
                              className="wa-file-img"
                            />
                          ) : (
                            <div className="wa-file-noprev">
                              <div
                                className="wa-doc-badge mb-2"
                                style={{ width: 56, height: 66, fontSize: 14 }}
                              >
                                {fileExt(curF.name)}
                              </div>
                              <div className="fw-semibold fs-16">
                                No preview available
                              </div>
                              <small className="text-muted">
                                {fmtBytes(curF.size)} · {fileExt(curF.name)}
                              </small>
                            </div>
                          )}
                        </div>
                        <div className="wa-file-foot">
                          <input
                            className="form-control mb-2"
                            placeholder="Add a caption"
                            value={curF.caption || ""}
                            onChange={(e) =>
                              setFiles((prev) =>
                                prev.map((x, i) =>
                                  i === fIdx
                                    ? { ...x, caption: e.target.value }
                                    : x,
                                ),
                              )
                            }
                            onKeyDown={(e) => e.key === "Enter" && sendFiles()}
                          />
                          <div className="d-flex align-items-center justify-content-between gap-2">
                            <div className="d-flex align-items-center gap-2 overflow-x-auto">
                              {files.map((f, i) => (
                                <button
                                  key={i}
                                  type="button"
                                  className={
                                    "wa-file-thumb" +
                                    (i === fIdx ? " active" : "")
                                  }
                                  onClick={() => setFIdx(i)}
                                >
                                  {f.preview ? (
                                    <img src={f.preview} alt="" />
                                  ) : (
                                    <span>{fileExt(f.name)}</span>
                                  )}
                                </button>
                              ))}
                              <button
                                type="button"
                                className="wa-file-thumb"
                                onClick={() => fileRef.current?.click()}
                                title="Add more files"
                              >
                                +
                              </button>
                            </div>
                            <div className="d-flex align-items-center gap-2">
                              <button
                                type="button"
                                className="wa-pill-icon"
                                disabled={bz}
                                onClick={() => {
                                  setSchedOpen((o) => !o);
                                  setEmojiOpen(false);
                                }}
                                title="Schedule file/message"
                                aria-label="Schedule"
                              >
                                <svg
                                  width="19"
                                  height="19"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                >
                                  <circle cx="12" cy="12" r="10" />
                                  <polyline points="12 6 12 12 16 14" />
                                </svg>
                              </button>
                              <button
                                type="button"
                                className="wa-send-btn position-relative"
                                disabled={bz}
                                onClick={sendFiles}
                                aria-label="Send files"
                              >
                                <svg
                                  width="18"
                                  height="18"
                                  viewBox="0 0 24 24"
                                  fill="currentColor"
                                >
                                  <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
                                </svg>
                                {files.length > 1 && (
                                  <span className="wa-file-cnt">
                                    {files.length}
                                  </span>
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                {selMode ? (
                  <div
                    className="wa-send"
                    style={{
                      background: "#f0f2f5",
                      borderTop: "1px solid #d1d7db",
                      padding:
                        "10px 18px calc(10px + env(safe-area-inset-bottom,0px))",
                    }}
                  >
                    <div className="d-flex align-items-center justify-content-between">
                      <div className="d-flex align-items-center gap-3">
                        <button
                          type="button"
                          className="wa-pill-icon"
                          onClick={() => {
                            setSelMode(false);
                            setPicked([]);
                          }}
                          aria-label="Cancel selection"
                        >
                          <svg
                            width="20"
                            height="20"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <line x1="18" y1="6" x2="6" y2="18" />
                            <line x1="6" y1="6" x2="18" y2="18" />
                          </svg>
                        </button>
                        <span
                          className="fw-medium"
                          style={{ color: "#111b21", fontSize: 15 }}
                        >
                          {picked.length} selected
                        </span>
                      </div>
                      <button
                        type="button"
                        className="wa-pill-icon text-danger"
                        disabled={!picked.length}
                        onClick={() =>
                          setDelModal({
                            ids: picked,
                            canEveryone: picked.every(
                              (id) => msgs.find((m) => m.id === id)?.out,
                            ),
                          })
                        }
                        title="Delete selected"
                        aria-label="Delete selected"
                      >
                        <svg
                          width="20"
                          height="20"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <polyline points="3 6 5 6 21 6" />
                          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                          <path d="M10 11v6" />
                          <path d="M14 11v6" />
                          <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                        </svg>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="wa-send position-relative">
                    {draftOg && (
                      <div className="wa-draft-og">
                        {draftOg.img && (
                          <img
                            src={draftOg.img}
                            alt=""
                            className="wa-draft-og-img"
                            onError={(e) => {
                              e.currentTarget.style.display = "none";
                            }}
                          />
                        )}
                        <div className="min-width-0 flex-1">
                          <div className="wa-link-title text-truncate">
                            {draftOg.title}
                          </div>
                          {draftOg.desc && (
                            <div className="wa-link-desc">{draftOg.desc}</div>
                          )}
                          <div className="wa-link-host">{draftOg.host}</div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm border-0 p-1"
                          onClick={() => {
                            setSkipUrl(draftOg.url);
                            setDraftOg(null);
                          }}
                          aria-label="Dismiss preview"
                        >
                          <i className="ti ti-x" />
                        </button>
                      </div>
                    )}
                    <input
                      ref={fileRef}
                      type="file"
                      multiple
                      className="d-none"
                      onChange={pickFile}
                    />
                    {emojiOpen && (
                      <div
                        className="wa-picker-pop"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="p-2 border-bottom">
                          <input
                            className="form-control form-control-sm"
                            placeholder="Search emoji..."
                            value={epQ}
                            onChange={(e) => setEpQ(e.target.value)}
                          />
                        </div>
                        {epTab === "emoji" ? (
                          <div className="wa-emoji-grid">
                            {EMOJIS.filter(
                              ([, k]) =>
                                !epQ.trim() ||
                                k.includes(epQ.trim().toLowerCase()),
                            ).map(([em]) => (
                              <button
                                key={em}
                                type="button"
                                className="wa-emoji-btn"
                                onClick={() => setTxt((t) => t + em)}
                              >
                                {em}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <div
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: 4,
                              padding: 8,
                              maxHeight: 210,
                              overflowY: "auto",
                              overflowX: "hidden",
                            }}
                          >
                            {STICKERS.map((st) => (
                              <button
                                key={st}
                                type="button"
                                className="btn btn-sm btn-outline-light text-dark text-start w-100"
                                style={{ whiteSpace: "normal" }}
                                onClick={() => {
                                  setTxt((t) => (t ? t + " " : "") + st);
                                  setEmojiOpen(false);
                                }}
                              >
                                {st}
                              </button>
                            ))}
                          </div>
                        )}
                        <div className="d-flex justify-content-around border-top p-1 bg-light">
                          <button
                            type="button"
                            className={
                              "btn btn-sm border-0 " +
                              (epTab === "emoji"
                                ? "text-success fw-bold"
                                : "text-muted")
                            }
                            onClick={() => setEpTab("emoji")}
                          >
                            😀 Emoji
                          </button>
                          <button
                            type="button"
                            className={
                              "btn btn-sm border-0 " +
                              (epTab === "gif"
                                ? "text-success fw-bold"
                                : "text-muted")
                            }
                            onClick={() => setEpTab("gif")}
                          >
                            GIF / Quick
                          </button>
                        </div>
                      </div>
                    )}
                    {schedOpen && (
                      <div
                        className="wa-sched-pop"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="d-flex justify-content-between align-items-center mb-2">
                          <span className="fw-semibold">
                            {sel?.isBroadcast
                              ? "Schedule broadcast"
                              : "Schedule message"}
                          </span>
                          <button
                            type="button"
                            className="btn btn-sm border-0 p-0"
                            onClick={() => setSchedOpen(false)}
                          >
                            <i className="ti ti-x" />
                          </button>
                        </div>
                        {files.length > 0 && (
                          <small className="text-success d-block mb-2">
                            <i className="ti ti-paperclip me-1" />
                            {files.length} file(s) attached will be scheduled
                          </small>
                        )}
                        <div className="d-flex gap-2 mb-3">
                          <input
                            type="date"
                            className="form-control form-control-sm"
                            value={schedDate}
                            onChange={(e) => setSchedDate(e.target.value)}
                          />
                          <input
                            type="time"
                            className="form-control form-control-sm"
                            value={schedTime}
                            onChange={(e) => setSchedTime(e.target.value)}
                          />
                        </div>
                        <div className="d-flex justify-content-end">
                          <button
                            type="button"
                            className="wa-send-btn"
                            disabled={bz}
                            onClick={scheduleSend}
                            title="Schedule send"
                            aria-label="Schedule send"
                          >
                            <svg
                              width="18"
                              height="18"
                              viewBox="0 0 24 24"
                              fill="currentColor"
                            >
                              <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
                            </svg>
                          </button>
                        </div>
                      </div>
                    )}
                    {rec ? (
                      <div className="wa-composer-pill justify-content-between">
                        <span className="text-danger fw-medium px-2">
                          ● Recording {Math.floor(rec.sec / 60)}:
                          {String(rec.sec % 60).padStart(2, "0")}
                        </span>
                        <div className="d-flex gap-2">
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-light text-dark"
                            onClick={() => stopRec(true)}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-success"
                            onClick={() => stopRec(false)}
                          >
                            Send Voice
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="wa-composer-pill">
                        <button
                          type="button"
                          className="wa-pill-icon"
                          disabled={bz}
                          onClick={() => fileRef.current?.click()}
                          title="Attach media or file"
                          aria-label="Attach"
                        >
                          <svg
                            width="20"
                            height="20"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          className="wa-pill-icon"
                          onClick={() => {
                            setEmojiOpen((o) => !o);
                            setSchedOpen(false);
                          }}
                          title="Emoji & GIF"
                          aria-label="Emoji"
                        >
                          <svg
                            width="20"
                            height="20"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <circle cx="12" cy="12" r="10" />
                            <path d="M8 14s1.5 2 4 2 4-2 4-2" />
                            <line x1="9" y1="9" x2="9.01" y2="9" />
                            <line x1="15" y1="9" x2="15.01" y2="9" />
                          </svg>
                        </button>
                        <input
                          className="wa-pill-input"
                          placeholder="Type a message (or paste file/image)"
                          value={txt}
                          onChange={(e) => setTxt(e.target.value)}
                          onPaste={onPaste}
                          onKeyDown={(e) => e.key === "Enter" && send()}
                        />
                        {txt.trim() && (
                          <button
                            type="button"
                            className="wa-pill-icon"
                            onClick={() => {
                              setSchedOpen((o) => !o);
                              setEmojiOpen(false);
                            }}
                            title="Schedule message"
                            aria-label="Schedule"
                          >
                            <svg
                              width="19"
                              height="19"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <circle cx="12" cy="12" r="10" />
                              <polyline points="12 6 12 12 16 14" />
                            </svg>
                          </button>
                        )}
                        {!txt.trim() ? (
                          <button
                            type="button"
                            className="wa-send-btn"
                            disabled={bz}
                            onClick={startRec}
                            title="Record voice note"
                            aria-label="Record audio"
                          >
                            <svg
                              width="18"
                              height="18"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                              <line x1="12" y1="19" x2="12" y2="23" />
                              <line x1="8" y1="23" x2="16" y2="23" />
                            </svg>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="wa-send-btn"
                            disabled={bz}
                            onClick={send}
                            aria-label="Send"
                          >
                            <svg
                              width="18"
                              height="18"
                              viewBox="0 0 24 24"
                              fill="currentColor"
                            >
                              <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
                            </svg>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
      {setModal && (
        <Modal
          wide
          title="WhatsApp Profile & Settings"
          onClose={() => setSetModal(null)}
        >
          <div className="row g-4">
            <div className="col-md-6">
              <div className="p-3 border rounded h-100">
                <h6 className="mb-3 fw-semibold">My WhatsApp Profile</h6>
                <div className="d-flex align-items-center gap-3 mb-3">
                  {setModal.pic ? (
                    <img
                      src={setModal.pic}
                      alt="Profile"
                      style={{
                        width: 72,
                        height: 72,
                        borderRadius: "50%",
                        objectFit: "cover",
                        border: "2px solid #e2e8f0",
                      }}
                    />
                  ) : (
                    <div
                      className="d-inline-flex align-items-center justify-content-center rounded-circle bg-soft-success fw-bold fs-4"
                      style={{ width: 72, height: 72 }}
                    >
                      {(setModal.name || ses.me?.phone || "WA")
                        .slice(0, 2)
                        .toUpperCase()}
                    </div>
                  )}
                  <div>
                    <div className="fw-semibold">
                      {setModal.name || "WhatsApp"}
                    </div>
                    <div className="text-muted small mb-2">
                      {ses.me?.phone ? fmtPhone(ses.me.phone) : ""}
                    </div>
                    <label
                      className="btn btn-sm btn-outline-primary mb-0"
                      style={{ cursor: "pointer" }}
                    >
                      Change Photo
                      <input
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          const r = new FileReader();
                          r.onload = () => {
                            const res = String(r.result || "");
                            const [, b64 = ""] = res.split(",");
                            setSetModal((s) =>
                              s
                                ? {
                                    ...s,
                                    pic: res,
                                    fileData: b64,
                                    fileMime: f.type || "image/jpeg",
                                  }
                                : null,
                            );
                          };
                          r.readAsDataURL(f);
                        }}
                      />
                    </label>
                  </div>
                </div>
                <Field l="Display Name">
                  <input
                    className="form-control"
                    placeholder="Your WhatsApp name"
                    value={setModal.name}
                    onChange={(e) =>
                      setSetModal((s) => ({ ...s, name: e.target.value }))
                    }
                  />
                </Field>
                <Field l="About / Tagline">
                  <input
                    className="form-control"
                    placeholder="Your WhatsApp about / tagline"
                    value={setModal.about}
                    onChange={(e) =>
                      setSetModal((s) => ({ ...s, about: e.target.value }))
                    }
                  />
                </Field>
                <button
                  type="button"
                  className="btn btn-primary w-100"
                  disabled={setModal.saving}
                  onClick={saveMyProfile}
                >
                  {setModal.saving ? "Saving…" : "Save Profile"}
                </button>
              </div>
            </div>
            <div className="col-md-6">
              <div
                className="p-3 border rounded h-100"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: 14,
                }}
              >
                <div>
                  <div className="d-flex justify-content-between align-items-center mb-2">
                    <h6 className="mb-0 fw-semibold">WhatsApp Web (WAHA)</h6>
                    <span
                      className={
                        "badge badge-soft-" + (on ? "success" : "warning")
                      }
                    >
                      {on ? "Connected" : "Not linked"}
                    </span>
                  </div>
                  {ses.me?.phone && (
                    <small className="text-muted d-block mb-3">
                      Connected: {ses.me?.name || "WhatsApp"} (
                      {fmtPhone(ses.me.phone)})
                    </small>
                  )}
                  <div className="p-3 rounded bg-light">
                    <div className="d-flex align-items-center gap-2 mb-1">
                      <input
                        type="checkbox"
                        id="waweb-modal-ai"
                        checked={!!ses.ai}
                        disabled={!ses.configured || !!bz}
                        onChange={async (ev) => {
                          const v = ev.target.checked;
                          setSes((s) => (s ? { ...s, ai: v } : s));
                          const ok = await act("ai", { on: v });
                          if (ok)
                            toast.success(
                              v
                                ? "AI auto-reply enabled"
                                : "AI auto-reply disabled",
                            );
                          else {
                            setSes((s) => (s ? { ...s, ai: !v } : s));
                            toast.error("Failed to update AI auto-reply");
                          }
                        }}
                        style={{
                          width: 17,
                          height: 17,
                          accentColor: "#16a34a",
                          cursor: "pointer",
                        }}
                      />
                      <label
                        className="fw-medium mb-0"
                        htmlFor="waweb-modal-ai"
                        style={{ cursor: "pointer" }}
                      >
                        AI auto-reply for my leads (All hours)
                      </label>
                    </div>
                    <div className="d-flex align-items-center gap-2 mb-2 mt-2">
                      <input
                        type="checkbox"
                        id="waweb-modal-ai-night"
                        checked={ses.aiNightEnabled !== false}
                        disabled={!ses.configured || !!bz}
                        onChange={async (ev) => {
                          const v = ev.target.checked;
                          setSes((s) => (s ? { ...s, aiNightEnabled: v } : s));
                          const ok = await act("ai_night", { on: v });
                          if (ok)
                            toast.success(
                              v
                                ? "Night AI auto-reply (7 PM – 10 AM IST) enabled"
                                : "Night AI auto-reply (7 PM – 10 AM IST) disabled",
                            );
                          else {
                            setSes((s) =>
                              s ? { ...s, aiNightEnabled: !v } : s,
                            );
                            toast.error("Failed to update night AI auto-reply");
                          }
                        }}
                        style={{
                          width: 17,
                          height: 17,
                          accentColor: "#16a34a",
                          cursor: "pointer",
                        }}
                      />
                      <label
                        className="fw-medium mb-0"
                        htmlFor="waweb-modal-ai-night"
                        style={{ cursor: "pointer" }}
                      >
                        Auto AI reply (7:00 PM – 10:00 AM IST)
                      </label>
                      {ses.aiNight && !ses.ai && (
                        <span className="badge badge-soft-success ms-auto">
                          Active Now
                        </span>
                      )}
                    </div>
                    <small className="text-muted d-block">
                      Messages new leads assigned to you and answers their
                      replies. Night option is synced with Integrations. If you
                      reply yourself, AI stops for that lead.
                    </small>
                    {ses.ai && ses.metaError && (
                      <small className="text-danger d-block mt-2">
                        Meta lead fetch failed: {ses.metaError}
                      </small>
                    )}
                    {String(crm?.me?.role || "").toLowerCase() === "admin" && (
                      <div className="mt-2 pt-2 border-top">
                        <Btn i="sparkles" onClick={() => setPbOpen(true)}>
                          AI Context & Playbook
                        </Btn>
                      </div>
                    )}
                  </div>
                </div>
                <div className="d-flex align-items-center gap-2 flex-wrap pt-3 border-top">
                  {on && (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-danger"
                      style={{
                        whiteSpace: "nowrap",
                        border: "1px solid #dc2626",
                        color: "#dc2626",
                      }}
                      disabled={bz}
                      onClick={async () => {
                        if (
                          window.confirm("Disconnect this WhatsApp account?")
                        ) {
                          await act("logout");
                          setSetModal(null);
                        }
                      }}
                    >
                      <i className="ti ti-logout me-1" />
                      Disconnect
                    </button>
                  )}
                  <a
                    className="btn btn-sm btn-outline-primary"
                    style={{
                      whiteSpace: "nowrap",
                      border: "1px solid #2563eb",
                      color: "#2563eb",
                    }}
                    href="https://dashboard.render.com/billing"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <i className="ti ti-credit-card me-1" />
                    Recharge / upgrade
                  </a>
                </div>
              </div>
            </div>
            <div className="col-12">
              <CallingSetupCard wahaConnected={on} />
            </div>
          </div>
        </Modal>
      )}
      {waCall && (
        <WaCallModal
          lead={waCall.lead}
          phone={waCall.phone}
          onClose={() => setWaCall(null)}
          onEnded={() => setTimeout(loadMsgs, 800)}
        />
      )}
      {meetCtx && (
        <MeetModal
          lead={meetCtx.lead}
          phone={meetCtx.phone}
          name={meetCtx.name}
          email={meetCtx.email}
          crm={crm}
          onClose={() => setMeetCtx(null)}
          onScheduled={() => setTimeout(loadMsgs, 800)}
        />
      )}
      {ctx && (
        <div
          className="wa-ctx-menu"
          style={{ left: ctx.x, top: ctx.y }}
          onClick={(e) => e.stopPropagation()}
        >
          {ctx.chat.isBroadcast ? (
            <>
              <button
                type="button"
                className="wa-ctx-item"
                onClick={() => {
                  setSel(ctx.chat);
                  setCtx(null);
                }}
              >
                <i className="ti ti-message-circle" />
                Open Broadcast
              </button>
              <button
                type="button"
                className="wa-ctx-item"
                onClick={() => {
                  const live =
                    broadcasts.find((b) => b.id === ctx.chat.id) || ctx.chat;
                  setBcModal({
                    id: live.id,
                    name: live.name || "",
                    q: "",
                    members: live.members || [],
                  });
                  setCtx(null);
                }}
              >
                <i className="ti ti-user-plus" />
                Add / Edit Members
              </button>
              <button
                type="button"
                className="wa-ctx-item"
                onClick={() => {
                  const live =
                    broadcasts.find((b) => b.id === ctx.chat.id) || ctx.chat;
                  const bcItems = (live.members || [])
                    .map((m) => {
                      const p = last10(m.phone),
                        mLd = (crm.leads || []).find(
                          (x) => last10(x.phone) === p,
                        );
                      return {
                        leadId: mLd?.id || "",
                        name: m.name || mLd?.name || p,
                        phone: p,
                        email: mLd?.email || "",
                        stage: mLd?.stage || "",
                        source: "WhatsApp",
                      };
                    })
                    .filter((x) => x.phone.length === 10);
                  if (!bcItems.length) {
                    toast.error("No members in this broadcast");
                    setCtx(null);
                    return;
                  }
                  window.dispatchEvent(
                    new CustomEvent("crm-send-to", {
                      detail: {
                        type: "lead",
                        leadId: bcItems[0].leadId,
                        name: `${live.name} (${bcItems.length})`,
                        phone: bcItems[0].phone,
                        email: bcItems[0].email,
                        items: bcItems,
                      },
                    }),
                  );
                  setCtx(null);
                }}
              >
                <i className="ti ti-bolt" />
                Send to…
              </button>
              <button
                type="button"
                className="wa-ctx-item text-danger"
                onClick={() => {
                  setBcDel(ctx.chat);
                  setCtx(null);
                }}
              >
                <i className="ti ti-trash" />
                Delete Broadcast
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="wa-ctx-item"
                onClick={() => {
                  togglePin(ctx.chat.id);
                  setCtx(null);
                }}
              >
                <PinIcon />
                {pins.includes(ctx.chat.id) ? "Unpin Chat" : "Pin Chat"}
              </button>
              <button
                type="button"
                className="wa-ctx-item"
                onClick={() => {
                  toggleUnread(ctx.chat);
                  setCtx(null);
                }}
              >
                <UnreadIcon />
                {ctx.chat.unread > 0 ? "Mark as read" : "Mark as unread"}
              </button>
              <button
                type="button"
                className="wa-ctx-item"
                onClick={() => {
                  addToLeads(ctx.chat);
                  setCtx(null);
                }}
              >
                <i className="ti ti-user-plus" />
                Add to Leads
              </button>
              <button
                type="button"
                className="wa-ctx-item"
                onClick={() => {
                  const ld = findLead(ctx.chat);
                  window.dispatchEvent(
                    new CustomEvent("crm-send-to", {
                      detail: {
                        type: ld ? "lead" : "contact",
                        leadId: ld?.id || "",
                        name: dispName(ctx.chat, ld),
                        phone: last10(phoneOf(ctx.chat.id)),
                        email: ld?.email || "",
                        stage: ld?.stage || "",
                        source: "WhatsApp",
                      },
                    }),
                  );
                  setCtx(null);
                }}
              >
                <i className="ti ti-bolt" />
                Send to…
              </button>
              <button
                type="button"
                className="wa-ctx-item"
                onClick={() => {
                  const p = last10(phoneOf(ctx.chat.id));
                  setGrpModal({
                    step: 1,
                    name: "",
                    members: p.length === 10 ? [p] : [],
                    q: "",
                    color: "#2563eb",
                  });
                  setCtx(null);
                }}
              >
                <TagIcon />
                Add to list / tag
              </button>
              <button
                type="button"
                className="wa-ctx-item"
                onClick={() => {
                  callChat(ctx.chat);
                  setCtx(null);
                }}
              >
                <i className="ti ti-phone" />
                Call & Record
              </button>
              <button
                type="button"
                className="wa-ctx-item text-danger"
                onClick={() => {
                  setChatDel(ctx.chat);
                  setCtx(null);
                }}
              >
                <i className="ti ti-trash" />
                Delete Chat
              </button>
            </>
          )}
        </div>
      )}
      {bcDel && (
        <Modal title="Delete Broadcast" onClose={() => !bz && setBcDel(null)}>
          <div className="d-flex align-items-start gap-3 mb-3">
            <span className="avatar rounded-circle bg-soft-danger flex-shrink-0">
              <span className="avatar-title text-danger">
                <i className="ti ti-trash fs-20" />
              </span>
            </span>
            <div>
              <div className="fw-semibold text-dark mb-1">
                Delete &ldquo;{bcDel.name}&rdquo;?
              </div>
              <small className="text-muted">
                This will remove the broadcast list (
                {bcDel.members?.length || 0} recipients) and its broadcast
                history. Individual client chats will not be affected.
              </small>
            </div>
          </div>
          <div className="d-flex justify-content-end gap-2">
            <Btn onClick={() => !bz && setBcDel(null)}>Cancel</Btn>
            <button
              type="button"
              className="btn btn-danger"
              disabled={bz}
              onClick={async () => {
                setBz(true);
                try {
                  const r = await crm.api("/wa-web/broadcasts", {
                    method: "POST",
                    body: { action: "delete", id: bcDel.id },
                  });
                  if (Array.isArray(r.broadcasts)) setBroadcasts(r.broadcasts);
                  if (sel?.id === bcDel.id) setSel(null);
                  setBcDel(null);
                  toast.success("Broadcast deleted");
                } catch (e) {
                  toast.error(e.msg || "Failed to delete broadcast");
                }
                setBz(false);
              }}
            >
              {bz ? "Deleting…" : "Delete Broadcast"}
            </button>
          </div>
        </Modal>
      )}
      {msgCtx && (
        <div
          className="wa-ctx-menu"
          style={{ left: msgCtx.x, top: msgCtx.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="d-flex justify-content-around px-2 py-1 border-bottom">
            {["👍", "❤️", "😂", "😮", "😢", "🙏"].map((em) => (
              <button
                key={em}
                type="button"
                className="btn btn-sm border-0 p-1 fs-16"
                onClick={() => {
                  reactMsg(msgCtx.msg, em);
                  setMsgCtx(null);
                }}
              >
                {em}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="wa-ctx-item"
            onClick={() => {
              setReplyTo(msgCtx.msg);
              setMsgCtx(null);
            }}
          >
            <i className="ti ti-corner-up-left" />
            Reply
          </button>
          <button
            type="button"
            className="wa-ctx-item text-danger"
            onClick={() => {
              setSelMode(true);
              setPicked([msgCtx.msg.id]);
              setMsgCtx(null);
            }}
          >
            <i className="ti ti-trash" />
            Delete
          </button>
        </div>
      )}
      {zoomImg && (
        <WaZoomModal
          img={zoomImg}
          gallery={msgs
            .filter((x) => x.media?.mime?.startsWith("image/") && x.media?.path)
            .map((x) => ({
              src: mediaUrl(x.media.path),
              name: x.media.name || "Image",
              at: x.at,
              out: x.out,
            }))}
          selName={sel ? dispName(sel, selLead) : ""}
          selPic={sel?.pic || ""}
          onClose={() => setZoomImg(null)}
        />
      )}
      {picModal && (
        <Modal title={picModal.name} onClose={() => setPicModal(null)}>
          <div className="text-center p-2">
            {picModal.pic ? (
              <img
                src={picModal.pic}
                alt={picModal.name}
                style={{
                  maxWidth: "100%",
                  maxHeight: 340,
                  borderRadius: 12,
                  objectFit: "cover",
                }}
              />
            ) : (
              <div className="p-5 bg-light rounded fw-bold fs-1">
                {(picModal.name || "?").slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="mt-2 text-muted">+{phoneOf(picModal.id)}</div>
          </div>
        </Modal>
      )}
      {profModal && (
        <Modal title="Contact Info" onClose={() => setProfModal(null)}>
          <div className="text-center mb-3">
            {profModal.pic ? (
              <img
                src={profModal.pic}
                alt={profModal.name}
                style={{
                  width: 110,
                  height: 110,
                  borderRadius: "50%",
                  objectFit: "cover",
                }}
              />
            ) : (
              <div
                className="d-inline-flex align-items-center justify-content-center rounded-circle bg-soft-success fw-bold fs-2"
                style={{ width: 96, height: 96 }}
              >
                {(profModal.name || "?").slice(0, 2).toUpperCase()}
              </div>
            )}
            <h5 className="mt-2 mb-0">{profModal.name}</h5>
            <div className="text-muted">
              {fmtPhone(phoneOf(profModal.chat.id))}
            </div>
          </div>
          <div className="p-3 rounded bg-light mb-3">
            <small className="text-muted d-block">About / Tagline</small>
            <div className="fw-medium">
              {profModal.loading
                ? "Loading…"
                : profModal.about || "Hey there! I am using WhatsApp."}
            </div>
          </div>
          <div className="d-flex justify-content-end gap-2">
            {!findLead(profModal.chat) && (
              <button
                type="button"
                className="btn btn-outline-success"
                onClick={() => {
                  addToLeads(profModal.chat);
                  setProfModal(null);
                }}
              >
                Add to Leads
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                callChat(profModal.chat);
                setProfModal(null);
              }}
            >
              Call & Record
            </button>
          </div>
        </Modal>
      )}
      {chatDel && (
        <Modal title="Delete Chat?" onClose={() => setChatDel(null)}>
          <p className="text-muted mb-3">
            Move chat with <b>{chatDel.name}</b> to Trash? You can restore or
            permanently delete it from Trash later.
          </p>
          <div className="d-flex justify-content-end gap-2">
            <Btn onClick={() => setChatDel(null)}>Cancel</Btn>
            <button
              type="button"
              className="btn btn-danger"
              disabled={bz}
              onClick={() => removeChat(chatDel)}
            >
              Move to Trash
            </button>
          </div>
        </Modal>
      )}
      {delModal && (
        <Modal title="Delete message?" onClose={() => setDelModal(null)}>
          <p className="text-muted mb-3">
            Choose how you want to delete {delModal.ids.length} message(s):
          </p>
          <div className="d-flex justify-content-end gap-2 flex-wrap">
            <Btn onClick={() => setDelModal(null)}>Cancel</Btn>
            <button
              type="button"
              className="btn btn-outline-danger"
              disabled={bz}
              onClick={() => doDeleteMsgs(delModal.ids, false)}
            >
              Delete for me
            </button>
            {delModal.canEveryone && (
              <button
                type="button"
                className="btn btn-danger"
                disabled={bz}
                onClick={() => doDeleteMsgs(delModal.ids, true)}
              >
                Delete for everyone
              </button>
            )}
          </div>
        </Modal>
      )}
      {nameModal && (
        <Modal title="Add Number to Leads" onClose={() => setNameModal(null)}>
          <p className="text-muted mb-2">
            Number: <b>+{phoneOf(nameModal.chat.id)}</b>
          </p>
          <Field l="Contact Name (optional — leave blank to use number)">
            <input
              className="form-control"
              placeholder="Enter name or leave blank"
              value={nameModal.name}
              onChange={(e) =>
                setNameModal((n) => ({ ...n, name: e.target.value }))
              }
              autoFocus
            />
          </Field>
          <div className="d-flex justify-content-end gap-2">
            <Btn onClick={() => setNameModal(null)}>Cancel</Btn>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                const r = saveLead(nameModal.chat, nameModal.name);
                if (r) {
                  toast.success(
                    `Lead created & assigned to ${crm.me?.name || "you"}`,
                  );
                  setNameModal(null);
                }
              }}
            >
              Save to Leads
            </button>
          </div>
        </Modal>
      )}
      {newChat && (
        <Modal title="New WhatsApp Contact" onClose={() => setNewChat(null)}>
          <Field l="10-digit Phone Number">
            <input
              className="form-control"
              placeholder="e.g. 9876543210"
              value={newChat.phone}
              onChange={(e) =>
                setNewChat((n) => ({ ...n, phone: e.target.value }))
              }
              autoFocus
            />
          </Field>
          <Field l="Name (optional)">
            <input
              className="form-control"
              placeholder="Contact name"
              value={newChat.name}
              onChange={(e) =>
                setNewChat((n) => ({ ...n, name: e.target.value }))
              }
            />
          </Field>
          <div className="d-flex justify-content-end gap-2">
            <Btn onClick={() => setNewChat(null)}>Cancel</Btn>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                const p = last10(newChat.phone);
                if (p.length !== 10)
                  return toast.error("Enter a valid 10-digit number");
                const c = {
                  id: `91${p}@c.us`,
                  name: newChat.name.trim() || p,
                  last: "",
                  at: Date.now(),
                  unread: 0,
                };
                setContacts((prev) => [
                  c,
                  ...prev.filter((x) => x.id !== c.id),
                ]);
                openChat(c);
                setNewChat(null);
              }}
            >
              Start Chat
            </button>
          </div>
        </Modal>
      )}
      {bcModal &&
        (() => {
          const bcAll = [
            ...new Map(
              [...chats.filter((c) => !c.isBroadcast), ...allContacts].map(
                (x) => [
                  last10(phoneOf(x.id)),
                  {
                    id: x.id,
                    phone: last10(phoneOf(x.id)),
                    name: dispName(x),
                    pic: x.pic,
                  },
                ],
              ),
            ).entries(),
          ].filter(
            ([p, x]) =>
              p.length === 10 &&
              (!bcModal.q.trim() ||
                (x.name + " " + p)
                  .toLowerCase()
                  .includes(bcModal.q.trim().toLowerCase())),
          );
          const bcVisible = bcAll.slice(0, 80);
          const bcTop30 = bcAll.slice(0, 30).map(([, x]) => x);
          const allTop30Selected =
            bcTop30.length > 0 &&
            bcTop30.every((x) =>
              bcModal.members.some((m) => m.phone === x.phone),
            );
          return (
            <Modal
              title={bcModal.id ? "Edit Broadcast People" : "New Broadcast"}
              onClose={() => !bz && setBcModal(null)}
            >
              <small className="text-muted d-block mb-2">
                Select contacts below (max 30 per broadcast to prevent WhatsApp
                ban). Messages you send here appear like one chat for you, and
                are delivered <b>1-to-1 personally</b> to each client.
              </small>
              <Field l="Broadcast Name (optional)">
                <input
                  className="form-control form-control-sm"
                  placeholder="e.g. Diwali Offer / Follow-up Batch"
                  value={bcModal.name}
                  onChange={(e) =>
                    setBcModal((b) => ({ ...b, name: e.target.value }))
                  }
                />
              </Field>
              {bcModal.members.length > 0 && (
                <div
                  className="d-flex gap-1 flex-wrap mb-2"
                  style={{ maxHeight: 76, overflowY: "auto" }}
                >
                  {bcModal.members.map((m) => (
                    <span
                      key={m.phone}
                      className="badge badge-soft-success d-inline-flex align-items-center gap-1"
                    >
                      {m.name}
                      <button
                        type="button"
                        className="btn-close"
                        style={{ fontSize: 8 }}
                        onClick={() =>
                          setBcModal((b) => ({
                            ...b,
                            members: b.members.filter(
                              (x) => x.phone !== m.phone,
                            ),
                          }))
                        }
                        aria-label="Remove"
                      />
                    </span>
                  ))}
                </div>
              )}
              <div className="d-flex align-items-center gap-2 mb-2 flex-wrap">
                <input
                  className="form-control form-control-sm"
                  style={{ flex: 1, minWidth: 180 }}
                  placeholder="Search contacts by name or phone…"
                  value={bcModal.q}
                  onChange={(e) =>
                    setBcModal((b) => ({ ...b, q: e.target.value }))
                  }
                  autoFocus
                />
                <button
                  type="button"
                  className={`btn btn-sm flex-shrink-0 ${allTop30Selected ? "btn-primary" : "btn-outline-primary"}`}
                  onClick={() => {
                    if (allTop30Selected) {
                      const topSet = new Set(bcTop30.map((x) => x.phone));
                      setBcModal((b) => ({
                        ...b,
                        members: b.members.filter((m) => !topSet.has(m.phone)),
                      }));
                    } else {
                      setBcModal((b) => {
                        const merged = [...b.members];
                        for (const x of bcTop30) {
                          if (merged.length >= 30) break;
                          if (!merged.some((m) => m.phone === x.phone))
                            merged.push(x);
                        }
                        return { ...b, members: merged.slice(0, 30) };
                      });
                    }
                  }}
                >
                  {allTop30Selected
                    ? "Unselect Top 30"
                    : `Select All (Top ${Math.min(30, bcAll.length)})`}
                </button>
                {bcModal.members.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-light shadow-sm flex-shrink-0"
                    onClick={() => setBcModal((b) => ({ ...b, members: [] }))}
                  >
                    Clear
                  </button>
                )}
                <small
                  className={`fw-semibold flex-shrink-0 ${bcModal.members.length >= 30 ? "text-danger" : "text-muted"}`}
                >
                  {bcModal.members.length}/30
                </small>
              </div>
              <div
                className="border rounded p-1 mb-3"
                style={{ maxHeight: 260, overflowY: "auto" }}
              >
                {bcVisible.map(([p, x]) => {
                  const chk = bcModal.members.some((m) => m.phone === p);
                  return (
                    <label
                      key={p}
                      className="d-flex align-items-center gap-2 py-1 px-2 rounded crm-click mb-0"
                    >
                      <input
                        type="checkbox"
                        className="form-check-input mt-0"
                        checked={chk}
                        onChange={() => {
                          if (!chk && bcModal.members.length >= 30)
                            return toast.error(
                              "Maximum 30 contacts allowed per broadcast to prevent WhatsApp ban",
                            );
                          setBcModal((b) => ({
                            ...b,
                            members: chk
                              ? b.members.filter((m) => m.phone !== p)
                              : [...b.members, x],
                          }));
                        }}
                      />
                      <WaAvatar name={x.name} pic={x.pic} />
                      <span className="text-truncate">{x.name}</span>
                      <small className="text-muted ms-auto">{p}</small>
                    </label>
                  );
                })}
              </div>
              <div className="d-flex justify-content-end gap-2">
                <Btn onClick={() => setBcModal(null)}>Cancel</Btn>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={bz || !bcModal.members.length}
                  onClick={async () => {
                    setBz(true);
                    try {
                      const isEdit = !!bcModal.id;
                      const r = await crm.api("/wa-web/broadcasts", {
                        method: "POST",
                        body: {
                          action: isEdit ? "update" : "create",
                          ...(isEdit ? { id: bcModal.id } : {}),
                          name: bcModal.name,
                          members: bcModal.members,
                        },
                      });
                      if (Array.isArray(r.broadcasts))
                        setBroadcasts(r.broadcasts);
                      if (r.broadcast) {
                        setSel(r.broadcast);
                        if (!isEdit) setTab("contacts");
                      }
                      setBcModal(null);
                      toast.success(
                        isEdit
                          ? `Broadcast "${r.broadcast?.name}" updated!`
                          : `Broadcast "${r.broadcast?.name}" created!`,
                      );
                    } catch (e) {
                      toast.error(e.msg || "Failed to save broadcast");
                    }
                    setBz(false);
                  }}
                >
                  {bz
                    ? "Saving…"
                    : `${bcModal.id ? "Save Changes" : "Create Broadcast"} (${bcModal.members.length})`}
                </button>
              </div>
            </Modal>
          );
        })()}
      {grpModal && (
        <Modal
          title={grpModal.step === 2 ? "Add to list" : "New list"}
          onClose={() => setGrpModal(null)}
        >
          {(grpModal.step || 1) === 1 ? (
            <>
              <Field l="List name">
                <div className="d-flex align-items-center gap-2">
                  <input
                    className="form-control"
                    placeholder="Example: Qualified lead, order"
                    value={grpModal.name}
                    onChange={(e) =>
                      setGrpModal((g) => ({ ...g, name: e.target.value }))
                    }
                    autoFocus
                  />
                  <span
                    className="wa-list-dot-lg"
                    style={{
                      background: grpModal.color || "transparent",
                      border: grpModal.color ? "0" : "1.5px dashed #94a3b8",
                    }}
                    title={
                      GROUP_COLORS.find((x) => x.id === grpModal.color)
                        ?.label || "Normal"
                    }
                  />
                </div>
                <small className="text-muted d-block mt-1">
                  Any list you create becomes a filter at the top of your Chats
                  tab.
                </small>
              </Field>
              <div className="d-flex align-items-center gap-2 flex-wrap mb-3">
                <button
                  type="button"
                  className={`wa-color-dot wa-color-none${!grpModal.color ? " active" : ""}`}
                  title="Normal (No border)"
                  aria-label="Normal"
                  onClick={() => setGrpModal((g) => ({ ...g, color: "" }))}
                >
                  ✕
                </button>
                {GROUP_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`wa-color-dot${grpModal.color === c.id ? " active" : ""}`}
                    style={{ background: c.id }}
                    title={c.label}
                    aria-label={c.label}
                    onClick={() => setGrpModal((g) => ({ ...g, color: c.id }))}
                  >
                    {grpModal.color === c.id ? "✓" : ""}
                  </button>
                ))}
              </div>
              <small className="text-muted fw-semibold d-block mb-1">
                Suggestions
              </small>
              <div
                className="border rounded mb-3"
                style={{ maxHeight: 210, overflowY: "auto" }}
              >
                {LIST_SUGGESTIONS.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    className="wa-sug-row"
                    onClick={() =>
                      setGrpModal((g) => ({ ...g, name: s.label, color: s.id }))
                    }
                  >
                    <span
                      className="wa-list-dot-sm"
                      style={{ background: s.id }}
                    />
                    <span>{s.label}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="btn w-100 rounded-pill py-2 fw-semibold"
                style={{ background: "#111b21", color: "#fff" }}
                onClick={() => setGrpModal((g) => ({ ...g, step: 2 }))}
              >
                Add people or groups
              </button>
            </>
          ) : (
            <>
              <div className="d-flex align-items-center justify-content-between mb-2">
                <button
                  type="button"
                  className="btn btn-sm btn-outline-light text-dark"
                  onClick={() => setGrpModal((g) => ({ ...g, step: 1 }))}
                >
                  ← Back
                </button>
                <small className="text-muted">
                  Only you can see who&apos;s included on your lists.
                </small>
              </div>
              {grpModal.members.length > 0 && (
                <div className="d-flex gap-1 flex-wrap mb-2">
                  {grpModal.members.map((p) => (
                    <span
                      key={p}
                      className="badge badge-soft-success d-inline-flex align-items-center gap-1"
                    >
                      {p}
                      <button
                        type="button"
                        className="btn-close"
                        style={{ fontSize: 8 }}
                        onClick={() =>
                          setGrpModal((g) => ({
                            ...g,
                            members: g.members.filter((m) => m !== p),
                          }))
                        }
                        aria-label="Remove"
                      />
                    </span>
                  ))}
                </div>
              )}
              <input
                className="form-control form-control-sm mb-2"
                placeholder="Search name or type 10-digit number..."
                value={grpModal.q}
                onChange={(e) =>
                  setGrpModal((g) => ({ ...g, q: e.target.value }))
                }
                autoFocus
              />
              {(() => {
                const typed = last10(grpModal.q);
                return (
                  typed.length === 10 &&
                  !grpModal.members.includes(typed) && (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-success w-100 mb-2"
                      onClick={() =>
                        setGrpModal((g) => ({
                          ...g,
                          members: [...g.members, typed],
                          q: "",
                        }))
                      }
                    >
                      + Add {typed}
                    </button>
                  )
                );
              })()}
              <div
                className="border rounded p-1 mb-3"
                style={{ maxHeight: 210, overflowY: "auto" }}
              >
                {[
                  ...new Map(
                    [
                      ...chats,
                      ...contacts,
                      ...(crm.leads || []).map((l) => ({
                        id: `91${last10(l.phone)}@c.us`,
                        name: l.name,
                      })),
                    ].map((x) => [last10(phoneOf(x.id)), x]),
                  ).entries(),
                ]
                  .filter(
                    ([p, x]) =>
                      p.length === 10 &&
                      (!grpModal.q.trim() ||
                        (x.name + " " + p)
                          .toLowerCase()
                          .includes(grpModal.q.trim().toLowerCase())),
                  )
                  .slice(0, 50)
                  .map(([p, x]) => {
                    const chk = grpModal.members.includes(p);
                    return (
                      <label
                        key={p}
                        className="d-flex align-items-center gap-2 py-1 px-2 rounded crm-click mb-0"
                      >
                        <input
                          type="checkbox"
                          className="form-check-input mt-0"
                          checked={chk}
                          onChange={() =>
                            setGrpModal((g) => ({
                              ...g,
                              members: chk
                                ? g.members.filter((m) => m !== p)
                                : [...g.members, p],
                            }))
                          }
                        />
                        <WaAvatar name={dispName(x)} pic={x.pic} />
                        <span className="text-truncate">{dispName(x)}</span>
                        <small className="text-muted ms-auto">{p}</small>
                      </label>
                    );
                  })}
              </div>
              <div className="d-flex justify-content-end gap-2">
                <Btn onClick={() => setGrpModal(null)}>Cancel</Btn>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={bz}
                  onClick={async () => {
                    if (!grpModal.members.length)
                      return toast.error("Select at least 1 contact");
                    setBz(true);
                    try {
                      const colLabel =
                        LIST_SUGGESTIONS.find((x) => x.id === grpModal.color)
                          ?.label ||
                        GROUP_COLORS.find((x) => x.id === grpModal.color)
                          ?.label ||
                        "Normal";
                      const r = await crm.api("/wa-web/chats", {
                        method: "POST",
                        body: {
                          action: "filter_group",
                          name: grpModal.name.trim(),
                          color: grpModal.color || "",
                          colorLabel: colLabel,
                          participants: grpModal.members,
                        },
                      });
                      if (r.groups) setChatGroups(r.groups);
                      if (r.colors) setChatColors(r.colors);
                      try {
                        sessionStorage.setItem(
                          "waweb_groups",
                          JSON.stringify(r.groups || []),
                        );
                        sessionStorage.setItem(
                          "waweb_colors",
                          JSON.stringify(r.colors || {}),
                        );
                      } catch {}
                      toast.success(
                        r.merged
                          ? `Added to "${r.group?.name}"`
                          : `List "${r.group?.name}" saved!`,
                      );
                      setGrpModal(null);
                    } catch (e) {
                      toast.error(e.msg || "Failed to save list");
                    }
                    setBz(false);
                  }}
                >
                  Save list
                </button>
              </div>
            </>
          )}
        </Modal>
      )}
      {pbOpen && <WaAiPlaybookModal crm={crm} onClose={() => setPbOpen(false)} />}
    </>
  );
}

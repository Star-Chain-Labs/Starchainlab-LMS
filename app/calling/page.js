"use client";
import Link from "next/link";
import { CallingSetupCard } from "@/components/WaCalling";

export default function CallingQrPage() {
  return (
    <div
      style={{
        minHeight: "100vh",
        background: "var(--bg, #f6f7fb)",
        padding: "32px 20px",
      }}
    >
      <div style={{ maxWidth: 680, margin: "0 auto" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 16,
            marginBottom: 20,
            flexWrap: "wrap",
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontWeight: 700, fontSize: 22, color: "var(--txt, #111827)" }}>
              WhatsApp Calling Setup (QR)
            </h3>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--mut, #6b7280)" }}>
              Link your WhatsApp number for AI Voice Calling &amp; Warm Transfer
            </p>
          </div>
          <Link
            href="/calls"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "8px 14px",
              borderRadius: 8,
              border: "1px solid var(--brd, #e2e8f0)",
              background: "var(--card, #ffffff)",
              color: "var(--txt, #111827)",
              textDecoration: "none",
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            ← Back to Calls
          </Link>
        </div>
        <CallingSetupCard wahaConnected={true} />
      </div>
    </div>
  );
}

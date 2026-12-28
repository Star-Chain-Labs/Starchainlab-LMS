"use client";
import Link from "next/link";
import { CallingSetupCard } from "@/components/WaCalling";

export default function CallingQrPage() {
  return (
    <div className="container py-4" style={{ maxWidth: 680 }}>
      <div className="d-flex justify-content-between align-items-center mb-3">
        <div>
          <h4 className="mb-1 fw-semibold">WhatsApp Calling Setup (QR)</h4>
          <small className="text-muted">
            Link your WhatsApp number for AI Voice Calling &amp; Warm Transfer
          </small>
        </div>
        <Link href="/calls" className="btn btn-sm btn-outline-secondary">
          Back to Calls
        </Link>
      </div>
      <CallingSetupCard wahaConnected={true} />
    </div>
  );
}

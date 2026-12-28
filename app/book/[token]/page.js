"use client";
import { useEffect, useState, use } from "react";

export default function PublicBookingPage({ params }) {
  const resolved = use(params);
  const token = resolved?.token || "";
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [booking, setBooking] = useState(null);
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState([]);
  const [selectedTime, setSelectedTime] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadSlots = async (targetDate = "") => {
    setLoading(true);
    setError("");
    try {
      const qs = targetDate ? `?date=${encodeURIComponent(targetDate)}` : "";
      const r = await fetch(`/api/book/${encodeURIComponent(token)}${qs}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || "Unable to load booking link");
      setBooking(j.booking);
      setDate(j.date);
      setSlots(j.slots || []);
      if (j.booking?.name && !name) setName(j.booking.name);
    } catch (e) {
      setError(e.message || "Booking link not found");
    }
    setLoading(false);
  };

  useEffect(() => {
    if (!token) return;
    let live = true;
    (async () => {
      setLoading(true);
      setError("");
      try {
        const r = await fetch(`/api/book/${encodeURIComponent(token)}`, { cache: "no-store" });
        const j = await r.json();
        if (!live) return;
        if (!r.ok) throw new Error(j?.error || "Unable to load booking link");
        setBooking(j.booking);
        setDate(j.date);
        setSlots(j.slots || []);
        if (j.booking?.name) setName((prev) => prev || j.booking.name);
      } catch (e) {
        if (live) setError(e.message || "Booking link not found");
      }
      if (live) setLoading(false);
    })();
    return () => {
      live = false;
    };
  }, [token]);

  const submit = async (e) => {
    e.preventDefault();
    if (!selectedTime) return setError("Please choose a time slot");
    setSubmitting(true);
    setError("");
    try {
      const r = await fetch(`/api/book/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, time: selectedTime, name, email, note }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || "Could not book slot");
      setBooking(j.booking);
    } catch (e2) {
      setError(e2.message || "Failed to confirm booking");
    }
    setSubmitting(false);
  };

  return (
    <div style={{ minHeight: "100vh", background: "#f8fafc", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div className="card shadow-sm border" style={{ width: "min(560px, 100%)", borderRadius: 16 }}>
        <div className="card-body p-4">
          <div className="d-flex align-items-center justify-content-between mb-3 pb-2 border-bottom">
            <div>
              <h4 className="mb-0 fw-bold">StarChain Labs</h4>
              <small className="text-muted">Demo &amp; Google Meet Scheduler (IST)</small>
            </div>
            <span className="badge badge-soft-primary">30 min</span>
          </div>

          {loading ? (
            <div className="py-5 text-center text-muted">Loading available slots…</div>
          ) : error && !booking ? (
            <div className="alert alert-danger mb-0">{error}</div>
          ) : booking?.status === "booked" ? (
            <div className="text-center py-3">
              <div className="mb-2 text-success fw-bold" style={{ fontSize: 18 }}>
                Meeting Confirmed!
              </div>
              <p className="text-muted mb-3">
                <b>{booking.topic}</b>
                <br />
                {booking.bookedDate} at {booking.bookedTime} IST
              </p>
              {booking.meetLink && (
                <a
                  href={booking.meetLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary px-4"
                >
                  Join Google Meet
                </a>
              )}
              <p className="text-muted small mt-3 mb-0">
                A WhatsApp reminder will be sent 30 minutes before the meeting.
              </p>
            </div>
          ) : (
            <form onSubmit={submit} className="d-flex flex-column gap-3">
              <div className="p-2 rounded bg-light border">
                <small className="text-muted d-block">Topic</small>
                <b>{booking?.topic || "Project Demo & Discussion"}</b>
              </div>

              {error && <div className="alert alert-danger py-2 mb-0 small">{error}</div>}

              <div>
                <label className="form-label small fw-semibold">1. Select Date</label>
                <input
                  type="date"
                  className="form-control"
                  value={date}
                  min={new Date(Date.now() + 19800000).toISOString().slice(0, 10)}
                  onChange={(e) => {
                    setSelectedTime("");
                    loadSlots(e.target.value);
                  }}
                />
              </div>

              <div>
                <label className="form-label small fw-semibold">2. Select Time Slot (IST)</label>
                {slots.length === 0 ? (
                  <div className="text-muted small">No slots available on Sundays. Please pick another date.</div>
                ) : (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(105px, 1fr))", gap: 8 }}>
                    {slots.map((s) => (
                      <button
                        key={s.time}
                        type="button"
                        disabled={!s.available}
                        onClick={() => setSelectedTime(s.time)}
                        className={`btn btn-sm ${selectedTime === s.time ? "btn-primary" : "btn-outline-light text-dark border"}`}
                        style={{ opacity: s.available ? 1 : 0.45 }}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="row g-2">
                <div className="col-sm-6">
                  <label className="form-label small fw-semibold">Your Name *</label>
                  <input className="form-control" required value={name} onChange={(e) => setName(e.target.value)} />
                </div>
                <div className="col-sm-6">
                  <label className="form-label small fw-semibold">Email (for Calendar Invite)</label>
                  <input type="email" className="form-control" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="optional@email.com" />
                </div>
              </div>

              <div>
                <label className="form-label small fw-semibold">Agenda / Requirement (Optional)</label>
                <input className="form-control" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What would you like to discuss?" />
              </div>

              <button type="submit" className="btn btn-primary w-100 py-2 fw-semibold" disabled={submitting || !selectedTime}>
                {submitting ? "Booking Slot…" : "Confirm Meeting & Get Meet Link"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

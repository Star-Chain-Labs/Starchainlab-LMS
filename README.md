# StarChainLab CRM / LMS

A full-stack **Lead Management & CRM System** built with **Next.js 14 (App Router)**, **Prisma**, **MongoDB Atlas**, **Nodemailer**, **jsPDF**, **QRCode**, **Gemini AI**, **Whisper**, **Meta Marketing & WhatsApp Cloud API**, **Callyzer**, and **Google Sheets / Drive**.

---

## Core Features

### 1. Lead & Pipeline Management

- **Leads (`Leads.js` & `LeadDetail.js`):** Create, edit, import (CSV), export (CSV), search (debounced), and filter leads by owner/stage.
- **International Phone Input:** Searchable country code picker (default `+91 India`, auto-formatting `+91 xxxxx xxxxx`, 10-digit deduplication enforced in both UI and DB).
- **Kanban Pipeline (`Pipeline.js`):** Drag/move leads across `New → Contacted → Interested → Proposal → Won → Lost` with mandatory discussion notes and follow-up dates for open leads.
- **Follow-ups (`FollowUps.js`):** Overdue, Today, and Upcoming follow-up buckets with automatic overdue reminders.
- **Timeline & Audit Trail:** Every call, chat, note, stage transition, estimate, and payment is logged with actor (`byName`) and server timestamp (`at`).

### 2. Dashboard, Analytics & Universal Search

- **Dashboard (`Dashboard.js` & `DashboardCharts.js`):**
  - Live KPI cards: Total Leads, Today's Leads, Open Pipeline, Won Revenue, Payments Received, Conversion %, Today's Follow-ups, Overdue, and Meta Ads Overview (Spend, Meta Leads, CRM Leads, CPL, Won Leads, Today's Ad metrics).
  - Interactive wheel-zoomable trend charts (`7D → 1M → 1Y → 5Y → All`), Pipeline Breakdown, Activity Mix, and Team Performance table.
  - Quick-action icons to add leads, set follow-ups, or create estimates directly from the dashboard.
- **Universal Search (`HeaderSearch.js` & `/api/search`):**
  - Instant typo-tolerant fuzzy search across leads, timeline notes, and pages.
  - Press **Enter** (or click AI) for **Gemini AI** semantic/context search.

### 3. Estimates, Invoices & Automated UPI Payments

- **One Estimate per Lead (`EstimateModal` & `Billing.js`):**
  - Each lead can have one Estimate; updating the deal amount later edits the existing Estimate, subtracts any prior payments, moves `Paid` documents back to `Sent` (Due) if `newAmount > alreadyPaid`, and sends a Balance Due email & QR.
  - Separate cards in **Billing** for **Invoices**, **Estimates**, and **Recent Payments**, plus `Resend Invoice` on already-paid invoices.
- **Branded PDF & Preview (`DocPreview.js` & `lib/pdf.js`):**
  - StarChain Labs branded PDF with item table, totals, payment receipt details, and scannable UPI QR (`starchainlab@indianbk`) on Estimates / Due balances (no QR on Paid Invoices).
- **Email & WhatsApp Delivery (`lib/server/mail.js` & `waDocUrl`):**
  - Sends formatted HTML emails via **Nodemailer (SMTP)** with attached PDF and inline UPI QR (`cid:upi-qr`), plus pre-filled WhatsApp message & `/pay/<docId>` payment link.
- **Automated Payment Tracking & Notifications:**
  - **Public Payment Page (`/pay/[id]` & `/api/payments/confirm`):** 1-tap UPI app payment + UTR confirmation.
  - **Bank Email Auto-Sync (`lib/server/bank-mail.js` & `/api/payments/sync-mail`):** Polls Gmail IMAP (`imap.gmail.com:993`) for bank credit alert emails, parses amount/UTR/payer, converts Estimate → Paid Invoice, emails Paid Invoice PDF to client, moves Lead → `Won`, and logs Timeline + Payments.
  - **Payment Webhook (`/api/payments/webhook`):** Supports Razorpay HMAC (`x-razorpay-signature`) and Android SMS/Notification forwarders (`x-webhook-secret`).
  - **Alerts & Sound (`Bell.js` & `lib/sound.js`):** In-app alert dropdown, notification sound, and OS/browser Desktop Notifications (`window.Notification`).

### 4. WhatsApp, Calls, AI Summaries & Google Sync

- **WhatsApp Cloud API (`WhatsApp.js` & `/api/webhooks/whatsapp`):** Two-way chat inbox, echo sync (`smb_message_echoes`), and Click-to-WhatsApp Meta Ad referral attribution.
- **Callyzer + Google Drive + Whisper + Gemini (`Calls.js` & `scripts/worker.mjs`):** Syncs call logs, matches call recordings from Google Drive, transcribes audio via Whisper, and generates Gemini AI call summary drafts for salesperson confirmation.
- **Number Tree (`NumberTree.js`):** Visual hierarchy `WhatsApp Number → Campaign → Ad → Lead`.
- **Google Sheets Two-Way Sync (`/api/sync`):** Service-account sync for `leads`, `acts`, and `inv` tabs (manual + scheduled/auto-sync) with rule validation.
- **Integrations & Team Management (`Integrations.js`, `TeamNumbers.js`):** Live status & **Test** buttons for WhatsApp, Meta Ads, Google Sheet, Callyzer, Google Drive, Whisper, Gemini Flash, and Email (Nodemailer/SMTP). Role-based access (`admin` vs `sales`).

### 5. UI/UX & Performance Optimizations

- **Code Splitting & Preloading (`app/page.js` & `lib/preload.js`):** `next/dynamic` lazy chunks with retry wrapper, `PageSkeleton` shimmer loaders, and hover (`onMouseEnter`) / `onTouchStart` preloading.
- **Fast Data Handling (`lib/hooks.js`):** `useDebounce`, `usePagination` (`PaginationBar`), and `O(1)` `useMemo` `Map`/`Set` lookups in `Leads` and `Billing`.
- **Resizable Sidebar, Escape-to-Close & UI Sounds:** Drag-resizable collapsible sidebar (`72px–340px`) with tooltips, global `Esc` closing for modals/dropdowns, and Web Audio/MP3 feedback sounds.

---

## Tech Stack

- **Frontend:** Next.js 14 (App Router), React 18, custom CSS (`app/template.css`, `app/crm.css`)
- **Backend & DB:** Next.js Route Handlers (`app/api/**`), Prisma ORM (`^6.19.0`), MongoDB Atlas
- **Email & PDF / QR:** `nodemailer`, `jspdf`, `qrcode`
- **Auth:** `bcryptjs`, HMAC-signed `httpOnly` session cookie (`scl_session`)

---

## Quick Setup

1. **Install dependencies (Node 20+):**
   ```bash
   npm install
   ```
2. **Configure environment variables:**
   Copy `.env.example` to `.env` and fill in your credentials (never commit `.env`):
   ```bash
   cp .env.example .env
   ```
3. **Push Prisma schema & seed initial users/numbers:**
   ```bash
   npm run db:push
   npm run db:seed
   ```

   - Default seed logins: `admin@starchainlab.com` / `Admin@12345` and sales users with `Sales@12345` (change passwords after first login in **Team & Numbers**).
   - Set `SEED_DEMO="true"` if you want sample demo leads.
4. **Run development server:**
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.
5. **Run background worker (optional — for Callyzer/Drive/AI/Reminders):**
   ```bash
   node --env-file=.env scripts/worker.mjs
   ```

---

## Environment Variables (`.env`)

| Group               | Variables                                                                                                                                                             | Purpose                                                           |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| **Core**            | `DATABASE_URL`, `AUTH_SECRET`, `NEXT_PUBLIC_API_BASE`, `APP_URL`, `CRON_SECRET`, `ALLOWED_ORIGINS`                                                                    | MongoDB Atlas, session signing, API base, cron auth               |
| **Seed**            | `SEED_ADMIN_PASSWORD`, `SEED_SALES_PASSWORD`, `SEED_EMAIL_DOMAIN`, `SEED_DEMO`                                                                                        | Initial user seeding                                              |
| **Meta & WhatsApp** | `META_APP_SECRET`, `META_ACCESS_TOKEN`, `META_VERIFY_TOKEN`, `META_AD_ACCOUNT_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_PHONE_NUMBER_IDS`                        | WhatsApp Cloud API webhooks/messaging & Meta Ads insights         |
| **Google**          | `GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_SHEET_ID`, `GOOGLE_DRIVE_FOLDER_ID`                                                                                            | Google Sheets two-way sync & Drive call recording matching        |
| **Calls & AI**      | `CALLYZER_API_KEY`, `CALLYZER_BASE_URL`, `WHISPER_URL`, `WHISPER_TOKEN`, `WHISPER_MODEL`, `WHISPER_LANGUAGE`, `GEMINI_API_KEY`, `GEMINI_MODEL`                        | Call log sync, audio transcription, AI summaries & context search |
| **Email (SMTP)**    | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`                                                                                                       | Nodemailer Estimate/Invoice PDF emails                            |
| **UPI & Auto-Sync** | `NEXT_PUBLIC_UPI_ID`, `NEXT_PUBLIC_UPI_NAME`, `BANK_IMAP_HOST`, `BANK_IMAP_PORT`, `BANK_IMAP_USER`, `BANK_IMAP_PASS`, `UPI_WEBHOOK_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | UPI QR details, Gmail IMAP bank-alert auto-sync, payment webhooks |

---

## API Routes Overview

- **Auth & State:** `/api/auth/login`, `/api/auth/logout`, `/api/auth/me`, `/api/state`, `/api/health`
- **Leads & Pipeline:** `/api/leads`, `/api/leads/[id]`, `/api/leads/[id]/stage`, `/api/activities`, `/api/followups`, `/api/search`
- **Billing & Payments:** `/api/documents`, `/api/documents/[id]`, `/api/documents/[id]/invoice`, `/api/documents/[id]/qr`, `/api/documents/[id]/send`, `/api/payments`, `/api/payments/confirm`, `/api/payments/sync-mail`, `/api/payments/webhook`
- **Calls, WhatsApp & Ads:** `/api/calls`, `/api/calls/[id]`, `/api/wa/chats`, `/api/wa/chats/[leadId]`, `/api/wa/send`, `/api/ad-report`, `/api/webhooks/whatsapp`, `/api/webhooks/callyzer`
- **Admin, Sync & Alerts:** `/api/dashboard`, `/api/notifications`, `/api/users`, `/api/users/[id]`, `/api/numbers`, `/api/numbers/[id]`, `/api/settings`, `/api/sync`, `/api/integrations`, `/api/integrations/test`, `/api/export/[type]`, `/api/cron`, `/api/admin/run`

---

## Project Structure

```text
├── app/
│   ├── api/            # Next.js API route handlers
│   ├── pay/[id]/       # Public UPI payment & UTR confirmation page
│   ├── crm.css         # Custom styles, animations, skeleton shimmer
│   ├── template.css    # Base theme & icon styles
│   ├── layout.js       # Root layout
│   └── page.js         # Main SPA shell with code-split dynamic views
├── components/         # Modular UI components (Dashboard, Leads, Billing, etc.)
├── lib/
│   ├── server/         # Auth, DB, services, mail, bank-mail, Razorpay, Meta, Sheet, Ext
│   ├── hooks.js        # useDebounce, usePagination
│   ├── pdf.js          # jsPDF invoice/estimate generator & WhatsApp message builder
│   ├── preload.js      # Hover/touch-start chunk prefetcher
│   ├── sound.js        # UI & notification sound engine
│   ├── store.js        # Client state, offline sync queue & API wrapper
│   └── upi.js          # UPI URI, QR generator & bank SMS/alert parser
├── prisma/             # MongoDB Prisma schema & seed script
├── public/             # Logo & sound assets
├── scripts/            # Background cron worker & utilities
└── tests/              # Node built-in unit tests
```

---

## Scripts & Testing

- `npm run dev` — Start local development server
- `npm run build` — Generate Prisma client & build production bundle
- `npm run start` — Start production server
- `npm run db:push` — Push Prisma schema & indexes to MongoDB
- `npm run db:seed` — Seed initial admin/sales users & numbers
- `npm test` — Run unit tests (`tests/whatsapp.test.mjs`, `tests/calls.test.mjs`, `tests/meta-sheet.test.mjs`)
- `npm run calling` — Start the isolated WhatsApp Voice Calling service (`server/calling-service.mjs`)

---

## WhatsApp Voice Calling (`baileys-caller`)

WhatsApp Voice Calling runs as an **isolated Node.js service** (`server/calling-service.mjs`) with its own Baileys linked-device session (`./data/calling-auth`), completely separate from WAHA messaging.

1. **Run the calling service alongside Next.js:**
   ```bash
   npm run calling
   ```
2. **Environment variables** (see `.env.example`):
   - `CALLING_SERVICE_PORT` (default `8090`), `CALLING_SERVICE_URL` (`http://127.0.0.1:8090`), `CALLING_PUBLIC_WS_URL` (`ws://localhost:8090/ws/calling`), `CALLING_SERVICE_SECRET`
   - `CALLING_AUTH_DIR` (`./data/calling-auth`), `CALLING_RECORDINGS_DIR` (`./data/calling-recordings`)
   - `CALLING_RATE_LIMIT_PER_MIN` (`5`), `CALLING_SAME_NUMBER_COOLDOWN_MS` (`60000`)
   - `CALLING_CONSENT_ENABLED` (`true`), `CALLING_CONSENT_TEXT` (`"This call may be recorded for quality purposes."`)
   - Google Drive uploads reuse `GOOGLE_DRIVE_FOLDER_ID`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, and `GOOGLE_OAUTH_REFRESH_TOKEN`, saving stereo MP3s to `/Lead Call Recordings/YYYY-MM/`.
3. **Link & Call:**
   - Ensure WAHA is connected first, then open **WhatsApp Web → Settings (gear icon) → Calling setup**, click **Connect Calling**, and scan the second QR with a **dedicated calling WhatsApp number** (unofficial VoIP carries ban risk).
   - Once status shows **Calling live**, use **WA Call** on leads or in WhatsApp Web.


---

## Stage Ageing, Stuck Deals Alert & Revenue Forecast

### Formulas (`Asia/Kolkata` IST, integer INR)
- **Stage Ageing (`r = days_in_stage / sla_days`)**:
  - `r < 0.75` → `Healthy`
  - `0.75 ≤ r ≤ 1` → `Warning`
  - `1 < r ≤ 2` → `Stuck`
  - `r > 2` → `Critical`
  - `priority = amount × stage_probability × min(r, 3)`
- **Adjusted Forecast Probability**:
  - `p = stage_probability × age_factor × activity_factor × slip_factor`
  - `age_factor`: `1.0` (`r ≤ 1`), `0.75` (`1 < r ≤ 2`), `0.5` (`r > 2`)
  - `activity_factor`: `0.8` if last activity > 14 days ago or missing, else `1.0`
  - `slip_factor`: `max(0.6, 1 - 0.1 × close_date_push_count)`
- **Monthly Metrics (`M`)**:
  - `Won`: sum of won deals with `closed_at` in `M`
  - `Pipeline`: `Won` + open deals with `expected_close_date` in `M` (`>= today`)
  - `Expected`: `Won` + `sum(amount × p)`
  - `Commit`: `Won` + open deals with `p ≥ 0.70`
  - `Best case`: `Won` + open deals with `p ≥ 0.25`
  - Open deals with `expected_close_date < today` are marked **Overdue** and excluded from the forecast.

### Settings & APIs
- `GET /api/pipeline/ageing?owner=&stage=&status=&sort=priority`
- `GET /api/pipeline/forecast?month=YYYY-MM&owner=`
- `GET /api/pipeline/forecast/trend?month=YYYY-MM`
- `POST /api/deals/:id/snooze` (`{ until, reason }`)
- `GET|PUT /api/settings/stages` (admin-only stage probabilities, SLA days, next-action rules, monthly targets, and Bayesian calibration suggestions when `n ≥ 30` closed deals).

### Scheduled Jobs (`/api/cron`)
- **Immediate Critical Alert**: creates one `DealAlert` + in-app `Notification` per `(dealId, stageEntryId)` when `r > 2` (respects snoozes; stage change clears snooze).
- **Daily `09:00 IST`**: idempotent owner digest of Stuck & Critical deals (Notification + Email).
- **Monday `09:00 IST`**: team summary for admins.
- **Daily `23:55 IST`**: idempotent `ForecastSnapshot` saved for monthly trend charts.

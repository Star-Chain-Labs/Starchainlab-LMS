# StarChain LMS — DevOps Deployment Guide (Single VPS)

Deploy the entire stack (**Next.js CRM + WhatsApp Calling + WAHA**) on a single Ubuntu VPS (2 GB+ RAM recommended).

---

## 1. Prerequisites
- Ubuntu 22.04 / 24.04 VPS (2+ GB RAM, 20+ GB disk)
- Domain pointed to VPS IP (e.g., `crm.yourdomain.com`)
- Docker + Docker Compose plugin installed, plus Nginx + Certbot for HTTPS

---

## 2. Clone & Configure `.env`
```bash
git clone https://github.com/Star-Chain-Labs/Starchainlab-LMS.git
cd Starchainlab-LMS
cp .env.example .env
```

Set these production values in `.env`:
- `APP_URL="https://crm.yourdomain.com"`
- `ALLOWED_ORIGINS="https://crm.yourdomain.com"`
- `CALLING_PUBLIC_WS_URL="wss://crm.yourdomain.com/ws/calling"`
- `WHATSAPP_SESSIONS_MONGO_URL="mongodb+srv://..."` *(separate MongoDB cluster/DB for WAHA sessions)*
- `WAHA_API_KEY="<strong-random-key>"`
- Plus your `DATABASE_URL`, `AUTH_SECRET`, `CRON_SECRET`, `SARVAM_API_KEY`, `GEMINI_API_KEY`, Google OAuth/Drive, Meta, etc.

*(Note: `docker-compose.yml` automatically sets `WAHA_URL=http://waha:3000`, `CALLING_SERVICE_URL=http://calling:8090`, and `AUTO_TASKS=true` for internal container networking.)*

---

## 3. Start All Services (One Command)
```bash
docker compose up -d --build
```

Verify containers & health endpoints:
```bash
docker compose ps
curl -fsS http://127.0.0.1:3000/api/health
curl -fsS http://127.0.0.1:8090/health
curl -fsS http://127.0.0.1:3001/ping
```

---

## 4. Nginx + SSL (Single Public URL)
```bash
sudo cp deploy/nginx.conf /etc/nginx/sites-available/starchain-crm
# Replace your-domain.com in /etc/nginx/sites-available/starchain-crm
sudo ln -s /etc/nginx/sites-available/starchain-crm /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d crm.yourdomain.com
```

---

## 5. Alternative: PM2 (Without Docker for CRM & Calling)
If running Node.js directly on the host (Node 20+):
```bash
npm ci
npx prisma generate
npm run build
pm2 start ecosystem.config.cjs
pm2 save && pm2 startup
```
*(Run WAHA separately via Docker on port `3001`, and set `WAHA_URL=http://127.0.0.1:3001`, `CALLING_SERVICE_URL=http://127.0.0.1:8090` in `.env`.)*

---

## 6. Post-Deploy Checklist
1. Open `https://crm.yourdomain.com/whatsapp-web` → Scan **WAHA QR** + **Calling QR** (both persist across restarts via `WHATSAPP_SESSIONS_MONGO_URL` and `./data/calling-auth`).
2. Open `https://crm.yourdomain.com/gmail` → Connect Google account (enables Gmail, Google Calendar follow-up reminders, and Google Drive call recording uploads).
3. *(Optional)* Add external 1-minute cron to `https://crm.yourdomain.com/api/cron` and `https://crm.yourdomain.com/api/wa-web/tick` with header `Authorization: Bearer <CRON_SECRET>`.

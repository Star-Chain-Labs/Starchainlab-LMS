# Deploy guide (Antigravity agent ke liye): GitHub + Render (free) + Vercel

## Rules (hamesha)
- App code, UI, database schema mat badlo. Sirf deploy karo. Error aaye to pehle user ko batao, fix poochh kar karo.
- `.env` file ko edit, commit ya print mat karo. Koi secret chat, log ya repo me mat likho.
- Vercel ke purane environment variables delete/overwrite mat karo; sirf naye jodo.
- Koi paid plan, card ya billing action mat karo. Kuch delete karna ho to pehle poochho.
- `prisma db push`, seed, ya database reset mat chalao (is feature me schema nahi badla).

## 1. Pehle check
1. `npm ci`, `npm test`, `npm run build`. Build fail ho to ruk kar error batao.
2. `git ls-files .env` khaali hona chahiye. `git status` user ko dikhao. `scripts/purge-personal-calls.mjs` me pehle se ek uncommitted change hai: use commit karne se pehle poochho.

## 2. GitHub
1. Nayi branch `whatsapp-web` banao, changes commit karke push karo.
2. User se poochh kar hi `main` me merge karo (merge se Vercel production deploy ho sakta hai).

## 3. MongoDB Atlas (WhatsApp login ke liye)
- CRM wale cluster se ALAG ek naya free cluster (naye Atlas project me) banao, taaki WhatsApp data CRM ka storage na bhare.
- Ek DB user banao (strong password). Network access me Render ke outbound IP ranges jodo (Render service > Connect > Outbound).
- Connection string sirf Render env me daalo.

## 4. Render
1. Pehle dekho ki workspace me aur kaunse free web services hain. 750 free hours/month sabme bante hain; ek service 24x7 lagbhag poore use kar leti hai. Doosri free service ho to user ko batao aur aage badhne se pehle poochho.
2. New > Blueprint, ye repo (`render.yaml`).
3. `WHATSAPP_SESSIONS_MONGO_URL` = step 3 wali string.
4. Deploy ke baad note karo: service URL aur generated `WAHA_API_KEY`.
5. Check: `<service URL>/ping` jawab de.

## 5. Vercel
1. Jodo (Production): `WAHA_URL` = Render URL, `WAHA_API_KEY` = Render wali key.
2. Check (sirf naam, value print nahi): `APP_URL` (https Vercel URL), `CRON_SECRET`, `AUTH_SECRET`, `DATABASE_URL`, `SARVAM_API_KEY`, `GOOGLE_SHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_JSON`. Jo missing ho user ko batao.
3. `APP_URL` galat/localhost ho to badalne se pehle user se poochho.
4. Redeploy karo.

## 6. Har minute ka tick (cron-job.org, free)
User se account/login karwao, phir ek job banao:
- URL: `<APP_URL>/api/wa-web/tick`
- Schedule: har 1 minute
- Header: `Authorization: Bearer <CRON_SECRET>`

Ye Render server ko jagaye bhi rakhta hai. GitHub Actions har minute ke liye use mat karo. `.github/workflows/cron.yml` ko mat chhedo.

## 7. Test (user ke saath)
1. Tick URL bina header ke 401 de; header ke saath 200.
2. CRM login > WhatsApp Web > Show QR code > ek TEST number se scan.
3. AI switch chalu karo. Apne doosre number ki ek test lead banao (khud ko assign). 1-2 minute me greeting aaye, reply par jawab aaye.
4. Render service manual restart karo: bina dobara QR ke connected rehna chahiye.
5. Leads > Import > Google Sheet se 2 test rows.

## Free plan ki limits
- Render free kabhi bhi restart ho sakta hai; us dauran aaye messages par AI jawab chhoot sakta hai.
- 512 MB RAM: zyada users jude to server crash ho sakta hai. 1-2 users se shuru karo.
- WAHA ka MongoDB storage "deprecated" hai. Paid lene par: `plan: starter`, `/app/.sessions` par disk, aur Mongo variable hata do (QR dobara scan hoga).

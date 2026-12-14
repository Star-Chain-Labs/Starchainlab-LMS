// Apne server par chalao:  node --env-file=.env scripts/worker.mjs   (ya pm2 se)
// Har minute /api/cron bulata hai: Callyzer sync, Drive match, Whisper+Gemini queue, reminders.
const base = (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, ''), s = process.env.CRON_SECRET;
if (!s) { console.error('CRON_SECRET .env me daalo'); process.exit(1); }
const tick = async () => { try { const r = await fetch(base + '/api/cron', { headers: { Authorization: 'Bearer ' + s } }); console.log(new Date().toISOString(), r.status, JSON.stringify(await r.json()).slice(0, 300)); } catch (e) { console.error('worker error:', e.message); } };
let sb = false;
const sheetTick = async () => { if (sb) return; sb = true; try { const r = await fetch(base + '/api/cron?task=auto-sheet', { headers: { Authorization: 'Bearer ' + s } }); const j = await r.json().catch(() => ({})); if (!j?.['auto-sheet']?.skipped) console.log(new Date().toISOString(), 'sheet', r.status, JSON.stringify(j).slice(0, 200)); } catch (e) { console.error('sheet worker error:', e.message); } finally { sb = false; } };
await tick(); setInterval(tick, 60000); setInterval(sheetTick, 5000);

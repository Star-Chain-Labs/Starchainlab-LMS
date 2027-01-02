// Ek hi command: npm run dev = CRM + calling service + har minute ke auto kaam
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import 'dotenv/config';

const win = process.platform === 'win32';
const run = (cmd, args) => spawn(cmd, args, { stdio: 'inherit', shell: win });
let stopping = false, calling, fails = 0;

const startCalling = () => {
  const t = Date.now();
  calling = run('node', ['server/calling-service.mjs']);
  calling.on('exit', () => {
    fails = Date.now() - t > 60000 ? 1 : fails + 1;
    if (!stopping && fails <= 5) setTimeout(startCalling, 3000 * fails);
  });
};
startCalling();
// AI ki awaaz wali service; iske bina call connect hoti hai par AI chup rehta hai
let voice;
if (process.env.VOICE_AUTO !== 'false') {
  const venv = win ? '.venv-voice\\Scripts\\python.exe' : '.venv-voice/bin/python';
  voice = run(process.env.PYTHON || (existsSync(venv) ? venv : win ? 'python' : 'python3'), ['server/voice_service.py']);
  voice.on('exit', code => { if (!stopping && code) console.log(`[voice] service band ho gayi (code ${code}). npm i dobara chalayein`); });
}
const next = run('npx', ['next', 'dev', '-H', '0.0.0.0']);

// AUTO_TASKS=false se band kar sakte ho (jab live server par cron pehle se chal raha ho)
const secret = (process.env.CRON_SECRET || '').trim();
const base = 'http://localhost:' + (process.env.PORT || 3000);
const busy = new Set();
const hit = async path => {
  if (busy.has(path)) return;
  busy.add(path);
  try {
    const r = await fetch(base + path, { headers: { Authorization: 'Bearer ' + secret }, signal: AbortSignal.timeout(300000) });
    if (!r.ok) console.log(`[auto] ${path} -> ${r.status}`);
  } catch {} finally { busy.delete(path); }
};
if (secret && process.env.AUTO_TASKS !== 'false') {
  const tick = () => { hit('/api/wa-web/tick'); hit('/api/cron'); };
  setTimeout(tick, 15000);
  setInterval(tick, 60000);
}

const stop = code => {
  stopping = true;
  for (const p of [calling, voice, next]) try { p.kill('SIGTERM'); } catch {}
  setTimeout(() => process.exit(code), 1200);
};
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
next.on('exit', code => stop(code ?? 0));

// `npm i` ke saath AI voice service ke Python packages apne aap .venv-voice me lagte hain.
// Yahan fail hone se npm install kabhi fail nahi hota. Band karne ke liye: SKIP_VOICE_SETUP=1
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const e = process.env;
if (e.SKIP_VOICE_SETUP || e.CI || e.VERCEL || e.CF_PAGES || e.WORKERS_CI || e.RENDER) process.exit(0);

const win = process.platform === 'win32';
const req = 'server/requirements-voice.txt';
const py = win ? '.venv-voice/Scripts/python.exe' : '.venv-voice/bin/python';
const done = '.venv-voice/.installed';
const run = (cmd, args) => spawnSync(cmd, args, { stdio: 'inherit' }).status === 0;
const works = (cmd, args) => spawnSync(cmd, [...args, '-c', 'import sys; sys.exit(0 if (3,9) <= sys.version_info < (3,14) else 1)']).status === 0;
const want = readFileSync(req, 'utf8');
if (existsSync(done) && readFileSync(done, 'utf8') === want) process.exit(0);

if (!existsSync(py)) {
  const found = (win ? [['py', ['-3.12']], ['py', ['-3.11']], ['py', ['-3.13']], ['python', []]] : [['python3', []], ['python', []]])
    .find(([c, a]) => works(c, a));
  if (!found || !run(found[0], [...found[1], '-m', 'venv', '.venv-voice'])) {
    console.warn('\n[voice] Python 3.9-3.13 nahi mila. Python 3.12 install karke `npm i` dobara chalayein, ya docker use karein.\n');
    process.exit(0);
  }
}
console.log('[voice] AI voice packages install ho rahe hain (pehli baar kuch minute lagte hain)...');
// Linux par PyPI ka torch kai GB ka GPU build hota hai; CPU build kaafi hai
if (process.platform === 'linux') run(py, ['-m', 'pip', 'install', 'torch', '--index-url', 'https://download.pytorch.org/whl/cpu']);
if (run(py, ['-m', 'pip', 'install', '-r', req])) writeFileSync(done, want);
else console.warn('\n[voice] Python packages install nahi hue; AI call me awaaz nahi aayegi. Upar ka error dekhein aur `npm i` dobara chalayein.\n');

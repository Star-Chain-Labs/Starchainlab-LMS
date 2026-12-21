import { spawn } from 'node:child_process';

const procs = [];
const start = (cmd, args) => {
  const p = spawn(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' });
  procs.push(p);
  return p;
};

start('node', ['server/calling-service.mjs']);
const nextProc = start('npx', ['next', 'dev', '-H', '0.0.0.0']);

const stopAll = () => {
  for (const p of procs) {
    try { p.kill('SIGTERM'); } catch {}
  }
  process.exit(0);
};
process.on('SIGINT', stopAll);
process.on('SIGTERM', stopAll);
nextProc.on('exit', code => {
  for (const p of procs) {
    if (p !== nextProc) try { p.kill('SIGTERM'); } catch {}
  }
  process.exit(code ?? 0);
});

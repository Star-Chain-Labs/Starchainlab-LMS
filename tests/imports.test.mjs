import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name.startsWith('.') || ent.name === 'node_modules') continue;
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else if (/\.(js|jsx|mjs)$/.test(ent.name)) out.push(p);
  }
  return out;
}

function getExports(src) {
  const ex = new Set();
  for (const m of src.matchAll(/export\s+(?:async\s+)?function\s+([A-Za-z0-9_$]+)/g)) ex.add(m[1]);
  for (const m of src.matchAll(/export\s+(?:const|let|var|class)\s+([A-Za-z0-9_$]+)/g)) ex.add(m[1]);
  for (const m of src.matchAll(/export\s*\{([^}]+)\}/g)) {
    for (const part of m[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/).pop()?.trim();
      if (name) ex.add(name);
    }
  }
  return ex;
}

test('all relative named imports exist in target modules', () => {
  const root = process.cwd();
  const files = [...walk(path.join(root, 'components')), ...walk(path.join(root, 'app')), ...walk(path.join(root, 'lib'))];
  const exportCache = new Map();
  const errors = [];

  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"](\.[^'"]+|@\/[^'"]+)['"]/g)) {
      const spec = m[2];
      const base = spec.startsWith('@/')
        ? path.join(root, spec.slice(2))
        : path.resolve(path.dirname(file), spec);
      const candidates = [base, `${base}.js`, `${base}.jsx`, `${base}.mjs`, path.join(base, 'index.js')];
      const target = candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile());
      if (!target) continue;

      if (!exportCache.has(target)) exportCache.set(target, getExports(fs.readFileSync(target, 'utf8')));
      const exportsSet = exportCache.get(target);
      for (const raw of m[1].split(',')) {
        const orig = raw.trim().split(/\s+as\s+/)[0]?.trim();
        if (orig && !exportsSet.has(orig)) {
          errors.push(`${path.relative(root, file)} imports missing "${orig}" from ${spec}`);
        }
      }
    }
  }
  assert.deepEqual(errors, []);
});

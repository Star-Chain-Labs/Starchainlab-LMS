const REDIS_URL = () => (process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
const REDIS_TOKEN = () => (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
const VECTOR_URL = () => (process.env.UPSTASH_VECTOR_REST_URL || '').replace(/\/+$/, '');
const VECTOR_TOKEN = () => (process.env.UPSTASH_VECTOR_REST_TOKEN || '').trim();
const QSTASH_URL = () => (process.env.QSTASH_URL || '').replace(/\/+$/, '');
const QSTASH_TOKEN = () => (process.env.QSTASH_TOKEN || '').trim();

async function redisCmd(args) {
  const url = REDIS_URL();
  const token = REDIS_TOKEN();
  if (!url || !token) return null;
  const r = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!r.ok) return null;
  const j = await r.json().catch(() => null);
  return j?.result ?? null;
}

export async function redisGet(key) {
  const raw = await redisCmd(['GET', key]);
  if (raw == null) return null;
  try { return JSON.parse(raw); } catch { return raw; }
}

export async function redisSet(key, value, ttlSec = 0) {
  const str = typeof value === 'string' ? value : JSON.stringify(value);
  if (ttlSec > 0) return redisCmd(['SET', key, str, 'EX', String(ttlSec)]);
  return redisCmd(['SET', key, str]);
}

export async function redisSetNx(key, value, ttlSec = 60) {
  const str = typeof value === 'string' ? value : JSON.stringify(value);
  return redisCmd(['SET', key, str, 'NX', 'EX', String(ttlSec)]);
}

export async function redisIncr(key, ttlSec = 0) {
  const n = await redisCmd(['INCR', key]);
  if (ttlSec > 0 && Number(n) === 1) await redisCmd(['EXPIRE', key, String(ttlSec)]);
  return Number(n || 0);
}

export async function redisDel(key) {
  return redisCmd(['DEL', key]);
}

export async function vectorUpsertData({ id, data, metadata = {}, namespace = '' }) {
  const url = VECTOR_URL();
  const token = VECTOR_TOKEN();
  if (!url || !token || !id || !data) return null;
  const path = namespace ? `/upsert-data/${encodeURIComponent(namespace)}` : '/upsert-data';
  const r = await fetch(`${url}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([{ id: String(id), data: String(data), metadata }]),
  });
  return r.ok ? r.json().catch(() => ({ ok: true })) : null;
}

export async function vectorQueryData({ data, filter = '', topK = 5, namespace = '' }) {
  const url = VECTOR_URL();
  const token = VECTOR_TOKEN();
  if (!url || !token || !data) return [];
  const path = namespace ? `/query-data/${encodeURIComponent(namespace)}` : '/query-data';
  const body = { data: String(data), topK, includeMetadata: true, includeData: true };
  if (filter) body.filter = filter;
  const r = await fetch(`${url}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) return [];
  const j = await r.json().catch(() => null);
  return Array.isArray(j?.result) ? j.result : [];
}

export async function vectorDeleteByPrefix(prefix, namespace = '') {
  const url = VECTOR_URL();
  const token = VECTOR_TOKEN();
  if (!url || !token || !prefix) return null;
  const path = namespace ? `/delete/${encodeURIComponent(namespace)}` : '/delete';
  const r = await fetch(`${url}${path}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefix: String(prefix) }),
  });
  return r.ok ? r.json().catch(() => ({ ok: true })) : null;
}

export async function qstashPublish(targetUrl, body = {}, delaySec = 0) {
  const url = QSTASH_URL();
  const token = QSTASH_TOKEN();
  if (!url || !token || !targetUrl) return null;
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
  if (delaySec > 0) headers['Upstash-Delay'] = `${Math.round(delaySec)}s`;
  const r = await fetch(`${url}/v2/publish/${targetUrl}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  return r.ok ? r.json().catch(() => ({ ok: true })) : null;
}

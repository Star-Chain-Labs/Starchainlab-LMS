import 'dotenv/config';
import assert from 'node:assert';
import { performance } from 'node:perf_hooks';

const VECTOR_URL = process.env.UPSTASH_VECTOR_REST_URL.replace(/\/+$/, '');
const VECTOR_TOKEN = process.env.UPSTASH_VECTOR_REST_TOKEN;

async function vecPost(path, body) {
  const r = await fetch(`${VECTOR_URL}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${VECTOR_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return r.json();
}

async function main() {
  const idA = `mem_test_A_${Date.now()}`;
  const factA = 'Client Rahul prefers afternoon calls after 4 PM IST and wants MLM CRM with billing.';

  // 1. Upsert fact for Client A
  await vecPost('/upsert-data', [
    { id: idA, data: factA, metadata: { client_id: 'test_client_A', source: 'chat' } },
  ]);

  // Brief wait for vector index consistency
  await new Promise(r => setTimeout(r, 1200));

  // 2. Cross-client leak test: query as Client B -> MUST return 0 matches!
  const leakRes = await vecPost('/query-data', {
    data: 'Rahul afternoon calls MLM CRM',
    filter: "client_id = 'test_client_B'",
    topK: 5,
    includeMetadata: true,
    includeData: true,
  });
  assert.strictEqual((leakRes.result || []).length, 0, 'Cross-client leak detected!');

  // 3. Same-client retrieval test + latency check
  const t0 = performance.now();
  const hitRes = await vecPost('/query-data', {
    data: 'when should I call Rahul?',
    filter: "client_id = 'test_client_A'",
    topK: 5,
    includeMetadata: true,
    includeData: true,
  });
  const queryMs = performance.now() - t0;
  assert((hitRes.result || []).length >= 1, 'Fact from chat must be retrieved for Client A');

  // 4. Deletion test ("delete my data")
  await fetch(`${VECTOR_URL}/delete`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${VECTOR_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([idA]),
  });
  await new Promise(r => setTimeout(r, 800));
  const afterDel = await vecPost('/query-data', {
    data: 'Rahul afternoon calls',
    filter: "client_id = 'test_client_A'",
    topK: 5,
  });
  assert.strictEqual((afterDel.result || []).length, 0, 'Deleted data must not remain');

  console.log(JSON.stringify({
    ok: true,
    crossClientLeakCount: 0,
    clientARetrieved: true,
    vectorQueryMs: Number(queryMs.toFixed(1)),
    deletedCleanly: true,
  }, null, 2));
}

main().catch(e => { console.error(e); process.exit(1); });

import 'dotenv/config';
import { performance } from 'node:perf_hooks';

const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL.replace(/\/+$/, '');
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;

async function redisCmd(args) {
  const r = await fetch(REDIS_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  return (await r.json()).result;
}

async function main() {
  const testPhone = '8419073041';

  // Clean previous test keys in Redis
  await redisCmd(['DEL', `ai_call:missed:${testPhone}`, `ai_call:missed_triggered:${testPhone}`, `ai_call:ctx:${testPhone}`]);

  // 1. Test 5 missed calls in 1 minute -> only 1 trigger!
  const triggers = [];
  for (let i = 1; i <= 5; i++) {
    const count = await redisCmd(['INCR', `ai_call:missed:${testPhone}`]);
    if (count === 1) await redisCmd(['EXPIRE', `ai_call:missed:${testPhone}`, '2700']);
    let triggered = false;
    if (count >= 3) {
      const lock = await redisCmd(['SET', `ai_call:missed_triggered:${testPhone}`, '1', 'NX', 'EX', '2700']);
      triggered = lock === 'OK';
    }
    triggers.push({ attempt: i, count, triggered });
  }

  // Clean test keys after test
  await redisCmd(['DEL', `ai_call:missed:${testPhone}`, `ai_call:missed_triggered:${testPhone}`]);

  // 2. Measure Redis Context Cache round-trip latency
  const sampleCtx = { lead: { phone: testPhone, name: 'Test Client' }, builtAt: Date.now() };
  await redisCmd(['SET', `ai_call:ctx:${testPhone}`, JSON.stringify(sampleCtx), 'EX', '60']);
  const t0 = performance.now();
  const got = await redisCmd(['GET', `ai_call:ctx:${testPhone}`]);
  const cacheLookupMs = performance.now() - t0;
  await redisCmd(['DEL', `ai_call:ctx:${testPhone}`]);

  const triggeredCount = triggers.filter(t => t.triggered).length;
  const report = {
    missedCall5Attempts: triggers,
    exactlyOneCallbackTriggered: triggeredCount === 1 && triggers[2].triggered === true,
    redisContextLookupMs: Number(cacheLookupMs.toFixed(2)),
    redisContextParsedOk: JSON.parse(got)?.lead?.phone === testPhone,
    pass: triggeredCount === 1 && triggers[2].triggered === true && JSON.parse(got)?.lead?.phone === testPhone,
  };
  console.log(JSON.stringify(report, null, 2));
  if (!report.pass) process.exit(1);
}

main().catch(e => { console.error(e); process.exit(1); });

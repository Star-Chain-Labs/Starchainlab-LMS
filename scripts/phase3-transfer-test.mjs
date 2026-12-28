import assert from 'node:assert';
import { buildEscalationBrief, createMixMinusBridge } from '../lib/server/warm-transfer-core.mjs';

// 1. Brief formatting (<15s spoken)
const brief = buildEscalationBrief({
  lead: { id: 'lead_1', name: 'Rahul', phone: '8419073041' },
  need: 'MLM CRM',
  budget: '25000',
  question: 'Discount chahiye',
  mood: 'interested',
});
assert(brief.includes('Rahul') && brief.includes('8419073041') && brief.includes('Discount chahiye'));
assert(brief.split(/\s+/).length <= 45, 'Brief must be under 15s spoken');

// 2. Mix-minus bridge isolation test (Leg A never hears Leg A, Leg B never hears Leg B)
const heardByA = [];
const heardByB = [];
const bridge = createMixMinusBridge({
  sendToLegA: buf => heardByA.push(buf.toString()),
  sendToLegB: buf => heardByB.push(buf.toString()),
});
bridge.onAudioFromA(Buffer.from('client_voice'));
bridge.onAudioFromB(Buffer.from('admin_voice'));
assert.deepStrictEqual(heardByA, ['admin_voice']);
assert.deepStrictEqual(heardByB, ['client_voice']);

// 3. Dropped leg recovery state
bridge.drop('leg_b');
bridge.onAudioFromA(Buffer.from('after_drop'));
assert.strictEqual(heardByB.length, 1, 'No audio forwarded after leg drop');
assert.deepStrictEqual(bridge.status(), { active: false, droppedLeg: 'leg_b' });

console.log(JSON.stringify({ ok: true, briefWords: brief.split(/\s+/).length, mixMinusIsolated: true, dropHandled: true }, null, 2));

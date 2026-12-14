import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { verifySig, parsePayload } from '../lib/server/wa-parse.js';
const sig = (raw, s) => 'sha256=' + crypto.createHmac('sha256', s).update(raw).digest('hex');
test('signature: sahi/galat/missing', () => {
  const raw = '{"a":1}';
  assert.equal(verifySig(raw, sig(raw, 'sec'), 'sec'), true);
  assert.equal(verifySig(raw, sig(raw, 'bad'), 'sec'), false);
  assert.equal(verifySig(raw, undefined, 'sec'), false);
  assert.equal(verifySig(raw, 'sha256=abc', 'sec'), false);
  assert.equal(verifySig(raw, sig(raw, 'sec'), ''), false);
});
const msgPayload = { entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'P1' }, contacts: [{ wa_id: '919826011111', profile: { name: 'Ravi' } }],
  messages: [{ id: 'wamid.1', from: '919826011111', timestamp: '1760000000', type: 'text', text: { body: 'Rate?' }, referral: { source_id: 'AD99', source_type: 'ad', headline: 'Offer' } }, { id: 'wamid.2', from: '919826011111', type: 'image', image: { caption: 'photo' } }],
  statuses: [{ id: 'wamid.9', status: 'read' }] } }] }] };
test('messages + referral ad id + status', () => {
  const r = parsePayload(msgPayload);
  assert.equal(r.events.length, 2); assert.equal(r.events[0].ad.adId, 'AD99'); assert.equal(r.events[0].name, 'Ravi');
  assert.equal(r.events[0].direction, 'in'); assert.equal(r.events[1].body, '[image] photo'); assert.equal(r.events[1].ad, null);
  assert.deepEqual(r.statuses, [{ id: 'wamid.9', status: 'read' }]);
});
test('smb_message_echoes => out, echo, customer = to', () => {
  const r = parsePayload({ entry: [{ changes: [{ field: 'smb_message_echoes', value: { metadata: { phone_number_id: 'P1' }, message_echoes: [{ id: 'wamid.E', from: '911', to: '919826022222', timestamp: '1760000001', type: 'text', text: { body: 'Hello' } }] } }] }] });
  assert.equal(r.events.length, 1); assert.equal(r.events[0].direction, 'out'); assert.equal(r.events[0].echo, true); assert.equal(r.events[0].wa, '919826022222');
});
test('kharab/khaali payload crash nahi karta', () => {
  assert.deepEqual(parsePayload(null), { events: [], statuses: [] });
  assert.deepEqual(parsePayload({ entry: [{ changes: [{ field: 'other', value: {} }] }] }), { events: [], statuses: [] });
});

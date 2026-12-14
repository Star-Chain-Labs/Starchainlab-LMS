import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mapCallRow, rowsOf, parseFile, matchRecording, buildJwt, summaryPrompt } from '../lib/server/cz-parse.js';
test('callyzer row -> call (IST time, last10, recording http only)', () => {
  const m = mapCallRow({ id: 'X1', client_number: '9826011111', client_country_code: '91', duration: 125, call_type: 'Outgoing', call_date: '2026-12-08', call_time: '10:15:30', note: 'n', call_recording_url: 'https://media.callyzer/78.mp3' });
  assert.equal(m.clientNumber, '9826011111'); assert.equal(m.duration, 125); assert.equal(m.at.toISOString(), '2026-12-08T04:45:30.000Z'); assert.equal(m.recordingUrl, 'https://media.callyzer/78.mp3');
  assert.equal(mapCallRow({ id: 'X2', client_number: '9826011111', call_date: '2026-12-08', call_time: '10:15:30', call_recording_url: 'javascript:alert(1)' }).recordingUrl, '');
  assert.equal(mapCallRow({ id: 'X3', client_number: '123', call_date: '2026-12-08', call_time: '10:15:30' }), null);
  assert.equal(mapCallRow({ client_number: '9826011111' }), null);
});
test('rowsOf: array ya {call_logs}', () => { assert.equal(rowsOf({ result: [1, 2] }).length, 2); assert.equal(rowsOf({ result: { call_logs: [1] } }).length, 1); assert.equal(rowsOf(null).length, 0); });
test('drive file name parse + match (number + time)', () => {
  const a = parseFile('Call_+91 9826011111_20261208_101530.m4a'); assert.equal(a.phone, '9826011111');
  const b = parseFile('9826011111 2026-12-08 10-15-30.mp3'); assert.equal(b.phone, '9826011111'); assert.equal(b.at.toISOString(), '2026-12-08T04:45:30.000Z');
  const call = { clientNumber: '9826011111', at: new Date('2026-12-08T04:45:00Z'), duration: 120 };
  const files = [{ id: 'f1', name: '9826011111 2026-12-08 10-15-30.mp3' }, { id: 'f2', name: '9826099999 2026-12-08 10-15-30.mp3' }, { id: 'f3', name: '9826011111 2026-12-08 15-00-00.mp3' }];
  assert.equal(matchRecording(call, files).id, 'f1');
  assert.equal(matchRecording(call, files, new Set(['f1'])), null); // f3 bahut door
  assert.equal(matchRecording({ ...call, clientNumber: '9000000000' }, files), null);
});
test('service-account JWT sahi RS256 sign', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwt = buildJwt({ client_email: 'a@b.iam', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }, 'scope', 1000), [h, c, s] = jwt.split('.');
  assert.equal(crypto.createVerify('RSA-SHA256').update(h + '.' + c).verify(publicKey, s, 'base64url'), true);
  assert.equal(JSON.parse(Buffer.from(c, 'base64url')).exp, 4600);
});
test('summary prompt transcript trim', () => { assert.ok(summaryPrompt({ leadName: 'Ravi', transcript: 'x'.repeat(50000) }).length < 31000); });

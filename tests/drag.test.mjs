import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePhone91, createDragItem, findDuplicateLead } from '../lib/drag.js';
import { isTargetValid, resolveOrCreateLead } from '../lib/dnd-registry.js';

test('normalizePhone91 normalizes 10-digit and +91 numbers', () => {
  assert.deepEqual(normalizePhone91('98260 00001'), { phone10: '9826000001', formatted: '+91 98260 00001' });
  assert.deepEqual(normalizePhone91('+91-98260-00001'), { phone10: '9826000001', formatted: '+91 98260 00001' });
  assert.deepEqual(normalizePhone91('123'), { phone10: '', formatted: '' });
});

test('findDuplicateLead matches by id, normalized phone, or email', () => {
  const leads = [
    { id: 'l1', name: 'Asha', phone: '+91 98260 00001', email: 'asha@example.com' },
  ];
  assert.equal(findDuplicateLead(leads, createDragItem({ leadId: 'l1' }))?.id, 'l1');
  assert.equal(findDuplicateLead(leads, createDragItem({ phone: '9826000001' }))?.id, 'l1');
  assert.equal(findDuplicateLead(leads, createDragItem({ type: 'email', email: 'ASHA@example.com' }))?.id, 'l1');
  assert.equal(findDuplicateLead(leads, createDragItem({ phone: '9999999999' })), null);
});

test('resolveOrCreateLead prevents duplicate creation and creates when missing', () => {
  const leads = [{ id: 'l1', name: 'Asha', phone: '9826000001', email: '' }];
  let calls = 0;
  const addLead = (d) => { calls++; return { id: 'l2', ...d }; };
  const existing = resolveOrCreateLead(createDragItem({ phone: '+91 98260 00001', name: 'Asha' }), { leads, addLead });
  assert.equal(existing.created, false);
  assert.equal(existing.lead.id, 'l1');
  assert.equal(calls, 0);

  const created = resolveOrCreateLead(createDragItem({ phone: '9876543210', name: 'Ravi' }), { leads, addLead, nextDay: () => '2026-12-25' });
  assert.equal(created.created, true);
  assert.equal(created.lead.id, 'l2');
  assert.equal(calls, 1);
});

test('isTargetValid enforces target constraints', () => {
  const contact = createDragItem({ type: 'contact', phone: '9876543210', name: 'Ravi' });
  const lead = createDragItem({ type: 'lead', leadId: 'l1', phone: '9876543210', name: 'Ravi' });
  assert.equal(isTargetValid(contact, 'leads'), true);
  assert.equal(isTargetValid(contact, 'follow'), true);
  assert.equal(isTargetValid(contact, 'quotations'), true);
  assert.equal(isTargetValid(contact, 'trash'), false);
  assert.equal(isTargetValid(lead, 'trash'), true);
});

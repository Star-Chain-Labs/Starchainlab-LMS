import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePhone91, createDragItem, findDuplicateLead, extractPhoneFromText } from '../lib/drag.js';
import { isTargetValid, resolveOrCreateLead, suggestNextAction, DEFAULT_RECIPES } from '../lib/dnd-registry.js';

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

test('isTargetValid enforces target constraints and admin roles', () => {
  const contact = createDragItem({ type: 'contact', phone: '9876543210', name: 'Ravi' });
  const lead = createDragItem({ type: 'lead', leadId: 'l1', phone: '9876543210', name: 'Ravi' });
  assert.equal(isTargetValid(contact, 'leads', 'sales'), true);
  assert.equal(isTargetValid(contact, 'follow', 'sales'), true);
  assert.equal(isTargetValid(contact, 'quotations', 'sales'), true);
  assert.equal(isTargetValid(contact, 'dashboard', 'sales'), true);
  assert.equal(isTargetValid(contact, 'tree', 'sales'), true);
  assert.equal(isTargetValid(contact, 'users', 'sales'), false);
  assert.equal(isTargetValid(contact, 'users', 'admin'), true);
  assert.equal(isTargetValid(contact, 'adreport', 'sales'), false);
  assert.equal(isTargetValid(contact, 'integrations', 'admin'), true);
  assert.equal(isTargetValid(contact, 'trash', 'sales'), false);
  assert.equal(isTargetValid(lead, 'trash', 'sales'), true);
});

test('extractPhoneFromText detects 10-digit and +91 phone strings', () => {
  assert.equal(extractPhoneFromText('Call +91 98260 00001 today'), '9826000001');
  assert.equal(extractPhoneFromText('9876543210'), '9876543210');
  assert.equal(extractPhoneFromText('hello world'), '');
});

test('suggestNextAction recommends follow-up on Not Answered and quotations on price inquiry', () => {
  const lead = createDragItem({ type: 'lead', leadId: 'l1', phone: '9876543210', name: 'Ravi' });
  assert.equal(suggestNextAction(lead, [{ leadId: 'l1', text: 'WhatsApp Call (Not Answered)' }])?.targetId, 'follow');
  assert.equal(suggestNextAction(lead, [{ leadId: 'l1', text: 'Customer asked for quotation price' }])?.targetId, 'quotations');
  assert.equal(suggestNextAction(lead, [{ leadId: 'l1', text: 'Sent UPI QR for payment' }])?.targetId, 'billing');
  assert.equal(DEFAULT_RECIPES.length >= 3, true);
});

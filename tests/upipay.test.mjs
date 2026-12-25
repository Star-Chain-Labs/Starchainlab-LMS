import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { PhonePeV2Adapter } from 'upipay/phonepe-v2';
import {
  isUpiLinkToken,
  generateUpiLinkToken,
  rupeesToPaiseInt,
  getPublicBaseUrl,
  createAttemptAndOrder,
  verifyAndFinalizeAttempt,
  buildPublicLinkState,
} from '../lib/server/upipay.js';
import { checkRateLimit, resetRateLimits } from '../lib/server/rate-limit.js';

function createMockDb({ link, attempts = [] }) {
  const state = {
    link: { ...link },
    attempts: attempts.map((a) => ({ ...a })),
    courseAccesses: [],
    notifications: [],
  };

  const makeTx = () => ({
    upiPaymentAttempt: {
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const a of state.attempts) {
          if ((!where.id || a.id === where.id) && (!where.status || a.status === where.status)) {
            Object.assign(a, data);
            count++;
          }
        }
        return { count };
      },
      update: async ({ where, data }) => {
        const a = state.attempts.find((x) => x.id === where.id);
        if (!a) throw new Error('Attempt not found');
        Object.assign(a, data);
        return a;
      },
      findUnique: async ({ where }) => {
        const a = state.attempts.find((x) => x.id === where.id || x.orderId === where.orderId);
        return a ? { ...a, link: { ...state.link } } : null;
      },
    },
    upiPaymentLink: {
      updateMany: async ({ where, data }) => {
        if (state.link.id === where.id && (!where.status || state.link.status === where.status)) {
          Object.assign(state.link, data);
          return { count: 1 };
        }
        return { count: 0 };
      },
      update: async ({ where, data }) => {
        if (state.link.id !== where.id) throw new Error('Link not found');
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === 'object' && 'increment' in v) {
            state.link[k] = (state.link[k] || 0) + v.increment;
          } else {
            state.link[k] = v;
          }
        }
        return state.link;
      },
    },
    courseAccess: {
      create: async ({ data }) => {
        if (state.courseAccesses.some((c) => c.linkId === data.linkId)) {
          const err = new Error('Unique constraint failed');
          err.code = 'P2002';
          throw err;
        }
        const row = { id: 'ca_' + (state.courseAccesses.length + 1), ...data };
        state.courseAccesses.push(row);
        return row;
      },
    },
    user: {
      findMany: async () => [{ id: 'admin_1' }],
    },
    notification: {
      upsert: async ({ where, create }) => {
        if (!state.notifications.some((n) => n.key === where.key)) {
          state.notifications.push(create);
        }
      },
    },
  });

  const dbClient = {
    ...makeTx(),
    upiPaymentLink: {
      ...makeTx().upiPaymentLink,
      findUnique: async ({ where }) => {
        if (where.token && state.link.token === where.token) return { ...state.link };
        if (where.id && state.link.id === where.id) return { ...state.link };
        return null;
      },
    },
    upiPaymentAttempt: {
      ...makeTx().upiPaymentAttempt,
      create: async ({ data }) => {
        const row = {
          id: 'att_' + (state.attempts.length + 1),
          transactionId: '',
          providerState: '',
          receivedAmountPaise: null,
          amountMismatch: false,
          duplicatePayment: false,
          checkedAt: null,
          paidAt: null,
          createdAt: new Date(),
          ...data,
        };
        state.attempts.push(row);
        return row;
      },
      findUnique: async ({ where }) => {
        const a = state.attempts.find((x) => x.orderId === where.orderId || x.id === where.id);
        return a ? { ...a, link: { ...state.link } } : null;
      },
    },
    $transaction: async (fn) => fn(makeTx()),
  };

  return { state, dbClient };
}

test('token format distinguishes new up_ tokens from old estimate/invoice IDs', () => {
  const tok = generateUpiLinkToken();
  assert.equal(isUpiLinkToken(tok), true);
  assert.equal(isUpiLinkToken('d_abc12345'), false);
  assert.equal(isUpiLinkToken('cm9x1234567890'), false);
});

test('rupeesToPaiseInt stores exact paise and rejects invalid amounts', () => {
  assert.equal(rupeesToPaiseInt(4999), 499900);
  assert.equal(rupeesToPaiseInt('199.50'), 19950);
  assert.throws(() => rupeesToPaiseInt(0));
  assert.throws(() => rupeesToPaiseInt(-100));
});

test('getPublicBaseUrl reads PUBLIC_BASE_URL and strips trailing slash', () => {
  const prev = process.env.PUBLIC_BASE_URL;
  process.env.PUBLIC_BASE_URL = 'https://lms.example.com/';
  assert.equal(getPublicBaseUrl(), 'https://lms.example.com');
  delete process.env.PUBLIC_BASE_URL;
  assert.throws(() => getPublicBaseUrl());
  if (prev !== undefined) process.env.PUBLIC_BASE_URL = prev;
});

test('createAttemptAndOrder creates unique orderId and rejects already PAID links', async () => {
  const prevUrl = process.env.PUBLIC_BASE_URL;
  process.env.PUBLIC_BASE_URL = 'https://sandbox.example.com';

  const { state, dbClient } = createMockDb({
    link: {
      id: 'link_1',
      token: 'up_testtoken12345678901234',
      studentName: 'Test Student',
      phone: '9876543210',
      course: 'AI Bootcamp',
      amountPaise: 50000,
      status: 'PENDING',
    },
  });

  const calls = [];
  const fakeUpi = {
    createPayment: async (req) => {
      calls.push(req);
      return { success: true, paymentUrl: 'https://mercury-uat.phonepe.com/checkout/' + req.orderId, orderId: req.orderId };
    },
  };

  const r1 = await createAttemptAndOrder({ token: state.link.token, dbClient, upiClient: fakeUpi });
  const r2 = await createAttemptAndOrder({ token: state.link.token, dbClient, upiClient: fakeUpi });
  assert.notEqual(r1.orderId, r2.orderId);
  assert.equal(calls[0].amount, 50000);
  assert.equal(calls[0].callbackUrl, 'https://sandbox.example.com/api/upi/webhook');
  assert.ok(calls[0].redirectUrl.startsWith(`https://sandbox.example.com/pay/${state.link.token}?orderId=`));

  state.link.status = 'PAID';
  await assert.rejects(() => createAttemptAndOrder({ token: state.link.token, dbClient, upiClient: fakeUpi }), /already been paid/i);

  if (prevUrl !== undefined) process.env.PUBLIC_BASE_URL = prevUrl;
  else delete process.env.PUBLIC_BASE_URL;
});

test('atomic SUCCESS grants course access only once even on concurrent webhook + polling', async () => {
  const { state, dbClient } = createMockDb({
    link: {
      id: 'link_1',
      token: 'up_testtoken12345678901234',
      studentName: 'Test Student',
      phone: '9876543210',
      course: 'AI Bootcamp',
      amountPaise: 50000,
      status: 'PENDING',
      duplicatePaymentCount: 0,
      needsRefundReview: false,
      amountMismatchFlag: false,
    },
    attempts: [
      { id: 'att_1', orderId: 'ORD_1', linkId: 'link_1', amountPaise: 50000, status: 'PENDING', duplicatePayment: false, amountMismatch: false },
    ],
  });

  const seenExpected = [];
  const fakeUpi = {
    checkStatus: async (orderId, opts) => {
      seenExpected.push(opts?.expectedAmount);
      return { success: true, status: 'SUCCESS', amount: 50000, orderId, transactionId: 'TXN_999', rawResponse: { state: 'COMPLETED' } };
    },
  };

  const [a, b] = await Promise.all([
    verifyAndFinalizeAttempt('ORD_1', { dbClient, upiClient: fakeUpi }),
    verifyAndFinalizeAttempt('ORD_1', { dbClient, upiClient: fakeUpi }),
  ]);

  assert.equal(a.status, 'SUCCESS');
  assert.equal(b.status, 'SUCCESS');
  assert.equal(seenExpected[0], 50000);
  assert.equal(state.courseAccesses.length, 1);
  assert.equal(state.link.status, 'PAID');
  assert.equal(state.link.needsRefundReview, false);
});

test('two successful attempts on same link flag duplicatePayment for admin refund without second access', async () => {
  const { state, dbClient } = createMockDb({
    link: {
      id: 'link_1',
      token: 'up_testtoken12345678901234',
      studentName: 'Test Student',
      phone: '9876543210',
      course: 'AI Bootcamp',
      amountPaise: 50000,
      status: 'PENDING',
      duplicatePaymentCount: 0,
      needsRefundReview: false,
      amountMismatchFlag: false,
    },
    attempts: [
      { id: 'att_1', orderId: 'ORD_1', linkId: 'link_1', amountPaise: 50000, status: 'PENDING', duplicatePayment: false, amountMismatch: false },
      { id: 'att_2', orderId: 'ORD_2', linkId: 'link_1', amountPaise: 50000, status: 'PENDING', duplicatePayment: false, amountMismatch: false },
    ],
  });

  const fakeUpi = {
    checkStatus: async (orderId) => ({
      success: true,
      status: 'SUCCESS',
      amount: 50000,
      orderId,
      transactionId: 'TXN_' + orderId,
      rawResponse: { state: 'COMPLETED' },
    }),
  };

  const r1 = await verifyAndFinalizeAttempt('ORD_1', { dbClient, upiClient: fakeUpi });
  const r2 = await verifyAndFinalizeAttempt('ORD_2', { dbClient, upiClient: fakeUpi });

  assert.equal(r1.duplicatePayment, false);
  assert.equal(r2.duplicatePayment, true);
  assert.equal(state.courseAccesses.length, 1);
  assert.equal(state.link.needsRefundReview, true);
  assert.equal(state.link.duplicatePaymentCount, 1);
  assert.ok(state.notifications.some((n) => n.text.includes('DUPLICATE PAYMENT')));
});

test('amount mismatch blocks course access and flags link', async () => {
  const { state, dbClient } = createMockDb({
    link: {
      id: 'link_1',
      token: 'up_testtoken12345678901234',
      studentName: 'Test Student',
      phone: '9876543210',
      course: 'AI Bootcamp',
      amountPaise: 50000,
      status: 'PENDING',
      amountMismatchFlag: false,
    },
    attempts: [
      { id: 'att_1', orderId: 'ORD_MISMATCH', linkId: 'link_1', amountPaise: 50000, status: 'PENDING', duplicatePayment: false, amountMismatch: false },
    ],
  });

  const fakeUpi = {
    checkStatus: async () => {
      const err = new Error('Amount mismatch: expected 50000, got 100');
      err.code = 'AMOUNT_MISMATCH';
      err.actualAmount = 100;
      throw err;
    },
  };

  const res = await verifyAndFinalizeAttempt('ORD_MISMATCH', { dbClient, upiClient: fakeUpi });
  assert.equal(res.status, 'AMOUNT_MISMATCH');
  assert.equal(res.amountMismatch, true);
  assert.equal(state.courseAccesses.length, 0);
  assert.equal(state.link.status, 'PENDING');
  assert.equal(state.link.amountMismatchFlag, true);
});

test('public link state hides phone and personal data', () => {
  const pub = buildPublicLinkState(
    {
      course: 'AI Bootcamp',
      amountPaise: 50000,
      status: 'PAID',
      phone: '9876543210',
      studentName: 'Secret Name',
      paidAt: new Date('2026-12-25T10:00:00Z'),
    },
    { orderId: 'ORD_1', status: 'SUCCESS', transactionId: 'TXN_1', duplicatePayment: false, amountMismatch: false }
  );
  assert.equal('phone' in pub, false);
  assert.equal('studentName' in pub, false);
  assert.equal(pub.course, 'AI Bootcamp');
  assert.equal(pub.amountPaise, 50000);
});

test('PhonePeV2Adapter verifyWebhook validates SHA256(username:password) Authorization header', () => {
  const adapter = new PhonePeV2Adapter(
    {
      clientId: 'cid',
      clientSecret: 'csec',
      clientVersion: '1',
      webhookUsername: 'wh_user',
      webhookPassword: 'wh_password',
    },
    'sandbox'
  );
  const validAuth = crypto.createHash('sha256').update('wh_user:wh_password').digest('hex');
  const payload = JSON.stringify({
    event: 'checkout.order.completed',
    payload: { merchantOrderId: 'ORD_123', state: 'COMPLETED', amount: 50000 },
  });
  const ev = adapter.verifyWebhook(payload, validAuth);
  assert.equal(ev.verified, true);
  assert.equal(ev.orderId, 'ORD_123');
  const bad = adapter.verifyWebhook(payload, 'wrong_hash');
  assert.equal(bad.verified, false);
});

test('rate limiter enforces window limit and resets cleanly', () => {
  resetRateLimits();
  assert.equal(checkRateLimit('k1', { limit: 2, windowMs: 1000, now: 100 }).allowed, true);
  assert.equal(checkRateLimit('k1', { limit: 2, windowMs: 1000, now: 200 }).allowed, true);
  assert.equal(checkRateLimit('k1', { limit: 2, windowMs: 1000, now: 300 }).allowed, false);
  assert.equal(checkRateLimit('k1', { limit: 2, windowMs: 1000, now: 1200 }).allowed, true);
});

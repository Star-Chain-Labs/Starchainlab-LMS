import { route } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { ApiError, last10, text } from '@/lib/server/util';
import { generateUpiLinkToken, getPublicBaseUrl, rupeesToPaiseInt, verifyAndFinalizeAttempt } from '@/lib/server/upipay';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = route(async () => {
  const baseUrl = String(process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
  const links = await db.upiPaymentLink.findMany({
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: {
      attempts: {
        orderBy: { createdAt: 'desc' },
        take: 10,
      },
      courseAccess: true,
    },
  });

  return {
    baseUrl,
    links: links.map((l) => {
      const paidAtt = l.attempts.find((a) => a.id === l.paidAttemptId) || l.attempts.find((a) => a.status === 'SUCCESS') || null;
      const latestAtt = l.attempts[0] || null;
      const effStatus = l.status === 'PAID'
        ? 'PAID'
        : (latestAtt?.status || 'PENDING');
      return {
        id: l.id,
        token: l.token,
        payUrl: baseUrl ? `${baseUrl}/pay/${l.token}` : `/pay/${l.token}`,
        studentName: l.studentName,
        phone: l.phone,
        course: l.course,
        amountPaise: l.amountPaise,
        status: effStatus,
        linkStatus: l.status,
        transactionId: paidAtt?.transactionId || latestAtt?.transactionId || '',
        latestOrderId: latestAtt?.orderId || '',
        needsRefundReview: !!l.needsRefundReview,
        duplicatePaymentCount: l.duplicatePaymentCount || 0,
        amountMismatchFlag: !!l.amountMismatchFlag,
        accessGranted: !!l.courseAccess,
        accessGrantedAt: l.accessGrantedAt ? l.accessGrantedAt.toISOString() : null,
        createdAt: l.createdAt.toISOString(),
        paidAt: l.paidAt ? l.paidAt.toISOString() : null,
        createdByName: l.createdByName || '',
        attemptsCount: l.attempts.length,
      };
    }),
  };
}, { role: 'admin' });

export const POST = route(async ({ user, body }) => {
  if (body?.action === 'recheck') {
    const orderId = String(body?.orderId || '').trim();
    if (!orderId) throw new ApiError(400, 'orderId is required to recheck');
    const res = await verifyAndFinalizeAttempt(orderId);
    if (res?.notFound) throw new ApiError(404, 'Payment attempt not found');
    return { ok: true, result: res };
  }

  const studentName = text(body?.studentName, 'Student name', { max: 120 });
  const phone = last10(body?.phone);
  if (phone.length !== 10) throw new ApiError(400, 'Enter a valid 10-digit phone number');
  const course = text(body?.course, 'Course', { max: 160 });
  const amountPaise = rupeesToPaiseInt(body?.amount);
  const baseUrl = getPublicBaseUrl();
  const token = generateUpiLinkToken();

  const created = await db.upiPaymentLink.create({
    data: {
      token,
      studentName,
      phone,
      course,
      amountPaise,
      status: 'PENDING',
      createdById: user.id,
      createdByName: user.name || user.email || 'Admin',
    },
  });

  return {
    ok: true,
    link: {
      id: created.id,
      token: created.token,
      payUrl: `${baseUrl}/pay/${created.token}`,
      studentName: created.studentName,
      phone: created.phone,
      course: created.course,
      amountPaise: created.amountPaise,
      status: created.status,
      createdAt: created.createdAt.toISOString(),
    },
  };
}, { role: 'admin' });

import { db } from './db';
import { ApiError, bad, now, uid, istDay, text, link, date, stage as vStage, priority as vPriority, money, phone10, lineIdx, source as vSource, clientId, isOpenStage, PAY_METHODS } from './util';
import { evaluateTextForStage, autoAdvanceStage } from './pipeline-auto';

export const incL = { owner: { select: { name: true } } };
export const serLead = (l, userPriority = '') => ({ id: l.id, name: l.name, phone: l.phone, email: l.email || '', line: l.waNumberIndex, owner: l.owner?.name || '', ownerId: l.ownerId, stage: l.stage, value: l.value, follow: l.follow, followPriority: userPriority || '', expectedCloseDate: l.expectedCloseDate || '', closedAt: l.closedAt ? l.closedAt.toISOString() : '', lastActivityAt: l.lastActivityAt ? l.lastActivityAt.toISOString() : '', closeDatePushCount: l.closeDatePushCount || 0, source: l.source, adId: l.adId || '', optedOut: !!l.optedOut, aiWaPaused: !!l.aiWaPaused, aiCallStatus: l.aiCallStatus || '', aiCallOutcome: l.aiCallOutcome || '', transferredTo: l.transferredTo || '', createdAt: l.createdAt ? l.createdAt.toISOString() : '', updatedAt: l.updatedAt ? l.updatedAt.toISOString() : '', u: Number(l.u) });

const prioKey = userId => `user_priorities:${userId}`;
export async function getUserPriorities(userId) {
  if (!userId) return {};
  try {
    const raw = await getSetting(prioKey(userId), '{}');
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}
async function setUserPriority(userId, leadId, priority) {
  if (!userId || !leadId) return '';
  const p = vPriority(priority);
  const map = await getUserPriorities(userId);
  if (p) map[leadId] = p;
  else delete map[leadId];
  await setSetting(prioKey(userId), JSON.stringify(map));
  return p;
}
export const serAct = a => ({ id: a.id, leadId: a.leadId, type: a.type, text: a.text, rec: a.recordingUrl, by: a.byName, byId: a.byId || '', source: a.source, at: a.at.toISOString(), u: Number(a.u) });
export const serDoc = d => ({ id: d.id, leadId: d.leadId, type: d.type, amount: d.amount, status: d.status, at: d.at.toISOString(), paidAt: d.paidAt ? d.paidAt.toISOString() : '', u: Number(d.u) });
export const scope = u => (u.role === 'admin' ? {} : { ownerId: u.id });
const dupMsg = d => `This number already exists: ${d.name} (${d.owner?.name || ''})`;

async function getLead(tx, user, id) {
  const l = await tx.lead.findFirst({ where: { id: String(id || ''), ...scope(user) }, include: incL });
  if (!l) throw new ApiError(404, 'Lead not found (or you do not have access to it)');
  return l;
}
async function checkLine(tx, i) { if (!(await tx.waNumber.findUnique({ where: { idx: i } }))) throw bad('This WhatsApp number is not configured in the system'); return i; }
async function resolveOwner(tx, user, name) {
  if (user.role !== 'admin' || !name) return user;
  const o = await tx.user.findFirst({ where: { name: { equals: String(name).trim(), mode: 'insensitive' }, active: true } });
  if (!o) throw bad(`Owner "${name}" not found`);
  return o;
}
const mkAct = (user, leadId, type, txt, rec = '', source = 'manual', id) => ({ id: clientId(id, 'a'), leadId, type, text: txt, recordingUrl: rec, source, byId: user.id, byName: user.name, at: new Date(), u: BigInt(now()) });

// ---------- LEADS ----------
export async function createLead(user, b) {
  const name = text(b.name, 'Name', { max: 120 }), phone = phone10(b.phone), email = text(b.email, 'Email', { max: 160, required: false }), line = lineIdx(b.line), src = vSource(b.source);
  const follow = String(b.follow ?? '').trim() ? date(b.follow, 'Next follow-up date') : '';
  const followPriority = 'followPriority' in b ? vPriority(b.followPriority) : '';
  const expectedCloseDate = String(b.expectedCloseDate ?? '').trim() ? date(b.expectedCloseDate, 'Expected close date') : '';
  const value = b.value === '' || b.value == null ? 0 : money(b.value, 'Deal value', { allowZero: true });
  const id = clientId(b.id, 'l');
  try {
    const out = await db.$transaction(async tx => {
      const ex = await tx.lead.findFirst({ where: { id, ...scope(user) }, include: incL });
      if (ex) return { lead: serLead(ex), act: null, existing: true }; // retry safe
      const d = await tx.lead.findUnique({ where: { phone }, include: incL });
      if (d) throw new ApiError(409, dupMsg(d), { duplicate: true }); // rule 4
      await checkLine(tx, line);
      const owner = await resolveOwner(tx, user, b.owner);
      const nowDt = new Date();
      const l = await tx.lead.create({ data: { id, name, phone, email, ownerId: owner.id, stage: 'New', value, follow, followPriority: '', expectedCloseDate, lastActivityAt: nowDt, source: src, waNumberIndex: line, u: BigInt(now()) }, include: incL });
      const a = await tx.activity.create({ data: mkAct(user, id, 'note', 'Lead added') });
      if (tx.dealStageHistory) await tx.dealStageHistory.create({ data: { dealId: id, fromStageId: '', toStageId: 'New', changedBy: user.id, changedAt: nowDt } }).catch(() => {});
      return { lead: serLead(l), act: serAct(a) };
    });
    if (!out.existing) {
      if (followPriority) {
        out.lead.followPriority = await setUserPriority(user.id, out.lead.id, followPriority);
      }
      if (out.lead.follow) {
        import('./gmail').then(m => m.syncFollowupCalendar(user.id, out.lead).catch(() => {})).catch(() => {});
      }
      import('./exotel').then(m => m.triggerAiOutboundCall({ leadId: out.lead.id }).catch(() => {})).catch(() => {});
    } else {
      const map = await getUserPriorities(user.id);
      out.lead.followPriority = map[out.lead.id] || '';
    }
    return out;
  } catch (e) {
    if (e?.code === 'P2002') { const d = await db.lead.findUnique({ where: { phone }, include: incL }); throw new ApiError(409, d ? dupMsg(d) : 'This number already exists', { duplicate: true }); }
    throw e;
  }
}
export async function moveStage(user, id, b) {
  const to = vStage(b.to), note = text(b.note, 'Note'); // rule 1
  const follow = isOpenStage(to) ? date(b.follow, 'Next follow-up date') : ''; // rule 3
  const hasPr = 'followPriority' in b && String(b.followPriority ?? '').trim() !== '';
  const fp = hasPr ? vPriority(b.followPriority) : undefined;
  const res = await db.$transaction(async tx => {
    const l = await getLead(tx, user, id);
    if (l.stage === to) throw bad(`Lead is already in ${to} stage`);
    const u = BigInt(now());
    const nowDt = new Date();
    const closedAt = isOpenStage(to) ? null : nowDt;
    const nl = await tx.lead.update({
      where: { id: l.id },
      data: {
        stage: to,
        follow,
        closedAt,
        lastActivityAt: nowDt,
        u,
      },
      include: incL,
    });
    const a = await tx.activity.create({ data: mkAct(user, l.id, 'stage', `${l.stage} → ${to}: ${note}`, '', 'manual', b.actId) });
    if (tx.dealStageHistory) await tx.dealStageHistory.create({ data: { dealId: l.id, fromStageId: l.stage, toStageId: to, changedBy: user.id, changedAt: nowDt } }).catch(() => {});
    if (tx.dealAlert) await tx.dealAlert.deleteMany({ where: { dealId: l.id } }).catch(() => {});
    return { lead: serLead(nl), act: serAct(a) };
  });
  if (fp !== undefined || !isOpenStage(to)) {
    res.lead.followPriority = await setUserPriority(user.id, id, isOpenStage(to) ? fp : '');
  } else {
    const map = await getUserPriorities(user.id);
    res.lead.followPriority = map[id] || '';
  }
  if (res.lead?.follow) {
    import('./gmail').then(m => m.syncFollowupCalendar(user.id, res.lead, note).catch(() => {})).catch(() => {});
  }
  return res;
}
export async function updateLead(user, id, b) {
  if ('stage' in b) throw bad('Use stage-change to update the stage (a note is required)');
  const res = await db.$transaction(async tx => {
    const l = await getLead(tx, user, id), data = {}, ch = [];
    if ('name' in b) { data.name = text(b.name, 'Name', { max: 120 }); ch.push('name'); }
    if ('phone' in b) { const p = phone10(b.phone); if (p !== l.phone) { const d = await tx.lead.findUnique({ where: { phone: p }, include: incL }); if (d) throw new ApiError(409, dupMsg(d), { duplicate: true }); data.phone = p; ch.push('phone'); } }
    if ('email' in b) { data.email = text(b.email, 'Email', { max: 160, required: false }); ch.push('email'); }
    if ('value' in b) { data.value = money(b.value, 'Deal value', { allowZero: true }); ch.push('value'); }
    if ('line' in b) { data.waNumberIndex = await checkLine(tx, lineIdx(b.line)); ch.push('WhatsApp number'); }
    if ('source' in b) { data.source = vSource(b.source); ch.push('source'); }
    if ('owner' in b) { if (user.role !== 'admin') throw new ApiError(403, 'Only admins can change the owner'); data.ownerId = (await resolveOwner(tx, user, b.owner)).id; ch.push('owner'); }
    if ('optedOut' in b) { data.optedOut = !!b.optedOut; ch.push(data.optedOut ? 'opted out (Do Not Call)' : 're-enabled calls'); }
    if ('follow' in b) { data.follow = isOpenStage(l.stage) ? date(b.follow, 'Next follow-up date') : ''; ch.push('follow-up'); }
    if ('followPriority' in b) { vPriority(b.followPriority); ch.push('follow-up priority'); }
    if ('follow' in b && isOpenStage(l.stage) && !data.follow) throw bad('Next follow-up date is required for an open lead');
    let closeChanged = null;
    if ('expectedCloseDate' in b) {
      const nextClose = String(b.expectedCloseDate ?? '').trim() ? date(b.expectedCloseDate, 'Expected close date') : '';
      if (nextClose !== (l.expectedCloseDate || '')) {
        data.expectedCloseDate = nextClose;
        if (l.expectedCloseDate && nextClose && nextClose > l.expectedCloseDate) {
          data.closeDatePushCount = (l.closeDatePushCount || 0) + 1;
        }
        closeChanged = { oldDate: l.expectedCloseDate || '', newDate: nextClose };
        ch.push('expected close date');
      }
    }
    if (!ch.length) throw bad('No fields provided to update');
    data.u = BigInt(now());
    const nl = await tx.lead.update({ where: { id: l.id }, data, include: incL });
    if (closeChanged && tx.closeDateHistory) {
      await tx.closeDateHistory.create({ data: { dealId: l.id, oldDate: closeChanged.oldDate, newDate: closeChanged.newDate, changedAt: new Date() } }).catch(() => {});
    }
    const msg = data.ownerId && data.ownerId !== l.ownerId
      ? `Reassigned from ${l.owner?.name || 'Unassigned'} to ${nl.owner?.name || 'Owner'}${ch.length > 1 ? ` (updated: ${ch.join(', ')})` : ''}`
      : `Lead update: ${ch.join(', ')}`;
    const a = await tx.activity.create({ data: mkAct(user, l.id, 'note', msg) });
    return { lead: serLead(nl), act: serAct(a) };
  });
  if ('followPriority' in b) {
    res.lead.followPriority = await setUserPriority(user.id, id, b.followPriority);
  } else {
    const map = await getUserPriorities(user.id);
    res.lead.followPriority = map[id] || '';
  }
  if ('follow' in b && res.lead?.follow) {
    import('./gmail').then(m => m.syncFollowupCalendar(user.id, res.lead).catch(() => {})).catch(() => {});
  }
  return res;
}

// ---------- ACTIVITIES ----------
export async function createActivity(user, b) {
  const type = b.type; if (!['call', 'chat', 'note'].includes(type)) throw bad('Type must be call, chat, or note');
  const txt = text(b.text, 'Note'); // rule 2
  const rec = type === 'call' ? link(b.rec ?? b.recordingUrl) : ''; // rule 6
  const id = clientId(b.id, 'a');
  let actFp;
  const res = await db.$transaction(async tx => {
    const l = await getLead(tx, user, b.leadId);
    const ex = await tx.activity.findUnique({ where: { id } });
    if (ex && ex.leadId === l.id) return { act: serAct(ex), lead: serLead(l), existing: true };
    let lead = l;
    const nowDt = new Date();
    if (isOpenStage(l.stage)) { // rule 3
      const follow = date(b.follow, 'Next follow-up date');
      const hasPr = 'followPriority' in b && String(b.followPriority ?? '').trim() !== '';
      actFp = hasPr ? vPriority(b.followPriority) : undefined;
      lead = await tx.lead.update({ where: { id: l.id }, data: { follow, lastActivityAt: nowDt, u: BigInt(now()) }, include: incL });
    } else {
      lead = await tx.lead.update({ where: { id: l.id }, data: { lastActivityAt: nowDt, u: BigInt(now()) }, include: incL });
    }
    const a = await tx.activity.create({ data: mkAct(user, l.id, type, txt, rec, b.source === 'whatsapp' || b.source === 'callyzer' ? b.source : 'manual', id) });
    await evaluateTextForStage(tx, {
      leadId: l.id,
      text: txt,
      isCall: type === 'call',
      callConnected: type === 'call',
      userId: user.id,
      byName: user.name || 'Auto Pipeline',
    });
    const freshLead = await tx.lead.findUnique({ where: { id: l.id }, include: incL });
    return { act: serAct(a), lead: serLead(freshLead || lead) };
  });
  if (!res.existing && actFp !== undefined && isOpenStage(res.lead.stage)) {
    res.lead.followPriority = await setUserPriority(user.id, b.leadId, actFp);
  } else {
    const map = await getUserPriorities(user.id);
    res.lead.followPriority = map[b.leadId] || '';
  }
  if (!res.existing && res.lead?.follow) {
    import('./gmail').then(m => m.syncFollowupCalendar(user.id, res.lead, txt).catch(() => {})).catch(() => {});
  }
  return res;
}

// ---------- DOCUMENTS ----------
const FLOW = { Estimate: { Draft: ['Sent'], Sent: [], Converted: [], Paid: [] }, Invoice: { Draft: ['Sent', 'Paid'], Sent: ['Paid'], Paid: [], Converted: [] } };
export async function createDoc(user, b) {
  const type = b.type; if (!['Estimate', 'Invoice'].includes(type)) throw bad('Type must be Estimate or Invoice');
  const amount = money(b.amount), status = b.status || 'Draft';
  if (!['Draft', 'Sent'].includes(status)) throw bad('A new document can only be created as Draft or Sent');
  const id = clientId(b.id, 'd');
  return db.$transaction(async tx => {
    const l = await getLead(tx, user, b.leadId);
    const ex = await tx.document.findUnique({ where: { id } }); if (ex && ex.leadId === l.id) return { doc: serDoc(ex), existing: true };
    if (type === 'Invoice' && l.stage !== 'Won') throw bad('An invoice can only be created when the lead is Won'); // rule 5
    const d = await tx.document.create({ data: { id, leadId: l.id, type, amount, status, createdById: user.id, u: BigInt(now()) } });
    if (!(Number(l.value) > 0)) {
      await tx.lead.update({ where: { id: l.id }, data: { value: amount, u: BigInt(now()) } });
    }
    if (type === 'Estimate' && status === 'Sent') {
      await autoAdvanceStage(tx, {
        leadId: l.id,
        targetStage: 'Proposal',
        reason: `Estimate ₹${amount.toLocaleString('en-IN')} created & sent`,
        userId: user.id,
        byName: user.name || 'Auto Pipeline',
      });
    }
    const nl = await tx.lead.findUnique({ where: { id: l.id }, include: incL });
    return { doc: serDoc(d), lead: serLead(nl) };
  });
}
async function getDoc(tx, user, id) {
  const d = await tx.document.findFirst({ where: { id: String(id || ''), lead: scope(user) } });
  if (!d) throw new ApiError(404, 'Document not found');
  return d;
}
export async function setDocStatus(user, id, status) {
  let notifyPayload = null;
  const out = await db.$transaction(async tx => {
    const d = await getDoc(tx, user, id);
    if (d.status === status) return { doc: serDoc(d) };
    if (status === 'Converted') throw bad('Use "Create Invoice" to convert an estimate to an invoice');
    if (!(FLOW[d.type][d.status] || []).includes(status)) throw bad(`${d.type} status cannot change from ${d.status} to ${status}`);
    const t = BigInt(now());
    let newPay = null, act = null;
    if (status === 'Paid') { // auto-record remaining balance as paid, mark lead Won, log timeline & notify
      const paid = (await tx.payment.findMany({ where: { documentId: d.id } })).reduce((a, p) => a + p.amount, 0);
      const rem = d.amount - paid;
      if (rem > 0) newPay = await tx.payment.create({ data: { id: clientId('', 'p'), leadId: d.leadId, documentId: d.id, amount: rem, method: 'Other', note: 'Marked as Paid', byId: user.id, u: t }, include: { by: { select: { name: true } } } });
      await tx.lead.update({ where: { id: d.leadId }, data: { stage: 'Won', follow: '', u: t } });
      const leadRow = await tx.lead.findUnique({ where: { id: d.leadId }, select: { name: true, ownerId: true } });
      act = await tx.activity.create({ data: { id: uid('a'), leadId: d.leadId, type: 'note', text: `Payment ₹${(rem > 0 ? rem : d.amount).toLocaleString('en-IN')} received (Marked as Paid) — Invoice Paid`, source: 'manual', byId: user.id, byName: user.name, u: t } });
      notifyPayload = { keyBase: `pay_${newPay?.id || d.id}`, leadId: d.leadId, ownerId: leadRow?.ownerId, text: `Payment ₹${(rem > 0 ? rem : d.amount).toLocaleString('en-IN')} received for ${leadRow?.name || 'Lead'} (Invoice Paid)` };
    }
    const nd = await tx.document.update({ where: { id: d.id }, data: { status, paidAt: status === 'Paid' ? new Date() : d.paidAt, u: t } });
    const nl = status === 'Paid' ? await tx.lead.findUnique({ where: { id: d.leadId }, include: incL }) : null;
    return { doc: serDoc(nd), ...(nl ? { lead: serLead(nl) } : {}), ...(newPay ? { payment: serPay(newPay) } : {}), ...(act ? { act: serAct(act) } : {}) };
  });
  if (notifyPayload) {
    try {
      const admins = await db.user.findMany({ where: { active: true, role: 'admin' }, select: { id: true } });
      const notifyUsers = [...new Set([notifyPayload.ownerId, ...admins.map(a => a.id)].filter(Boolean))];
      for (const uidKey of notifyUsers) {
        await db.notification.upsert({ where: { key: `${notifyPayload.keyBase}_${uidKey}` }, update: {}, create: { key: `${notifyPayload.keyBase}_${uidKey}`, userId: uidKey, kind: 'payment', leadId: notifyPayload.leadId, text: notifyPayload.text } });
      }
    } catch {}
  }
  return out;
}
export async function editDocAmount(user, id, newAmount) {
  const amount = money(newAmount);
  return db.$transaction(async tx => {
    const d = await getDoc(tx, user, id);
    const docPays = await tx.payment.count({ where: { documentId: d.id } });
    if (d.status === 'Paid' || d.status === 'Converted' || docPays > 0) {
      throw bad('Cannot edit estimate after payment has been made — please create a new estimate instead.');
    }
    const reqRows = await tx.setting.findMany({ where: { key: { startsWith: 'payreq:' } } });
    const hasPayReq = reqRows.some(r => { try { const x = JSON.parse(r.value); return x?.documentId === d.id && x?.status !== 'Rejected'; } catch { return false; } });
    if (hasPayReq) {
      throw bad('Cannot edit estimate while a payment screenshot is submitted — please create a new estimate instead.');
    }
    const t = BigInt(now());
    const upd = await tx.document.update({ where: { id: d.id }, data: { amount, status: 'Sent', u: t } });
    const nl = await tx.lead.findUnique({ where: { id: d.leadId }, include: incL });
    const act = await tx.activity.create({ data: { id: uid('a'), leadId: d.leadId, type: 'note', text: `Estimate updated to ₹${amount.toLocaleString('en-IN')}`, source: 'manual', byId: user.id, byName: user.name, u: t } });
    return { doc: serDoc(upd), lead: serLead(nl), act: serAct(act), paid: 0, due: amount };
  });
}
export async function estimateToInvoice(user, id, b = {}) {
  const invId = clientId(b.invoiceId, 'd');
  return db.$transaction(async tx => {
    const e = await getDoc(tx, user, id);
    if (e.type !== 'Estimate') throw bad('Only an Estimate can be converted to an invoice');
    const ex = await tx.document.findUnique({ where: { id: invId } }); if (ex) return { estimate: serDoc(e), invoice: serDoc(ex), existing: true };
    if (e.status === 'Converted') throw bad('This estimate has already been converted to an invoice');
    if (e.status !== 'Sent') throw bad('Mark the estimate as Sent before creating an invoice');
    const estPays = await tx.payment.findMany({ where: { documentId: e.id } });
    const paidSum = estPays.reduce((a, p) => a + p.amount, 0);
    const t = BigInt(now());
    const ne = await tx.document.update({ where: { id: e.id }, data: { status: 'Converted', u: t } });
    const isPaid = paidSum >= e.amount;
    const inv = await tx.document.create({ data: { id: invId, leadId: e.leadId, type: 'Invoice', amount: e.amount, status: isPaid ? 'Paid' : 'Sent', paidAt: isPaid ? new Date() : null, createdById: user.id, u: t } });
    if (estPays.length) await tx.payment.updateMany({ where: { documentId: e.id }, data: { documentId: inv.id, u: t } });
    return { estimate: serDoc(ne), invoice: serDoc(inv) };
  });
}

// ---------- PAYMENTS ----------
export const serPay = p => ({ id: p.id, leadId: p.leadId, documentId: p.documentId, amount: p.amount, method: p.method, note: p.note, byName: p.by?.name || '', at: p.at.toISOString(), u: Number(p.u) });
export async function createPayment(user, b) {
  const amount = money(b.amount), method = PAY_METHODS.includes(b.method) ? b.method : (() => { throw bad(`Choose a payment method: ${PAY_METHODS.join(', ')}`); })();
  const note = text(b.note, 'Note', { max: 300, required: false }), id = clientId(b.id, 'p');
  let notifyPayload = null;
  const out = await db.$transaction(async tx => {
    const d = await getDoc(tx, user, b.documentId);
    const ex = await tx.payment.findUnique({ where: { id }, include: { by: { select: { name: true } } } }); if (ex) return { payment: serPay(ex), doc: serDoc(d), existing: true };
    if (d.status === 'Draft') throw bad(`Mark the ${d.type.toLowerCase()} as Sent first`);
    if (d.status === 'Converted') throw bad('This estimate is already converted to an invoice');
    const paid = (await tx.payment.findMany({ where: { documentId: d.id } })).reduce((a, p) => a + p.amount, 0), left = d.amount - paid;
    if (amount > left) throw bad(`Payment exceeds remaining balance. Only ${left} remaining`);
    const t = BigInt(now());
    let targetDocId = d.id;
    let nd = d;
    let extraDoc = null;
    if (d.type === 'Estimate' && amount === left) {
      extraDoc = await tx.document.update({ where: { id: d.id }, data: { status: 'Converted', u: t } });
      nd = await tx.document.create({ data: { id: uid('d'), leadId: d.leadId, type: 'Invoice', amount: d.amount, status: 'Paid', paidAt: new Date(), createdById: user.id, u: t } });
      targetDocId = nd.id;
      await tx.payment.updateMany({ where: { documentId: d.id }, data: { documentId: nd.id, u: t } });
    } else if (d.type === 'Invoice' && amount === left) {
      nd = await tx.document.update({ where: { id: d.id }, data: { status: 'Paid', paidAt: new Date(), u: t } });
    }
    await autoAdvanceStage(tx, {
      leadId: d.leadId,
      targetStage: 'Won',
      reason: `Payment ₹${amount.toLocaleString('en-IN')} received`,
      userId: user.id,
      byName: user.name || 'Auto Pipeline',
    });
    const p = await tx.payment.create({ data: { id, leadId: d.leadId, documentId: targetDocId, amount, method, note, byId: user.id, u: t }, include: { by: { select: { name: true } } } });
    const act = await tx.activity.create({ data: { id: uid('a'), leadId: d.leadId, type: 'note', text: `Payment ₹${amount.toLocaleString('en-IN')} via ${method}${note ? ` (${note})` : ''} — ${nd.status === 'Paid' ? 'Invoice Paid' : `₹${left - amount} remaining`}`, source: 'manual', byId: user.id, byName: user.name, u: t } });
    const leadRow = await tx.lead.findUnique({ where: { id: d.leadId }, include: incL });
    notifyPayload = { keyBase: `pay_${p.id}`, leadId: d.leadId, ownerId: leadRow?.ownerId, text: `Payment ₹${amount.toLocaleString('en-IN')} received for ${leadRow?.name || 'Lead'} via ${method}${note ? ` (${note})` : ''}` };
    return { payment: serPay(p), doc: serDoc(nd), estimate: extraDoc ? serDoc(extraDoc) : undefined, act: serAct(act), lead: leadRow ? serLead(leadRow) : undefined };
  });
  if (notifyPayload) {
    try {
      const admins = await db.user.findMany({ where: { active: true, role: 'admin' }, select: { id: true } });
      const notifyUsers = [...new Set([notifyPayload.ownerId, ...admins.map(a => a.id)].filter(Boolean))];
      for (const uidKey of notifyUsers) {
        await db.notification.upsert({ where: { key: `${notifyPayload.keyBase}_${uidKey}` }, update: {}, create: { key: `${notifyPayload.keyBase}_${uidKey}`, userId: uidKey, kind: 'payment', leadId: notifyPayload.leadId, text: notifyPayload.text } });
      }
    } catch {}
  }
  return out;
}
export async function listPayments(user, q = {}) {
  const w = { lead: scope(user), ...(q.documentId ? { documentId: String(q.documentId) } : {}), ...(q.leadId ? { leadId: String(q.leadId) } : {}) };
  return (await db.payment.findMany({ where: w, include: { by: { select: { name: true } } }, orderBy: { at: 'desc' } })).map(serPay);
}

// ---------- NUMBERS ----------
export const serNum = n => ({ id: n.id, idx: n.idx, label: n.label, display: n.display, phoneNumberId: n.phoneNumberId, hasCallyzerKey: !!n.callyzerApiKey, callyzerBaseUrl: n.callyzerBaseUrl || '', ownerId: n.ownerId || '', owner: n.owner?.name || '', active: n.active });
export const listNumbers = async () => (await db.waNumber.findMany({ include: { owner: { select: { name: true } } }, orderBy: { idx: 'asc' } })).map(serNum);
async function numOwner(id) { if (!id) return null; const o = await db.user.findFirst({ where: { id: String(id), active: true } }); if (!o) throw bad('Owner (user) not found'); return o.id; }
export async function createNumber(b) {
  const display = text(b.display, 'Number', { max: 30 }), label = text(b.label, 'Label', { max: 60, required: false }), pnid = text(b.phoneNumberId, 'Phone Number ID', { max: 40, required: false });
  const callyzerApiKey = text(b.callyzerApiKey, 'Callyzer API Key', { max: 200, required: false }), callyzerBaseUrl = text(b.callyzerBaseUrl, 'Callyzer Base URL', { max: 200, required: false });
  if (pnid && await db.waNumber.findFirst({ where: { phoneNumberId: pnid } })) throw new ApiError(409, 'This Phone Number ID already exists');
  const last = await db.waNumber.findFirst({ orderBy: { idx: 'desc' } });
  return { number: serNum(await db.waNumber.create({ data: { idx: (last?.idx ?? -1) + 1, display, label, phoneNumberId: pnid, callyzerApiKey, callyzerBaseUrl, ownerId: await numOwner(b.ownerId) }, include: { owner: { select: { name: true } } } })) };
}
export async function updateNumber(id, b) {
  const n = await db.waNumber.findUnique({ where: { id: String(id) } }); if (!n) throw new ApiError(404, 'Number not found');
  const d = {};
  if ('display' in b) d.display = text(b.display, 'Number', { max: 30 });
  if ('label' in b) d.label = text(b.label, 'Label', { max: 60, required: false });
  if ('phoneNumberId' in b) { d.phoneNumberId = text(b.phoneNumberId, 'Phone Number ID', { max: 40, required: false }); if (d.phoneNumberId && await db.waNumber.findFirst({ where: { phoneNumberId: d.phoneNumberId, NOT: { id: n.id } } })) throw new ApiError(409, 'This Phone Number ID already exists'); }
  if ('callyzerApiKey' in b) { const k = text(b.callyzerApiKey, 'Callyzer API Key', { max: 200, required: false }); if (k || b.clearCallyzerKey) d.callyzerApiKey = k; }
  if ('callyzerBaseUrl' in b) d.callyzerBaseUrl = text(b.callyzerBaseUrl, 'Callyzer Base URL', { max: 200, required: false });
  if ('ownerId' in b) d.ownerId = await numOwner(b.ownerId);
  if ('active' in b) d.active = !!b.active;
  if (!Object.keys(d).length) throw bad('No changes provided');
  return { number: serNum(await db.waNumber.update({ where: { id: n.id }, data: d, include: { owner: { select: { name: true } } } })) };
}
export async function deleteNumber(id) {
  const n = await db.waNumber.findUnique({ where: { id: String(id) } }); if (!n) throw new ApiError(404, 'Number not found');
  await db.waNumber.delete({ where: { id: n.id } });
  return { deleted: n.id };
}

// ---------- FOLLOW-UPS ----------
export async function followups(user, when) {
  const t = istDay(), f = when === 'overdue' ? { lt: t, not: '' } : when === 'today' ? { equals: t } : { gte: t };
  const [ls, userPrios] = await Promise.all([
    db.lead.findMany({ where: { ...scope(user), stage: { notIn: ['Won', 'Lost'] }, follow: f }, include: incL, orderBy: { follow: 'asc' } }),
    getUserPriorities(user.id),
  ]);
  return { today: t, leads: ls.map(l => serLead(l, userPrios[l.id] || '')) };
}

// ---------- DASHBOARD / STATE ----------
export async function perfRows() {
  const [users, leads] = await Promise.all([db.user.findMany({ where: { active: true, role: 'sales' }, orderBy: { createdAt: 'asc' } }), db.lead.findMany({ select: { ownerId: true, stage: true, value: true, follow: true } })]);
  const t = istDay();
  return users.map(u => { const m = leads.filter(l => l.ownerId === u.id), w = m.filter(l => l.stage === 'Won'); return { owner: u.name, leads: m.length, open: m.filter(l => isOpenStage(l.stage)).length, won: w.length, revenue: w.reduce((a, l) => a + l.value, 0), overdue: m.filter(l => isOpenStage(l.stage) && l.follow && l.follow < t).length }; });
}
export async function dashboard(user) {
  const leads = await db.lead.findMany({ where: scope(user), select: { stage: true, value: true, follow: true } }), t = istDay();
  const op = leads.filter(l => isOpenStage(l.stage)), won = leads.filter(l => l.stage === 'Won'), sum = a => a.reduce((s, l) => s + l.value, 0);
  const od = op.filter(l => l.follow && l.follow < t).length, today = op.filter(l => l.follow === t).length;
  return { totalLeads: leads.length, openPipeline: sum(op), wonRevenue: sum(won), conversion: leads.length ? Math.round(won.length / leads.length * 100) : 0, todayFollowups: today, overdue: od, byStage: Object.fromEntries(['New', 'Contacted', 'Interested', 'Proposal', 'Won', 'Lost'].map(s => [s, leads.filter(l => l.stage === s).length])), team: await perfRows() };
}
export async function getSetting(k, d = '') { return (await db.setting.findUnique({ where: { key: k } }))?.value ?? d; }
export async function setSetting(k, v) { await db.setting.upsert({ where: { key: k }, update: { value: String(v) }, create: { key: k, value: String(v) } }); }
export function parseBusinessCatalog(raw) {
  try {
    const j = JSON.parse(String(raw || ''));
    if (j && typeof j === 'object') {
      return {
        company: String(j.company || '').slice(0, 120),
        work: String(j.work || '').slice(0, 500),
        pitch: String(j.pitch || '').slice(0, 500),
        items: Array.isArray(j.items)
          ? j.items.slice(0, 100).map(x => ({
              product: String(x?.product || '').slice(0, 120),
              category: String(x?.category || '').slice(0, 80),
              price: String(x?.price || '').slice(0, 60),
              unit: String(x?.unit || '').slice(0, 40),
              details: String(x?.details || '').slice(0, 240),
            })).filter(x => x.product || x.category || x.price || x.details)
          : [],
      };
    }
  } catch {}
  return { company: '', work: '', pitch: '', items: [] };
}
export function parseWaAiPlaybook(raw) {
  const def = {
    enabled: true,
    tone: 'hinglish_friendly',
    customInstructions: '',
    neverSay: '',
    customerPersonas: [],
    replyRules: [],
    stageRules: [],
    demoLinks: [],
  };
  try {
    const j = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw;
    if (j && typeof j === 'object') {
      const toneOk = ['hinglish_friendly', 'professional_formal', 'hindi_warm', 'english_concise'].includes(String(j.tone || ''));
      const actOk = (a) => (['', 'WANTS_SALES', 'SEND_QR', 'OPT_OUT'].includes(String(a || '')) ? String(a || '') : '');
      return {
        enabled: j.enabled !== false,
        tone: toneOk ? String(j.tone) : 'hinglish_friendly',
        customInstructions: String(j.customInstructions || '').trim().slice(0, 4000),
        neverSay: String(j.neverSay || '').trim().slice(0, 1000),
        customerPersonas: Array.isArray(j.customerPersonas)
          ? j.customerPersonas.slice(0, 20).map((p, idx) => ({
              id: String(p?.id || `p_${idx + 1}`).slice(0, 40),
              type: String(p?.type || '').trim().slice(0, 100),
              howToTalk: String(p?.howToTalk || '').trim().slice(0, 400),
              goal: String(p?.goal || '').trim().slice(0, 200),
            })).filter(p => p.type && p.howToTalk)
          : [],
        replyRules: Array.isArray(j.replyRules)
          ? j.replyRules.slice(0, 30).map((r, idx) => ({
              id: String(r?.id || `r_${idx + 1}`).slice(0, 40),
              when: String(r?.when || '').trim().slice(0, 200),
              replyGuide: String(r?.replyGuide || '').trim().slice(0, 500),
              action: actOk(r?.action),
            })).filter(r => r.when && r.replyGuide)
          : [],
        stageRules: Array.isArray(j.stageRules)
          ? j.stageRules.slice(0, 10).map((s) => ({
              stage: String(s?.stage || '').trim().slice(0, 40),
              guidance: String(s?.guidance || '').trim().slice(0, 400),
            })).filter(s => s.stage && s.guidance)
          : [],
        demoLinks: Array.isArray(j.demoLinks)
          ? j.demoLinks.slice(0, 30).map((d, idx) => ({
              id: String(d?.id || `d_${idx + 1}`).slice(0, 40),
              title: String(d?.title || '').trim().slice(0, 120),
              url: String(d?.url || '').trim().slice(0, 500),
              username: String(d?.username || '').trim().slice(0, 120),
              password: String(d?.password || '').trim().slice(0, 120),
              notes: String(d?.notes || '').trim().slice(0, 300),
            })).filter(d => d.title || d.url)
          : [],
      };
    }
  } catch {}
  return def;
}
export function parseAiQrConfig(raw) {
  const defaultUpiId = String(process.env.NEXT_PUBLIC_UPI_ID || 'starchainlab@indianbk').trim();
  const fallback = {
    enabled: false,
    qrs: [
      { id: 'qr_default_upi', label: 'Primary UPI', category: 'upi', priority: 1, isDefault: true, active: true, upiId: defaultUpiId, imageData: '', instructions: '' },
    ],
  };
  try {
    const j = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw;
    if (j && typeof j === 'object' && Array.isArray(j.qrs)) {
      const qrs = j.qrs.slice(0, 30).map((q, idx) => ({
        id: String(q?.id || `qr_${idx + 1}`).slice(0, 40),
        label: String(q?.label || 'Payment QR').slice(0, 80),
        category: ['upi', 'bep20', 'token', 'other'].includes(String(q?.category || '').toLowerCase()) ? String(q.category).toLowerCase() : 'upi',
        priority: Math.max(1, Math.min(99, Number(q?.priority) || (idx + 1))),
        isDefault: !!q?.isDefault,
        active: q?.active !== false,
        upiId: String(q?.upiId || '').trim().slice(0, 140),
        imageData: /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(String(q?.imageData || '')) ? String(q.imageData).slice(0, 450000) : '',
        instructions: String(q?.instructions || '').trim().slice(0, 240),
      })).sort((a, b) => a.priority - b.priority);
      return { enabled: !!j.enabled, qrs };
    }
  } catch {}
  return fallback;
}
export async function getSalesNumbers() {
  const [s1, s2, s3, s4] = await Promise.all([getSetting('SALES_1'), getSetting('SALES_2'), getSetting('SALES_3'), getSetting('SALES_4')]);
  return { SALES_1: s1, SALES_2: s2, SALES_3: s3, SALES_4: s4 };
}
export async function settingsObj() {
  const [auto, last, cat, qrRaw, pbRaw, autoWa, autoAi, sales, cStart, cEnd, tplName, tplLang, afterOn] = await Promise.all([
    getSetting('sheetAuto'),
    getSetting('sheetLast'),
    getSetting('businessCatalog'),
    getSetting('aiQrConfig'),
    getSetting('waAiPlaybook'),
    getSetting('autoWaReply'),
    getSetting('autoAiCallEnabled'),
    getSalesNumbers(),
    getSetting('callWindowStart', '10:00'),
    getSetting('callWindowEnd', '19:00'),
    getSetting('afterHoursWaTemplate', 'hello_world'),
    getSetting('afterHoursWaLang', 'en'),
    getSetting('afterHoursWaEnabled', '1'),
  ]);
  return {
    configured: !!(process.env.GOOGLE_SHEET_ID || '').trim() && !!(process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim(),
    auto: auto === '1',
    autoWaReply: autoWa === '1',
    autoAiCallEnabled: autoAi === '1',
    afterHoursWaEnabled: afterOn !== '0',
    callWindowStart: cStart || '10:00',
    callWindowEnd: cEnd || '19:00',
    afterHoursWaTemplate: tplName || 'hello_world',
    afterHoursWaLang: tplLang || 'en',
    ...sales,
    last,
    businessCatalog: parseBusinessCatalog(cat),
    aiQrConfig: parseAiQrConfig(qrRaw),
    waAiPlaybook: parseWaAiPlaybook(pbRaw),
  };
}
export async function fullState(user) {
  const { syncPipelineOnce } = await import('./pipeline-auto');
  await syncPipelineOnce().catch(() => {});
  const sc = scope(user);
  const [leads, acts, inv, payments, salesAgents, allActive, settings, perf, numbers, ads, recentAiRaw, userPrios] = await Promise.all([
    db.lead.findMany({ where: sc, include: incL, orderBy: { createdAt: 'desc' } }),
    db.activity.findMany({ where: { lead: sc }, orderBy: { at: 'desc' } }),
    db.document.findMany({ where: { lead: sc }, orderBy: { at: 'desc' } }),
    db.payment.findMany({ where: { lead: sc }, include: { by: { select: { name: true } } }, orderBy: { at: 'desc' } }),
    db.user.findMany({ where: { active: true, role: 'sales' }, orderBy: { createdAt: 'asc' }, select: { name: true } }),
    db.user.findMany({ where: { active: true }, orderBy: { createdAt: 'asc' }, select: { name: true } }),
    user.role === 'admin' ? settingsObj() : null, perfRows(), listNumbers(), db.metaAd.findMany({ select: { adId: true, name: true, adsetName: true, campaignName: true } }),
    getSetting('waweb:recent_ai', '[]'),
    getUserPriorities(user.id)]);
  const agents = salesAgents.length ? salesAgents : allActive;
  const leadByPhone = new Map(leads.map(l => [l.phone, l.id]));
  let aiChats = [];
  try {
    const parsed = JSON.parse(recentAiRaw || '[]');
    if (Array.isArray(parsed)) {
      aiChats = parsed
        .filter(x => x && x.phone && (['admin', 'super_admin', 'super-admin'].includes(String(user.role || '').toLowerCase()) || x.uid === user.id))
        .map(x => ({ ...x, leadId: x.leadId || leadByPhone.get(x.phone) || '' }));
    }
  } catch {}
  return { me: { id: user.id, name: user.name, email: user.email, role: user.role }, owners: agents.map(a => a.name), lines: numbers.map(n => n.display), numbers: user.role === 'admin' ? numbers : undefined, leads: leads.map(l => serLead(l, userPrios[l.id] || '')), acts: acts.map(serAct), inv: inv.map(serDoc), payments: payments.map(serPay), aiChats, settings, perf, ads: ads.map(a => ({ adId: a.adId, ad: a.name, adset: a.adsetName, campaign: a.campaignName })), serverTime: Date.now() };
}

import tls from 'tls';
import { db } from './db';
import { parseUpiAlert } from '../upi';
import { autoEmailPaidInvoice } from './mail';
import { now, uid } from './util';

const env = k => (process.env[k] || '').trim();

export function bankImapConfig() {
  const user = env('BANK_IMAP_USER') || env('SMTP_USER');
  const pass = env('BANK_IMAP_PASS') || env('SMTP_PASS');
  const host = env('BANK_IMAP_HOST') || 'imap.gmail.com';
  const port = Number(env('BANK_IMAP_PORT') || 993);
  return { host, port, user, pass, ready: !!(user && pass && host) };
}

function imapSession({ host, port, user, pass }) {
  return new Promise((resolve, reject) => {
    const sock = tls.connect({ host, port, servername: host });
    let buf = '';
    let tag = 0;
    let cur = null;
    const queue = [];

    const next = () => {
      if (cur || !queue.length) return;
      cur = queue.shift();
      sock.write(cur.cmd + '\r\n');
    };

    const send = (line) => new Promise((res, rej) => {
      const t = `A${++tag}`;
      queue.push({ tag: t, cmd: `${t} ${line}`, res, rej, lines: [] });
      next();
    });

    sock.setTimeout(15000, () => {
      sock.destroy();
      reject(new Error('IMAP timeout'));
    });

    sock.on('error', reject);
    let ready = false;
    sock.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      const parts = buf.split('\r\n');
      buf = parts.pop() || '';
      for (const line of parts) {
        if (!ready && line.startsWith('* OK')) {
          ready = true;
          send(`LOGIN "${user.replace(/"/g, '\\"')}" "${pass.replace(/"/g, '\\"')}"`)
            .then(() => resolve({ send, close: () => { try { sock.end(); } catch {} } }))
            .catch(reject);
          continue;
        }
        if (!cur) continue;
        if (line.startsWith(cur.tag + ' ')) {
          const done = cur;
          cur = null;
          if (line.startsWith(done.tag + ' OK')) done.res(done.lines.join('\n'));
          else done.rej(new Error(line));
          next();
        } else {
          cur.lines.push(line);
        }
      }
    });
  });
}

let lastSyncAt = 0;

export async function syncBankAlertEmails({ force = false } = {}) {
  const cfg = bankImapConfig();
  if (!cfg.ready) return { ok: false, skipped: true, reason: 'IMAP credentials missing' };
  if (!force && Date.now() - lastSyncAt < 20000) return { ok: true, skipped: true, matched: 0 };
  lastSyncAt = Date.now();

  let sess;
  const processed = [];
  try {
    sess = await imapSession(cfg);
    await sess.send('SELECT INBOX');
    const searchOut = await sess.send('SEARCH UNSEEN');
    const m = searchOut.match(/\* SEARCH\s+([0-9 ]+)/);
    const ids = m ? m[1].trim().split(/\s+/).filter(Boolean).slice(-15) : [];

    for (const seq of ids) {
      const raw = await sess.send(`FETCH ${seq} (BODY.PEEK[TEXT] BODY.PEEK[HEADER.FIELDS (SUBJECT FROM)])`);
      if (!/(upi|credited|deposit|cr\b|indian\s*bank)/i.test(raw)) continue;
      const parsed = parseUpiAlert(raw.replace(/=\r?\n/g, '').replace(/<[^>]+>/g, ' '));
      if (!parsed || !(parsed.amount > 0)) continue;

      const res = await db.$transaction(async (tx) => {
        if (parsed.utr) {
          const ex = await tx.payment.findUnique({ where: { id: `p_utr_${parsed.utr}` } });
          if (ex) return { ok: true, duplicate: true };
        }
        let doc = null;
        if (parsed.documentId) {
          doc = await tx.document.findUnique({ where: { id: parsed.documentId }, include: { lead: true, payments: true } });
        }
        if (!doc) {
          const openDocs = await tx.document.findMany({
            where: { type: { in: ['Invoice', 'Estimate'] }, status: 'Sent' },
            include: { lead: true, payments: true },
            orderBy: { at: 'desc' },
          });
          const exact = openDocs.filter(d => (d.amount - d.payments.reduce((s, p) => s + p.amount, 0)) === parsed.amount);
          if (exact.length === 1) doc = exact[0];
        }
        if (!doc || doc.status === 'Converted' || doc.status === 'Paid') return { ok: false };

        const paid = doc.payments.reduce((s, p) => s + p.amount, 0);
        const left = Math.max(0, doc.amount - paid);
        if (!left) return { ok: false };
        const applyAmt = Math.min(parsed.amount, left);
        const who = parsed.payerName || parsed.payerVpa || doc.lead?.name || 'UPI Payer';
        const note = `Paid by ${who}${parsed.utr ? ` • UTR: ${parsed.utr}` : ''}`.slice(0, 300);
        const t = BigInt(now());
        const payId = parsed.utr ? `p_utr_${parsed.utr}` : uid('p');
        const fullyPaid = applyAmt >= left;
        let targetDocId = doc.id;

        if (doc.type === 'Estimate' && fullyPaid) {
          await tx.document.update({ where: { id: doc.id }, data: { status: 'Converted', u: t } });
          const inv = await tx.document.create({
            data: { id: uid('d'), leadId: doc.leadId, type: 'Invoice', amount: doc.amount, status: 'Paid', paidAt: new Date(), u: t },
          });
          targetDocId = inv.id;
          await tx.payment.updateMany({ where: { documentId: doc.id }, data: { documentId: inv.id, u: t } });
        } else if (doc.type === 'Invoice' && fullyPaid) {
          await tx.document.update({ where: { id: doc.id }, data: { status: 'Paid', paidAt: new Date(), u: t } });
        }
        if (fullyPaid) {
          await tx.lead.update({ where: { id: doc.leadId }, data: { stage: 'Won', follow: '', u: t } });
        }

        const payment = await tx.payment.create({
          data: { id: payId, leadId: doc.leadId, documentId: targetDocId, amount: applyAmt, method: 'UPI', note, u: t },
        });
        await tx.activity.create({
          data: {
            id: uid('a'),
            leadId: doc.leadId,
            type: 'note',
            text: `UPI Payment ₹${applyAmt.toLocaleString('en-IN')} auto-fetched from Bank Email (${who}${parsed.utr ? `, UTR: ${parsed.utr}` : ''}) — ${fullyPaid ? 'Invoice Paid' : `₹${left - applyAmt} remaining`}`,
            source: 'manual',
            byName: 'Bank Mail Auto-Sync',
            u: t,
          },
        });
        const admins = await tx.user.findMany({ where: { active: true, role: 'admin' }, select: { id: true } });
        const notifyUsers = [...new Set([doc.lead?.ownerId, ...admins.map(a => a.id)].filter(Boolean))];
        await Promise.all(notifyUsers.map(uidKey => tx.notification.upsert({
          where: { key: `pay_${payment.id}_${uidKey}` },
          update: {},
          create: {
            key: `pay_${payment.id}_${uidKey}`,
            userId: uidKey,
            kind: 'payment',
            leadId: doc.leadId,
            text: `UPI Payment ₹${applyAmt.toLocaleString('en-IN')} received from ${who} for ${doc.lead?.name || 'Lead'}${parsed.utr ? ` (UTR: ${parsed.utr})` : ''}`,
          },
        })));
        return { ok: true, documentId: targetDocId, amount: applyAmt };
      });

      if (res.ok && !res.duplicate) {
        await sess.send(`STORE ${seq} +FLAGS (\\Seen)`).catch(() => {});
        await autoEmailPaidInvoice(res.documentId);
        processed.push(res);
      }
    }
    return { ok: true, matched: processed.length, processed };
  } catch (e) {
    return { ok: false, error: e?.message || 'Bank email sync failed' };
  } finally {
    sess?.close();
  }
}

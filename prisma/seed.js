// Chalane ke liye: npm run db:seed   (users hamesha upsert hote hain; demo data sirf tab jab leads table khaali ho)
require('dotenv').config({ path: '.env.local' }); require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const db = new PrismaClient();
const day = (n = 0) => { const d = new Date(Date.now() + 19800000 + n * 864e5); return d.toISOString().slice(0, 10); };
const DOM = process.env.SEED_EMAIL_DOMAIN || 'starchainlab.com';
const ADMIN_PW = process.env.SEED_ADMIN_PASSWORD || 'Admin@12345', SALES_PW = process.env.SEED_SALES_PASSWORD || 'Sales@12345';
const OWNERS = ['Rohit', 'Neha', 'Amit', 'Pooja', 'Karan'];
(async () => {
  const demo = process.env.SEED_DEMO !== 'false';
  const users = [{ name: 'Admin', email: 'admin@' + DOM, role: 'admin', pw: ADMIN_PW }, ...(demo ? OWNERS.map(n => ({ name: n, email: n.toLowerCase() + '@' + DOM, role: 'sales', pw: SALES_PW })) : [])];
  const U = {};
  for (const u of users) {
    const ex = await db.user.findUnique({ where: { email: u.email } });
    U[u.name] = ex || await db.user.create({ data: { name: u.name, email: u.email, role: u.role, passwordHash: await bcrypt.hash(u.pw, 10) } });
  }
  if (!demo) { console.log('SEED_DEMO=false, demo users/data skip.'); return done(); }
  const LINES = ['98260 00001', '98260 00002', '98260 00003', '98260 00004', '98260 00005'];
  for (const [i, d] of LINES.entries()) { if (!(await db.waNumber.findUnique({ where: { idx: i } }))) await db.waNumber.create({ data: { idx: i, display: d, label: 'Line ' + (i + 1), ownerId: U[OWNERS[i]].id } }); }
  if (await db.lead.count()) { console.log('Leads pehle se hain, demo data skip.'); return done(); }
  const R = [['Sharma Traders', '9826011111', 'New', 50000, 0, 0], ['Verma Clinic', '9826022222', 'Contacted', 120000, 1, -2], ['Jain Logistics', '9826033333', 'Interested', 250000, 2, 1], ['Patel School', '9826044444', 'Proposal', 180000, 3, -1], ['Mehta Sweets', '9826055555', 'Won', 90000, 4, null], ['Singh Auto', '9826066666', 'Lost', 70000, 0, null], ['Gupta Realty', '9826077777', 'Interested', 300000, 1, 3], ['Khan Fabrics', '9826088888', 'New', 40000, 2, 0]];
  const t = Date.now();
  const leads = R.map((r, i) => ({ id: 'l' + i, name: r[0], phone: r[1], waNumberIndex: r[4], ownerId: U[OWNERS[r[4]]].id, stage: r[2], value: r[3], follow: r[5] == null ? '' : day(r[5]), source: 'Meta Ad', u: BigInt(t) }));
  await db.lead.createMany({ data: leads });
  const acts = [];
  leads.forEach((l, i) => {
    const o = OWNERS[l.waNumberIndex];
    acts.push({ id: 'c' + i, leadId: l.id, type: 'chat', text: 'Meta ad se enquiry aayi, rate puchha', recordingUrl: '', source: 'manual', byId: U[o].id, byName: o, at: new Date(t - 864e5 * (5 - i % 4)), u: BigInt(t) });
    if (i % 2 === 0) acts.push({ id: 'k' + i, leadId: l.id, type: 'call', text: 'Call par requirement samjhi, demo ka time maanga', recordingUrl: '', source: 'manual', byId: U[o].id, byName: o, at: new Date(t - 864e5 * (3 - i % 3)), u: BigInt(t) });
  });
  await db.activity.createMany({ data: acts });
  await db.document.createMany({ data: [{ id: 'd1', leadId: 'l4', type: 'Estimate', amount: 90000, status: 'Converted', at: new Date(), u: BigInt(t) }, { id: 'd2', leadId: 'l4', type: 'Invoice', amount: 90000, status: 'Sent', at: new Date(), u: BigInt(t) }] });
  console.log('Demo data bhar diya: 8 leads, ' + acts.length + ' activities, 2 documents');
  done();
})().catch(e => { console.error(e); process.exit(1); });
function done() {
  console.log('\nLogin (password turant badal do!):\n  admin  : admin@' + DOM + ' / ' + ADMIN_PW + '\n  sales  : ' + OWNERS.map(n => n.toLowerCase() + '@' + DOM).join(', ') + ' / ' + SALES_PW);
  return db.$disconnect();
}

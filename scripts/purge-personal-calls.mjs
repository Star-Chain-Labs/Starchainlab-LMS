// Pehle se aayi un calls ko hatata hai jinka number kisi lead se juda nahi (personal calls).
// Default me sirf ginti dikhata hai. Delete karne ke liye: node --env-file=.env scripts/purge-personal-calls.mjs --yes
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
const calls = await db.call.findMany({
  where: { leadId: null },
  select: { id: true },
});
console.log(`Lead se na juri calls: ${calls.length}`);
if (process.argv.includes("--yes") && calls.length) {
  const ids = calls.map((c) => c.id);
  const j = await db.job.deleteMany({ where: { refId: { in: ids } } });
  const c = await db.call.deleteMany({ where: { id: { in: ids } } });
  console.log(`Hata diye: ${c.count} calls, ${j.count} jobs`);
} else
  console.log("Kuch delete nahi hua (dry run). --yes lagao to delete hoga.");
await db.$disconnect();

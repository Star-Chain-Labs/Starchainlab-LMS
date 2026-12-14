import { PrismaClient } from '@prisma/client';
const g = globalThis;
function make() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set (check .env)');
  return new PrismaClient();
}
// lazy: build ke waqt DB connect nahi hota
export const db = new Proxy({}, { get: (_, k) => { g.__scl_db ||= make(); return g.__scl_db[k]; } });

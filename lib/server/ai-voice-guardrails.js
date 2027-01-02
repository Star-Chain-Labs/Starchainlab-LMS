import { db as prisma } from '@/lib/server/db';
import { getAiVoiceConfig } from '@/lib/server/ai-voice-config';
import { redisGet, redisIncr, redisSet, redisSetNx } from '@/lib/server/upstash';

export function phone10(raw) {
  return String(raw || '').replace(/\D/g, '').slice(-10);
}

export function normalizePhoneE164(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  const p10 = digits.slice(-10);
  return p10.length === 10 ? `+91${p10}` : '';
}

export function getIstDateAndMinutes(now = new Date()) {
  const ist = new Date(now.getTime() + 330 * 60000);
  const dateStr = ist.toISOString().slice(0, 10);
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return { dateStr, minutes };
}

function parseHHMM(hhmm, fallbackMin) {
  const m = String(hhmm || '').match(/^(\d{2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : fallbackMin;
}

// Insaan ke shuru kiye call: purana lock / cooldown redial ko na roke
const HUMAN_TRIGGERS = ['client_request', 'manual', 'auto_queue'];

export async function canPlaceAiCall({ phone, trigger = 'manual', forceTest = false }) {
  const p10 = phone10(phone);
  if (p10.length !== 10) return { allowed: false, reason: 'invalid_phone' };

  const cfg = await getAiVoiceConfig();
  if (!cfg.enabled || cfg.killSwitch) return { allowed: false, reason: 'kill_switch_active', cfg };

  const lead = await prisma.lead.findUnique({ where: { phone: p10 }, select: { id: true, optedOut: true, doNotCall: true, aiWaPaused: true } }).catch(() => null);
  if (lead?.optedOut || lead?.doNotCall) return { allowed: false, reason: 'opted_out', cfg };

  if (!forceTest) {
    const { dateStr, minutes } = getIstDateAndMinutes();
    const startMin = parseHHMM(cfg.hoursStart, 600);
    const endMin = parseHHMM(cfg.hoursEnd, 1200);
    if (minutes < startMin || minutes > endMin) {
      return { allowed: false, reason: 'outside_calling_hours', cfg };
    }

    // Client ne khud call maangi ho to purana lock na roke; line busy hai ya nahi, ye calling service check karta hai
    if (!HUMAN_TRIGGERS.includes(trigger)) {
      const activeLock = await redisGet(`ai_call:active:${p10}`);
      if (activeLock) return { allowed: false, reason: 'call_already_active', cfg };
    }

    // Cooldown sirf automatic calls (missed call) par; daily cap, hours, opt-out sab par
    if (!HUMAN_TRIGGERS.includes(trigger)) {
      const cooldown = await redisGet(`ai_call:cooldown:${p10}`);
      if (cooldown) return { allowed: false, reason: 'cooldown_active', cfg };
    }

    const leadCount = Number((await redisGet(`ai_call:daily_lead:${dateStr}:${p10}`)) || 0);
    const leadCap = HUMAN_TRIGGERS.includes(trigger) ? Math.max(10, cfg.dailyCapPerLead) : cfg.dailyCapPerLead;
    if (leadCount >= leadCap) return { allowed: false, reason: 'daily_lead_cap', cfg };

    const globalCount = Number((await redisGet(`ai_call:daily_global:${dateStr}`)) || 0);
    if (globalCount >= cfg.dailyGlobalCap) return { allowed: false, reason: 'daily_global_cap', cfg };
  }

  return { allowed: true, reason: 'ok', leadId: lead?.id || '', phone: p10, trigger, cfg };
}

export async function acquireCallRequestDedupe(phone, ttlSec = 30) {
  const p10 = phone10(phone);
  if (p10.length !== 10) return false;
  const res = await redisSetNx(`ai_call:req_dedupe:${p10}`, '1', ttlSec);
  return res === 'OK';
}

export async function markAiCallStarted(phone, callId) {
  const p10 = phone10(phone);
  if (p10.length !== 10) return;
  const cfg = await getAiVoiceConfig();
  const { dateStr } = getIstDateAndMinutes();
  await redisSet(`ai_call:active:${p10}`, callId, cfg.maxCallDurationSec || 600);
  await redisSet(`ai_call:cooldown:${p10}`, callId, (cfg.cooldownMinutes || 15) * 60);
  await redisIncr(`ai_call:daily_lead:${dateStr}:${p10}`, 86400);
  await redisIncr(`ai_call:daily_global:${dateStr}`, 86400);
}

export async function markAiCallEnded(phone) {
  const p10 = phone10(phone);
  if (p10.length !== 10) return;
  await redisSet(`ai_call:active:${p10}`, '', 1);
}

/**
 * Missed call threshold check: default 2 missed calls within 45 min with no rep pickup -> 1 AI callback.
 * Normalises numbers to +91XXXXXXXXXX format and deduplicates via atomic SET NX lock.
 */
export async function recordMissedCallAndCheckTrigger({ phone }) {
  const e164 = normalizePhoneE164(phone);
  const p10 = phone10(e164);
  if (!e164 || p10.length !== 10) return { shouldTrigger: false, count: 0, threshold: 2, phone: '' };
  const cfg = await getAiVoiceConfig();
  const threshold = Math.max(1, Number(cfg.missedCallThreshold || 2));
  const windowSec = (cfg.missedCallWindowMin || 45) * 60;
  const count = await redisIncr(`ai_call:missed:${e164}`, windowSec);
  if (count < threshold) {
    return { shouldTrigger: false, count, threshold, phone: e164 };
  }
  const locked = await redisSetNx(`ai_call:missed_triggered:${e164}`, '1', windowSec);
  return { shouldTrigger: locked === 'OK', count, threshold, phone: e164 };
}

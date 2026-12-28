import { db as prisma } from '@/lib/server/db';
import { getAiVoiceConfig } from '@/lib/server/ai-voice-config';
import { redisGet, redisIncr, redisSet, redisSetNx } from '@/lib/server/upstash';

export function phone10(raw) {
  return String(raw || '').replace(/\D/g, '').slice(-10);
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

export async function canPlaceAiCall({ phone, trigger = 'manual', forceTest = false }) {
  const p10 = phone10(phone);
  if (p10.length !== 10) return { allowed: false, reason: 'invalid_phone' };

  const cfg = await getAiVoiceConfig();
  if (!cfg.enabled || cfg.killSwitch) return { allowed: false, reason: 'kill_switch_active', cfg };

  const lead = await prisma.lead.findUnique({ where: { phone: p10 }, select: { id: true, optedOut: true, aiWaPaused: true } }).catch(() => null);
  if (lead?.optedOut) return { allowed: false, reason: 'opted_out', cfg };

  if (!forceTest) {
    const { dateStr, minutes } = getIstDateAndMinutes();
    const startMin = parseHHMM(cfg.hoursStart, 600);
    const endMin = parseHHMM(cfg.hoursEnd, 1200);
    if (minutes < startMin || minutes > endMin) {
      return { allowed: false, reason: 'outside_calling_hours', cfg };
    }

    const activeLock = await redisGet(`ai_call:active:${p10}`);
    if (activeLock) return { allowed: false, reason: 'call_already_active', cfg };

    const cooldown = await redisGet(`ai_call:cooldown:${p10}`);
    if (cooldown) return { allowed: false, reason: 'cooldown_active', cfg };

    const leadCount = Number((await redisGet(`ai_call:daily_lead:${dateStr}:${p10}`)) || 0);
    if (leadCount >= cfg.dailyCapPerLead) return { allowed: false, reason: 'daily_lead_cap', cfg };

    const globalCount = Number((await redisGet(`ai_call:daily_global:${dateStr}`)) || 0);
    if (globalCount >= cfg.dailyGlobalCap) return { allowed: false, reason: 'daily_global_cap', cfg };
  }

  return { allowed: true, reason: 'ok', leadId: lead?.id || '', phone: p10, trigger, cfg };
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
 * Missed call threshold check: default 3 missed calls within 45 min with no rep pickup -> 1 AI callback.
 * Five missed calls in 1 minute only triggers ONE callback due to the atomic SET NX lock.
 */
export async function recordMissedCallAndCheckTrigger({ phone }) {
  const p10 = phone10(phone);
  if (p10.length !== 10) return { shouldTrigger: false, count: 0 };
  const cfg = await getAiVoiceConfig();
  const windowSec = (cfg.missedCallWindowMin || 45) * 60;
  const count = await redisIncr(`ai_call:missed:${p10}`, windowSec);
  if (count < (cfg.missedCallThreshold || 3)) {
    return { shouldTrigger: false, count, threshold: cfg.missedCallThreshold || 3 };
  }
  const locked = await redisSetNx(`ai_call:missed_triggered:${p10}`, '1', windowSec);
  return { shouldTrigger: locked === 'OK', count, threshold: cfg.missedCallThreshold || 3 };
}

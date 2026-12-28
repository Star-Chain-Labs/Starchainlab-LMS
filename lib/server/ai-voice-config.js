import { db as prisma } from '@/lib/server/db';

const SETTING_KEY = 'ai_voice_config';

export const DEFAULT_AI_VOICE_CONFIG = {
  enabled: true,
  killSwitch: false,
  escalationNumber: '',
  backupEscalationNumber: '',
  shareableNumber: '',
  seniorName: '',
  shareableHoursStart: '10:00',
  shareableHoursEnd: '20:00',
  hoursStart: '10:00',
  hoursEnd: '20:00',
  cooldownMinutes: 15,
  dailyCapPerLead: 3,
  dailyGlobalCap: 100,
  missedCallThreshold: 2,
  missedCallWindowMin: 45,
  activePromptVersion: 'v1.0',
  rolloutPercent: 100,
  maxCallDurationSec: 600,
  voiceName: 'sarvam-bulbul-v3-priya',
  geminiVoiceName: 'Kore',
  voiceEngine: 'sarvam_cascade', // sarvam_cascade | gemini_live
  monthlyBudgetUsd: 50,
};

function parseJson(raw, fallback = null) {
  if (!raw) return fallback;
  if (typeof raw === 'object') return raw;
  try { return JSON.parse(raw); } catch { return fallback; }
}

export async function getAiVoiceConfig() {
  const row = await prisma.setting.findUnique({ where: { key: SETTING_KEY } }).catch(() => null);
  const saved = parseJson(row?.value, {});
  return { ...DEFAULT_AI_VOICE_CONFIG, ...(saved && typeof saved === 'object' ? saved : {}) };
}

export async function saveAiVoiceConfig(patch) {
  const current = await getAiVoiceConfig();
  const next = { ...current };
  const cleanPhone = v => String(v || '').replace(/\D/g, '').slice(-10);

  if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled;
  if (typeof patch.killSwitch === 'boolean') next.killSwitch = patch.killSwitch;
  if (patch.escalationNumber !== undefined) next.escalationNumber = cleanPhone(patch.escalationNumber);
  if (patch.backupEscalationNumber !== undefined) next.backupEscalationNumber = cleanPhone(patch.backupEscalationNumber);
  if (patch.shareableNumber !== undefined) next.shareableNumber = cleanPhone(patch.shareableNumber);
  if (typeof patch.seniorName === 'string') next.seniorName = patch.seniorName.trim().slice(0, 60);
  if (typeof patch.shareableHoursStart === 'string' && /^\d{2}:\d{2}$/.test(patch.shareableHoursStart)) next.shareableHoursStart = patch.shareableHoursStart;
  if (typeof patch.shareableHoursEnd === 'string' && /^\d{2}:\d{2}$/.test(patch.shareableHoursEnd)) next.shareableHoursEnd = patch.shareableHoursEnd;
  if (typeof patch.voiceEngine === 'string' && ['sarvam_cascade', 'gemini_live'].includes(patch.voiceEngine)) next.voiceEngine = patch.voiceEngine;
  if (Number.isFinite(Number(patch.monthlyBudgetUsd))) next.monthlyBudgetUsd = Math.max(1, Math.min(10000, Number(patch.monthlyBudgetUsd)));
  if (patch.testClientNumber !== undefined) next.testClientNumber = cleanPhone(patch.testClientNumber);
  if (typeof patch.hoursStart === 'string' && /^\d{2}:\d{2}$/.test(patch.hoursStart)) next.hoursStart = patch.hoursStart;
  if (typeof patch.hoursEnd === 'string' && /^\d{2}:\d{2}$/.test(patch.hoursEnd)) next.hoursEnd = patch.hoursEnd;
  if (Number.isFinite(Number(patch.cooldownMinutes))) next.cooldownMinutes = Math.max(1, Math.min(1440, Number(patch.cooldownMinutes)));
  if (Number.isFinite(Number(patch.dailyCapPerLead))) next.dailyCapPerLead = Math.max(1, Math.min(20, Number(patch.dailyCapPerLead)));
  if (Number.isFinite(Number(patch.dailyGlobalCap))) next.dailyGlobalCap = Math.max(1, Math.min(5000, Number(patch.dailyGlobalCap)));
  if (Number.isFinite(Number(patch.missedCallThreshold))) next.missedCallThreshold = Math.max(2, Math.min(10, Number(patch.missedCallThreshold)));
  if (Number.isFinite(Number(patch.missedCallWindowMin))) next.missedCallWindowMin = Math.max(5, Math.min(240, Number(patch.missedCallWindowMin)));
  if (typeof patch.activePromptVersion === 'string' && patch.activePromptVersion.trim()) next.activePromptVersion = patch.activePromptVersion.trim().slice(0, 32);
  if (Number.isFinite(Number(patch.rolloutPercent))) next.rolloutPercent = Math.max(0, Math.min(100, Number(patch.rolloutPercent)));

  const encoded = JSON.stringify(next);
  await prisma.setting.upsert({
    where: { key: SETTING_KEY },
    create: { key: SETTING_KEY, value: encoded },
    update: { value: encoded },
  });
  return next;
}

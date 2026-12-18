import { db } from './db';
import { waMissing, testWhatsApp } from './whatsapp';
import { testCallyzer, testDrive, testWhisper, testGemini, testSheet } from './ext';
import { testMeta } from './meta';
import { mailMissing, testMail } from './mail';
import { getAdminGmailUser } from './gmail';
import { testSarvam } from './sarvam';
import { exotelMissing, testExotel } from './exotel';
const has = ks => ks.filter(k => !(process.env[k] || '').trim());
const TASK = { meta_ads: 'meta', sheet: 'sheet', callyzer: 'callyzer', drive: 'drive' };
export async function integrationStatus() {
  const [hasCzDb, hasWaDb] = await Promise.all([
    db.waNumber.findFirst({ where: { active: true, NOT: { callyzerApiKey: '' } }, select: { id: true } }),
    db.waNumber.findFirst({ where: { active: true, NOT: { phoneNumberId: '' } }, select: { id: true } }),
  ]);
  const gm = await getAdminGmailUser().catch(() => null);
  const rows = [
    ['whatsapp', 'WhatsApp Cloud API', [...waMissing(), ...(hasWaDb ? [] : has(['WHATSAPP_PHONE_NUMBER_IDS']))]],
    ['meta_ads', 'Meta Marketing API', has(['META_ACCESS_TOKEN', 'META_AD_ACCOUNT_ID'])],
    ['sheet', 'Google Sheet (sync)', has(['GOOGLE_SERVICE_ACCOUNT_JSON', 'GOOGLE_SHEET_ID'])],
    ['callyzer', 'Callyzer', hasCzDb ? [] : has(['CALLYZER_API_KEY'])],
    ['drive', 'Google Drive', has(['GOOGLE_SERVICE_ACCOUNT_JSON', 'GOOGLE_DRIVE_FOLDER_ID'])],
    ['whisper', 'Whisper (self-hosted)', has(['WHISPER_URL'])],
    ['gemini', 'Gemini Flash (summary)', has(['GEMINI_API_KEY'])],
    ['sarvam', 'Sarvam AI (Calling)', has(['SARVAM_API_KEY'])],
    ['exotel', 'Exotel (Cloud Calling)', exotelMissing()],
    ['email', 'Email (Gmail / Invoices)', gm ? [] : mailMissing()]];
  const sid = (process.env.GOOGLE_SHEET_ID || '').trim();
  const did = (process.env.GOOGLE_DRIVE_FOLDER_ID || '').trim();
  return rows.map(([key, name, missing]) => ({
    key,
    name,
    connected: !missing.length,
    missing,
    task: TASK[key] || '',
    ...(key === 'sheet' && sid ? { url: `https://docs.google.com/spreadsheets/d/${sid}/edit` } : {}),
    ...(key === 'drive' && did ? { url: `https://drive.google.com/drive/folders/${did}` } : {}),
  }));
}
const T = { meta_ads: testMeta, sheet: testSheet, whatsapp: testWhatsApp, callyzer: testCallyzer, drive: testDrive, whisper: testWhisper, gemini: testGemini, sarvam: testSarvam, exotel: testExotel, email: testMail };
export async function testIntegration(key) {
  if (T[key]) return T[key]();
  const s = integrationStatus().find(x => x.key === key); if (!s) return { ok: false, error: 'Unknown integration' };
  return s.connected ? { ok: false, error: 'Test for this integration is not implemented yet' } : { ok: false, error: 'Not connected: ' + s.missing.join(', ') };
}

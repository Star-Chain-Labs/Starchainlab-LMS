import 'dotenv/config';

const key = (process.env.SARVAM_API_KEY || '').trim();
if (!key) {
  console.error('SARVAM_API_KEY is missing in .env');
  process.exit(1);
}

const r = await fetch('https://api.sarvam.ai/v2/chat/completions', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'api-subscription-key': key,
  },
  body: JSON.stringify({
    model: process.env.SARVAM_MODEL || 'sarvam-105b-conversations',
    messages: [{ role: 'user', content: 'Namaste! Introduce StarChain Labs CRM in one short line.' }],
    temperature: 0.7,
    max_tokens: 100,
  }),
});

const data = await r.json().catch(() => null);
if (!r.ok) {
  console.error('Sarvam error:', r.status, data?.error?.message || data);
  process.exit(1);
}
console.log(data?.choices?.[0]?.message?.content || '');

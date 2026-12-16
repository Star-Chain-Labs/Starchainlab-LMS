import { ApiError } from './util';

const env = k => (process.env[k] || '').trim();

export const sarvamReady = () => !!env('SARVAM_API_KEY');

export async function sarvamChat({ messages, temperature = 0.6, maxTokens = 350 }) {
  const key = env('SARVAM_API_KEY');
  if (!key) throw new ApiError(503, 'Not connected: SARVAM_API_KEY is missing in .env');
  const model = env('SARVAM_MODEL') || 'sarvam-105b-conversations';
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 30000);
  try {
    const r = await fetch('https://api.sarvam.ai/v2/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': key,
      },
      body: JSON.stringify({ model, messages, temperature, max_tokens: maxTokens }),
      signal: c.signal,
      cache: 'no-store',
    });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new ApiError(502, j?.error?.message || j?.message || `Sarvam error (${r.status})`);
    const reply = String(j?.choices?.[0]?.message?.content || '').trim();
    if (!reply) throw new ApiError(502, 'Sarvam AI returned an empty response');
    return { reply, model };
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(502, e?.name === 'AbortError' ? 'Sarvam AI request timed out' : 'Unable to connect to Sarvam AI');
  } finally {
    clearTimeout(t);
  }
}

export async function sarvamSummary(prompt) {
  const { reply } = await sarvamChat({
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.2,
    maxTokens: 600,
  });
  return reply;
}

const MIME_BY_EXT = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  webm: 'audio/webm',
  aac: 'audio/aac',
  flac: 'audio/flac',
  amr: 'audio/amr',
};

const audioMime = name => MIME_BY_EXT[String(name || '').split('.').pop().toLowerCase()] || 'audio/mpeg';

function formatSarvamTranscript(j) {
  const entries = j?.diarized_transcript?.entries;
  if (Array.isArray(entries) && entries.length) {
    return entries
      .map(e => {
        const sp = e?.speaker_id !== undefined && e?.speaker_id !== null ? `Person ${Number(e.speaker_id) + 1 || e.speaker_id}` : 'Speaker';
        const txt = String(e?.transcript || '').trim();
        return txt ? `${sp}: ${txt}` : '';
      })
      .filter(Boolean)
      .join('\n');
  }
  return String(j?.transcript || '').trim();
}

async function sarvamBatchTranscribe(buf, name, { mode, languageCode, key }) {
  const safeName = String(name || 'call.mp3').replace(/[^a-zA-Z0-9._-]/g, '_');
  const headers = { 'Content-Type': 'application/json', 'api-subscription-key': key };
  const initRes = await fetch('https://api.sarvam.ai/speech-to-text/job/v1', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      job_parameters: {
        model: 'saaras:v4',
        mode,
        language_code: languageCode || 'unknown',
        with_diarization: true,
      },
    }),
    cache: 'no-store',
  });
  const initJson = await initRes.json().catch(() => null);
  if (!initRes.ok || !initJson?.job_id) {
    throw new ApiError(502, initJson?.error?.message || initJson?.message || `Sarvam batch init failed (${initRes.status})`);
  }
  const jobId = initJson.job_id;

  const upUrlRes = await fetch('https://api.sarvam.ai/speech-to-text/job/v1/upload-files', {
    method: 'POST',
    headers,
    body: JSON.stringify({ job_id: jobId, files: [safeName] }),
    cache: 'no-store',
  });
  const upUrlJson = await upUrlRes.json().catch(() => null);
  const upEntry = upUrlJson?.upload_urls?.[safeName];
  const uploadUrl = typeof upEntry === 'string' ? upEntry : upEntry?.file_url;
  if (!upUrlRes.ok || !uploadUrl) {
    throw new ApiError(502, upUrlJson?.error?.message || 'Sarvam batch upload URL failed');
  }

  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'x-ms-blob-type': 'BlockBlob', 'Content-Type': audioMime(safeName) },
    body: buf,
  });
  if (!putRes.ok) throw new ApiError(502, `Sarvam audio upload failed (${putRes.status})`);

  const startRes = await fetch(`https://api.sarvam.ai/speech-to-text/job/v1/${encodeURIComponent(jobId)}/start`, {
    method: 'POST',
    headers: { 'api-subscription-key': key },
    cache: 'no-store',
  });
  if (!startRes.ok) throw new ApiError(502, `Sarvam batch start failed (${startRes.status})`);

  let outFile = `${safeName}.json`;
  for (let i = 0; i < 45; i++) {
    await new Promise(r => setTimeout(r, 2500));
    const stRes = await fetch(`https://api.sarvam.ai/speech-to-text/job/v1/${encodeURIComponent(jobId)}/status`, {
      headers: { 'api-subscription-key': key },
      cache: 'no-store',
    });
    const stJson = await stRes.json().catch(() => null);
    const state = String(stJson?.job_state || '');
    if (state === 'Failed') {
      throw new ApiError(502, stJson?.error_message || 'Sarvam batch transcription failed');
    }
    if (state === 'Completed') {
      const outs = stJson?.job_details?.[0]?.outputs;
      if (Array.isArray(outs) && outs[0]?.file_name) outFile = outs[0].file_name;
      break;
    }
    if (i === 44) throw new ApiError(504, 'Sarvam transcription timed out');
  }

  const dlUrlRes = await fetch('https://api.sarvam.ai/speech-to-text/job/v1/download-files', {
    method: 'POST',
    headers,
    body: JSON.stringify({ job_id: jobId, files: [outFile] }),
    cache: 'no-store',
  });
  const dlUrlJson = await dlUrlRes.json().catch(() => null);
  const dlEntry = dlUrlJson?.download_urls?.[outFile];
  const dlUrl = typeof dlEntry === 'string' ? dlEntry : dlEntry?.file_url;
  if (!dlUrlRes.ok || !dlUrl) throw new ApiError(502, 'Sarvam batch download URL failed');

  const outRes = await fetch(dlUrl, { cache: 'no-store' });
  const outJson = await outRes.json().catch(() => null);
  const transcript = formatSarvamTranscript(outJson);
  if (!transcript) throw new ApiError(502, 'Sarvam returned an empty transcript');
  return { transcript, languageCode: outJson?.language_code || null };
}

export async function sarvamTranscribe(buf, name = 'call.mp3', { mode = 'transcribe', languageCode = 'unknown', duration = 0 } = {}) {
  const key = env('SARVAM_API_KEY');
  if (!key) throw new ApiError(503, 'Not connected: SARVAM_API_KEY is missing in .env');
  if (!buf?.length) throw new ApiError(400, 'Audio file is empty');

  if (duration > 28) {
    return sarvamBatchTranscribe(buf, name, { mode, languageCode, key });
  }

  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: audioMime(name) }), name);
  fd.append('model', 'saaras:v4');
  fd.append('mode', mode);
  if (languageCode) fd.append('language_code', languageCode);

  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 45000);
  try {
    const r = await fetch('https://api.sarvam.ai/speech-to-text', {
      method: 'POST',
      headers: { 'api-subscription-key': key },
      body: fd,
      signal: c.signal,
      cache: 'no-store',
    });
    const j = await r.json().catch(() => null);
    if (!r.ok) {
      const msg = String(j?.error?.message || j?.message || '');
      if (r.status === 400 || r.status === 413 || /30\s*sec|duration|too long|limit/i.test(msg)) {
        return sarvamBatchTranscribe(buf, name, { mode, languageCode, key });
      }
      throw new ApiError(502, msg || `Sarvam STT error (${r.status})`);
    }
    const transcript = formatSarvamTranscript(j);
    if (!transcript) throw new ApiError(502, 'Sarvam returned an empty transcript');
    return { transcript, languageCode: j?.language_code || null };
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(502, e?.name === 'AbortError' ? 'Sarvam STT request timed out' : 'Unable to connect to Sarvam STT');
  } finally {
    clearTimeout(t);
  }
}

export async function sarvamTTS(text, { targetLanguageCode = 'hi-IN', speaker = 'priya', pace = 1.0 } = {}) {
  const key = env('SARVAM_API_KEY');
  if (!key) throw new ApiError(503, 'Not connected: SARVAM_API_KEY is missing in .env');
  const clean = String(text || '').replace(/[*_#`~>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);
  if (!clean) throw new ApiError(400, 'TTS text is empty');

  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 30000);
  try {
    const r = await fetch('https://api.sarvam.ai/text-to-speech', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': key,
      },
      body: JSON.stringify({
        inputs: [clean],
        target_language_code: targetLanguageCode || 'hi-IN',
        speaker: speaker || 'priya',
        model: 'bulbul:v3',
        speech_sample_rate: 22050,
        pace,
      }),
      signal: c.signal,
      cache: 'no-store',
    });
    const j = await r.json().catch(() => null);
    const audioBase64 = j?.audios?.[0];
    if (!r.ok || !audioBase64) {
      throw new ApiError(502, j?.error?.message || j?.message || `Sarvam TTS error (${r.status})`);
    }
    return { audioBase64, mime: 'audio/wav' };
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(502, e?.name === 'AbortError' ? 'Sarvam TTS timed out' : 'Unable to connect to Sarvam TTS');
  } finally {
    clearTimeout(t);
  }
}

export async function testSarvam() {
  if (!sarvamReady()) return { ok: false, error: 'Not connected: SARVAM_API_KEY is missing' };
  try {
    const { model } = await sarvamChat({
      messages: [{ role: 'user', content: 'Reply with: ok' }],
      temperature: 0.1,
      maxTokens: 10,
    });
    return { ok: true, detail: `Model: ${model}` };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

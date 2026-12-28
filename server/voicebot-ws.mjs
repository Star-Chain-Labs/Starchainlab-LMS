import 'dotenv/config';
import http from 'http';
import WebSocket, { WebSocketServer } from 'ws';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const PORT = Number(process.env.VOICEBOT_WS_PORT || 8080);
const SARVAM_KEY = (process.env.SARVAM_API_KEY || '').trim();
const SARVAM_MODEL = (process.env.SARVAM_MODEL || 'sarvam-105b-conversations').trim();

const CHUNK_SIZE = 3200; // 100ms @ 8kHz 16-bit mono PCM (multiple of 320 bytes)

function capTwoSentences(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  const sents = clean.split(/(?<=[।.?!])\s+/).filter(Boolean);
  return sents.slice(0, 2).join(' ').slice(0, 220);
}

function parseAction(text) {
  const raw = String(text || '').trim();
  const m = raw.match(/\[ACTION:(TRANSFER|NOT_INTERESTED|OPT_OUT|CALLBACK)(?::([^\]]+))?\]/i);
  const clean = capTwoSentences(raw.replace(/\[ACTION:[^\]]+\]/gi, '').trim());
  return { clean, action: m ? m[1].toUpperCase() : '', param: m?.[2]?.trim() || '' };
}

async function sarvamReply({ systemPrompt, history, userText }) {
  if (!SARVAM_KEY) return { clean: 'Namaste, abhi AI service unavailable hai.', action: 'NOT_INTERESTED', param: '' };
  const messages = [
    { role: 'system', content: systemPrompt },
    ...history.slice(-10),
    { role: 'user', content: userText },
  ];
  const r = await fetch('https://api.sarvam.ai/v2/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'api-subscription-key': SARVAM_KEY },
    body: JSON.stringify({ model: SARVAM_MODEL, messages, temperature: 0.5, max_tokens: 140 }),
  });
  const j = await r.json().catch(() => null);
  const content = String(j?.choices?.[0]?.message?.content || '').trim();
  return parseAction(content || 'Kripya apni software requirement batayein.');
}

function sendPcmToExotel(exotelWs, streamSid, pcmBuf, isInterrupted, sampleRate = 8000) {
  if (!pcmBuf?.length || isInterrupted() || exotelWs.readyState !== WebSocket.OPEN) return;
  const frameAlign = Math.max(320, Math.round(sampleRate * 2 * 0.02)); // 20ms boundary
  const chunkSize = frameAlign * 5; // 100ms per media event
  for (let offset = 0; offset < pcmBuf.length; offset += chunkSize) {
    if (isInterrupted() || exotelWs.readyState !== WebSocket.OPEN) break;
    let slice = pcmBuf.subarray(offset, offset + chunkSize);
    if (slice.length % frameAlign !== 0) {
      const padded = Buffer.alloc(Math.ceil(slice.length / frameAlign) * frameAlign);
      slice.copy(padded);
      slice = padded;
    }
    exotelWs.send(
      JSON.stringify({
        event: 'media',
        stream_sid: streamSid,
        media: { payload: slice.toString('base64') },
      })
    );
  }
  if (!isInterrupted() && exotelWs.readyState === WebSocket.OPEN) {
    exotelWs.send(JSON.stringify({ event: 'mark', stream_sid: streamSid, mark: { name: 'turn_' + Date.now() } }));
  }
}

async function streamSarvamTts(text, exotelWs, streamSid, state) {
  if (!SARVAM_KEY || !text) return;
  state.botSpeaking = true;
  const turnId = ++state.ttsTurnId;
  const isInterrupted = () => state.closed || turnId !== state.ttsTurnId;
  const sr = [8000, 16000, 24000].includes(Number(state.sampleRate)) ? Number(state.sampleRate) : 8000;

  await new Promise(resolve => {
    const ttsWs = new WebSocket('wss://api.sarvam.ai/text-to-speech/ws?model=bulbul:v3', {
      headers: { 'Api-Subscription-Key': SARVAM_KEY },
    });
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      try { ttsWs.close(); } catch {}
      if (turnId === state.ttsTurnId) state.botSpeaking = false;
      resolve();
    };

    ttsWs.on('open', () => {
      if (isInterrupted()) return finish();
      ttsWs.send(JSON.stringify({
        type: 'config',
        data: { target_language_code: 'hi-IN', speaker: 'priya', output_audio_codec: 'linear16', speech_sample_rate: sr },
      }));
      ttsWs.send(JSON.stringify({ type: 'text', data: { text } }));
      ttsWs.send(JSON.stringify({ type: 'flush' }));
    });

    ttsWs.on('message', raw => {
      if (isInterrupted()) return finish();
      try {
        const msg = JSON.parse(raw.toString());
        if (msg?.type === 'audio' && msg?.data?.audio) {
          sendPcmToExotel(exotelWs, streamSid, Buffer.from(msg.data.audio, 'base64'), isInterrupted, sr);
        } else if (msg?.type === 'event' && msg?.data?.event_type === 'final') {
          finish();
        }
      } catch {}
    });

    ttsWs.on('error', finish);
    ttsWs.on('close', finish);
    setTimeout(finish, 15000);
  });
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: true, service: 'exotel-sarvam-voicebot-ws' }));
});

const wss = new WebSocketServer({ server, path: '/ws/exotel' });

wss.on('connection', exotelWs => {
  const state = {
    streamSid: '',
    callSid: '',
    callId: '',
    lead: null,
    history: [],
    transcript: [],
    botSpeaking: false,
    ttsTurnId: 0,
    busy: false,
    closed: false,
    outcome: '',
    transferAgreed: false,
    callbackDate: '',
    optOut: false,
  };

  let sttWs = null;
  let company = (process.env.COMPANY_NAME || 'StarChain Labs').trim();
  let systemPrompt = '';

  const clearExotelAudio = () => {
    state.ttsTurnId++;
    state.botSpeaking = false;
    if (state.streamSid && exotelWs.readyState === WebSocket.OPEN) {
      exotelWs.send(JSON.stringify({ event: 'clear', stream_sid: state.streamSid }));
    }
  };

  const speakAndHandleAction = async ({ clean, action, param }) => {
    state.history.push({ role: 'assistant', content: clean });
    state.transcript.push(`AI: ${clean}`);
    await streamSarvamTts(clean, exotelWs, state.streamSid, state);

    if (action === 'TRANSFER') {
      state.outcome = 'agreed_transfer';
      state.transferAgreed = true;
      await persistSession();
      setTimeout(() => { try { exotelWs.close(); } catch {} }, 1200);
    } else if (action === 'NOT_INTERESTED' || action === 'OPT_OUT') {
      state.outcome = 'not_interested';
      if (action === 'OPT_OUT') state.optOut = true;
      await persistSession();
      setTimeout(() => { try { exotelWs.close(); } catch {} }, 1500);
    } else if (action === 'CALLBACK') {
      state.outcome = 'callback';
      state.callbackDate = param || '';
      await persistSession();
      setTimeout(() => { try { exotelWs.close(); } catch {} }, 1500);
    }
  };

  const persistSession = async () => {
    const transcriptStr = state.transcript.join('\n');
    try {
      let c = state.callId ? await prisma.call.findUnique({ where: { id: state.callId } }) : null;
      if (!c && state.callSid) c = await prisma.call.findUnique({ where: { callyzerId: 'exo_' + state.callSid } });
      if (c) {
        await prisma.call.update({
          where: { id: c.id },
          data: {
            transcript: transcriptStr || c.transcript,
            outcome: state.outcome || c.outcome,
            transferAgreed: state.transferAgreed || c.transferAgreed,
            summaryStatus: transcriptStr ? 'draft' : c.summaryStatus,
            u: BigInt(Date.now()),
          },
        });
      }
      if (state.lead?.id) {
        await prisma.lead.update({
          where: { id: state.lead.id },
          data: {
            aiCallOutcome: state.outcome || state.lead.aiCallOutcome,
            ...(state.optOut ? { optedOut: true } : {}),
            ...(state.callbackDate && /^\d{4}-\d{2}-\d{2}$/.test(state.callbackDate) ? { follow: state.callbackDate } : {}),
            u: BigInt(Date.now()),
          },
        });
      }
    } catch {}
  };

  const initContextAndStt = async () => {
    try {
      let c = state.callId ? await prisma.call.findUnique({ where: { id: state.callId }, include: { lead: true } }) : null;
      if (!c && state.callSid) c = await prisma.call.findUnique({ where: { callyzerId: 'exo_' + state.callSid }, include: { lead: true } });
      if (c?.lead) state.lead = c.lead;
      const catRow = await prisma.setting.findUnique({ where: { key: 'businessCatalog' } }).catch(() => null);
      if (catRow?.value) {
        try { const j = JSON.parse(catRow.value); if (j.company) company = j.company; } catch {}
      }
    } catch {}

    systemPrompt = [
      `You are a female AI calling assistant from ${company} speaking in natural Hinglish/Hindi (use feminine grammar: 'bol rahi hoon', 'kar rahi hoon', 'sakti hoon').`,
      `Keep every reply very short (at most 2 short spoken sentences, no markdown).`,
      `First greet ${state.lead?.name || 'the customer'}, say you are an AI assistant from ${company} calling about their software inquiry, and ask their requirement.`,
      `If they agree to talk to a sales specialist, append [ACTION:TRANSFER] at the end.`,
      `If they are not interested, say thank you politely and append [ACTION:NOT_INTERESTED] (or [ACTION:OPT_OUT] if they say never call again).`,
      `If they are busy and give a callback time/date, confirm politely and append [ACTION:CALLBACK:YYYY-MM-DD].`,
    ].join('\n');

    if (SARVAM_KEY) {
      const sr = [8000, 16000, 24000].includes(Number(state.sampleRate)) ? Number(state.sampleRate) : 8000;
      sttWs = new WebSocket(`wss://api.sarvam.ai/speech-to-text/ws?model=saaras:v4&language-code=hi-IN&input_audio_codec=pcm_s16le&sample_rate=${sr}&vad_signals=true`, {
        headers: { 'Api-Subscription-Key': SARVAM_KEY },
      });
      sttWs.on('message', async raw => {
        if (state.closed) return;
        try {
          const msg = JSON.parse(raw.toString());
          if (msg?.type === 'events' && msg?.data?.signal_type === 'START_SPEECH' && state.botSpeaking) {
            clearExotelAudio();
            return;
          }
          const txt = String(msg?.data?.transcript || msg?.transcript || '').trim();
          if (txt && !state.busy) {
            state.busy = true;
            if (state.botSpeaking) clearExotelAudio();
            state.transcript.push(`Customer: ${txt}`);
            state.history.push({ role: 'user', content: txt });
            const reply = await sarvamReply({ systemPrompt, history: state.history, userText: txt });
            await speakAndHandleAction(reply);
            state.busy = false;
          }
        } catch {
          state.busy = false;
        }
      });
    }

    const opening = await sarvamReply({
      systemPrompt,
      history: [],
      userText: `Start the call now with ${state.lead?.name || 'the customer'}.`,
    });
    await speakAndHandleAction(opening);
  };

  exotelWs.on('message', raw => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.event === 'start') {
        state.streamSid = msg.stream_sid || msg.start?.stream_sid || '';
        state.callSid = msg.start?.call_sid || '';
        state.callId = msg.start?.custom_parameters?.CustomField || msg.start?.custom_field || '';
        const rate = Number(msg.start?.media_format?.sample_rate || msg.media_format?.sample_rate || 8000);
        state.sampleRate = [8000, 16000, 24000].includes(rate) ? rate : 8000;
        initContextAndStt();
      } else if (msg.event === 'media' && msg.media?.payload && sttWs?.readyState === WebSocket.OPEN) {
        sttWs.send(JSON.stringify({
          audio: { data: msg.media.payload, sample_rate: state.sampleRate || 8000, encoding: 'audio/x-raw' },
        }));
      } else if (msg.event === 'mark') {
        state.lastHeardMark = msg.mark?.name || '';
      } else if (msg.event === 'stop') {
        state.closed = true;
        persistSession();
        try { sttWs?.close(); } catch {}
      }
    } catch {}
  });

  exotelWs.on('close', () => {
    state.closed = true;
    persistSession();
    try { sttWs?.close(); } catch {}
  });
});

server.listen(PORT, () => {
  console.log(`Exotel Sarvam Voicebot WebSocket listening on port ${PORT} (/ws/exotel)`);
});

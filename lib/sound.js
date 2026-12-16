'use client';

const KEY = 'crm_sound_on';
let ctx = null;
const bufs = new Map();
const loading = new Set();

function getCtx() {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) ctx = new AC();
  }
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

function loadBuf(url) {
  if (bufs.has(url) || loading.has(url) || typeof window === 'undefined') return;
  const c = getCtx();
  if (!c) return;
  loading.add(url);
  fetch(url)
    .then(r => r.arrayBuffer())
    .then(ab => c.decodeAudioData(ab))
    .then(buf => { bufs.set(url, buf); })
    .catch(() => {});
}

function playBuf(url, gain = 0.2, rate = 1, lp = 0) {
  if (!isSoundOn()) return;
  const c = getCtx();
  if (!c) return;
  const buf = bufs.get(url);
  if (!buf) { loadBuf(url); return; }
  const run = () => {
    try {
      const src = c.createBufferSource();
      src.buffer = buf;
      src.playbackRate.setValueAtTime(rate, c.currentTime);
      const g = c.createGain();
      g.gain.setValueAtTime(gain, c.currentTime);
      if (lp > 0) {
        const flt = c.createBiquadFilter();
        flt.type = 'lowpass';
        flt.frequency.setValueAtTime(lp, c.currentTime);
        src.connect(flt);
        flt.connect(g);
      } else {
        src.connect(g);
      }
      g.connect(c.destination);
      src.start(0);
    } catch {}
  };
  if (c.state === 'suspended') c.resume().then(run).catch(() => {});
  else run();
}

export function isSoundOn() {
  if (typeof window === 'undefined') return true;
  try { return localStorage.getItem(KEY) !== '0'; } catch { return true; }
}

export function setSoundOn(v) {
  try { localStorage.setItem(KEY, v ? '1' : '0'); } catch {}
}

function tone(f1, f2, dur, peak, lp = 1400, delay = 0) {
  if (!isSoundOn()) return;
  const c = getCtx();
  if (!c) return;
  const run = () => {
    try {
      const t = c.currentTime + delay;
      const osc = c.createOscillator();
      const flt = c.createBiquadFilter();
      const g = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f1, t);
      if (f2 !== f1) osc.frequency.exponentialRampToValueAtTime(f2, t + dur * 0.72);
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(lp, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(peak, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(flt);
      flt.connect(g);
      g.connect(c.destination);
      osc.start(t);
      osc.stop(t + dur + 0.01);
    } catch {}
  };
  if (c.state === 'suspended') c.resume().then(run).catch(() => {});
  else run();
}

export const playClick = () => tone(540, 720, 0.048, 0.042, 1400);
export const playScroll = () => playBuf('/sounds/scroll.mp3', 0.065, 0.85, 850);
export const playSidebar = expanded => playBuf('/sounds/sidebar.mp3', 0.16, expanded ? 1.05 : 0.85, 1400);
export const playResize = (grow = true) => playBuf('/sounds/resize.mp3', 0.06, grow ? 0.92 : 0.82, 900);
export const playKey = () => {
  if (!isSoundOn()) return;
  if (bufs.has('/sounds/key.mp3')) playBuf('/sounds/key.mp3', 0.22, 0.94 + Math.random() * 0.12, 2800);
  else { loadBuf('/sounds/key.mp3'); tone(420, 280, 0.028, 0.03, 1200); }
};
export const playClose = () => tone(460, 300, 0.07, 0.032, 1100);
export const playLogin = () => playBuf('/sounds/login.mp3', 0.24, 1);
export const playLogout = () => playBuf('/sounds/logout.mp3', 0.22, 1);
export const playReveal = () => {
  if (!isSoundOn()) return;
  const c = getCtx();
  if (!c || c.state !== 'running') return;
  tone(523.25, 523.25, 0.08, 0.018, 1300, 0);
  tone(587.33, 587.33, 0.09, 0.018, 1400, 0.055);
  tone(783.99, 783.99, 0.14, 0.02, 1500, 0.11);
};
export const playChart = () => {
  if (!isSoundOn()) return;
  const c = getCtx();
  if (!c || c.state !== 'running') return;
  tone(587.33, 587.33, 0.075, 0.018, 1300, 0);
  tone(739.99, 739.99, 0.085, 0.018, 1400, 0.055);
  tone(880, 880, 0.13, 0.02, 1500, 0.11);
};
export const playDelete = () => playBuf('/sounds/delete.mp3', 0.24, 1.15);
export const playSuccess = () => playBuf('/sounds/success.mp3', 0.2, 1, 2200);
export const playError = () => playBuf('/sounds/error.mp3', 0.18, 1, 1800);
export const playToggle = active => active
  ? (tone(480, 580, 0.065, 0.038, 1400, 0), tone(580, 700, 0.08, 0.036, 1500, 0.05))
  : (tone(580, 480, 0.065, 0.038, 1200, 0), tone(480, 390, 0.08, 0.034, 1000, 0.05));
export const playLead = () => {
  tone(523.25, 523.25, 0.09, 0.042, 1600, 0);
  tone(659.25, 659.25, 0.13, 0.04, 1600, 0.075);
};
export const playAdd = () => {
  tone(440, 440, 0.075, 0.036, 1500, 0);
  tone(554.37, 554.37, 0.08, 0.036, 1500, 0.06);
  tone(659.25, 659.25, 0.12, 0.038, 1600, 0.12);
};
export const playDownload = () => {
  tone(659.25, 659.25, 0.07, 0.036, 1500, 0);
  tone(523.25, 523.25, 0.075, 0.034, 1400, 0.06);
  tone(783.99, 783.99, 0.13, 0.04, 1700, 0.125);
};
export const playSync = () => {
  tone(349.23, 349.23, 0.24, 0.022, 1000, 0);
  tone(698.46, 698.46, 0.09, 0.032, 1800, 0);
  tone(880, 880, 0.1, 0.03, 1900, 0.065);
  tone(1046.5, 1046.5, 0.18, 0.032, 2000, 0.13);
};
export const playNotify = () => {
  tone(587.33, 587.33, 0.085, 0.038, 1600, 0);
  tone(880, 880, 0.14, 0.035, 1600, 0.075);
};
export const playNote = () => {
  tone(440, 520, 0.06, 0.038, 1300, 0);
  tone(587.33, 620, 0.09, 0.036, 1400, 0.05);
};
export function playSwoosh() {
  if (!isSoundOn()) return;
  const c = getCtx();
  if (!c) return;
  try {
    const t = c.currentTime;
    const dur = 0.24;
    const len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = buf;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.setValueAtTime(2.1, t);
    bp.frequency.setValueAtTime(950, t);
    bp.frequency.exponentialRampToValueAtTime(280, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.03, t + 0.045);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(c.destination);
    src.start(t);
    src.stop(t + dur + 0.01);
    tone(480, 250, 0.2, 0.016, 950, 0);
  } catch {}
}

export function installUiSounds() {
  if (typeof window === 'undefined') return () => {};
  let lastTick = 0;
  const lastPos = new WeakMap();

  const onClick = e => {
    const el = e.target?.closest?.('button,a,[role="button"],input[type="checkbox"],input[type="radio"],select,.crm-click,summary');
    if (!el || el.disabled || el.dataset?.sound === 'none' || /^\s*export\s*$/i.test(el.textContent || '')) return;
    if (el.matches('input[type="checkbox"]')) {
      playToggle(!!el.checked);
      return;
    }
    if (el.dataset?.sound === 'delete' || /\b(delete|remove)\b/i.test(el.getAttribute('aria-label') || el.textContent || '')) {
      playDelete();
      return;
    }
    playClick();
  };

  const onScroll = e => {
    const tgt = e.target === document ? document.documentElement : e.target;
    if (!tgt || typeof tgt.scrollTop !== 'number') return;
    const top = tgt.scrollTop, left = tgt.scrollLeft || 0;
    const maxY = tgt.scrollHeight - tgt.clientHeight, maxX = tgt.scrollWidth - tgt.clientWidth;
    const prev = lastPos.get(tgt);
    lastPos.set(tgt, { top, left });
    if (!prev) return;
    const movedY = maxY > 2 && top > 2 && top < maxY - 2 && Math.abs(top - prev.top) >= 14;
    const movedX = maxX > 2 && left > 2 && left < maxX - 2 && Math.abs(left - prev.left) >= 14;
    if (!movedY && !movedX) return;
    const now = performance.now();
    if (now - lastTick < 85) return;
    lastTick = now;
    playScroll();
  };

  const onKey = e => {
    if (e.repeat) return;
    if (e.key === 'Escape' || e.key === 'Esc' || e.keyCode === 27) {
      if (document.querySelector('.crm-ov,.crm-bell-drop,.crm-search-drop,.crm-cc-drop,.sidebar.open,.crm-callbar')) playClose();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key && e.key.length > 1 && !['Backspace', 'Enter', ' '].includes(e.key)) return;
    const t = e.target;
    if (!t || t.disabled || t.readOnly) return;
    const isInp = t.isContentEditable || t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|reset|file|range|color)$/i.test(t.type || 'text'));
    if (isInp) playKey();
  };

  document.addEventListener('click', onClick, true);
  document.addEventListener('scroll', onScroll, true);
  document.addEventListener('keydown', onKey, true);
  loadBuf('/sounds/scroll.mp3');
  loadBuf('/sounds/sidebar.mp3');
  loadBuf('/sounds/resize.mp3');
  loadBuf('/sounds/delete.mp3');
  loadBuf('/sounds/login.mp3');
  loadBuf('/sounds/logout.mp3');
  loadBuf('/sounds/key.mp3');
  loadBuf('/sounds/success.mp3');
  loadBuf('/sounds/error.mp3');
  return () => {
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('scroll', onScroll, true);
    document.removeEventListener('keydown', onKey, true);
  };
}

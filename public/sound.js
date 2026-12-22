// Match sounds made with the Web Audio API, so there are no audio files to load.
// Sounds start only after the player's first tap or key press (browser autoplay rules)
// and can be turned off with the speaker button; the choice is kept in localStorage.
const KEY = 'fw-sound';
let ctx = null, master = null;
export const soundOn = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };
export function setSound(on) { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch {} if (master) master.gain.value = on ? 0.5 : 0; }

function audio() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = soundOn() ? 0.5 : 0;
  master.connect(ctx.destination);
  return ctx;
}
// Unlock audio on the first real interaction.
export function unlockSound() {
  const go = () => { const c = audio(); if (c?.state === 'suspended') c.resume(); };
  for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, go, {once: true, capture: true});
}

function tone(freq, start, dur, {type = 'sine', vol = 0.3, slide = 0} = {}) {
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + start;
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
}
function noise(start, dur, {vol = 0.2, filter = 1200, q = 0.7, type = 'bandpass'} = {}) {
  const len = Math.ceil(ctx.sampleRate * dur), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime + start;
  s.buffer = buf; f.type = type; f.frequency.value = filter; f.Q.value = q;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.15, dur / 3)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master); s.start(t); s.stop(t + dur + 0.05);
}

const SOUNDS = {
  // Referee whistle: two short trills, or three for full time.
  whistle: (n = 2) => { for (let i = 0; i < n; i++) { const s = i * 0.32; tone(2900, s, i === n - 1 ? 0.55 : 0.22, {type: 'square', vol: 0.07}); tone(3150, s, i === n - 1 ? 0.55 : 0.22, {type: 'square', vol: 0.05}); } },
  deal: () => noise(0, 0.07, {vol: 0.12, filter: 3200, q: 1.5}),
  click: () => tone(660, 0, 0.06, {type: 'triangle', vol: 0.12}),
  lock: () => { tone(330, 0, 0.09, {type: 'triangle', vol: 0.2}); tone(495, 0.07, 0.12, {type: 'triangle', vol: 0.18}); },
  goal: () => { noise(0, 2.2, {vol: 0.28, filter: 900, q: 0.4}); [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.05 + i * 0.09, 0.5, {type: 'sawtooth', vol: 0.06})); },
  concede: () => { noise(0, 1.2, {vol: 0.12, filter: 500, q: 0.4}); tone(220, 0, 0.6, {type: 'sine', vol: 0.15, slide: -90}); },
  save: () => { tone(120, 0, 0.25, {type: 'sine', vol: 0.4, slide: -60}); noise(0, 0.12, {vol: 0.2, filter: 400}); noise(0.1, 0.9, {vol: 0.12, filter: 800, q: 0.4}); },
  coin: () => { tone(1318, 0, 0.12, {type: 'square', vol: 0.06}); tone(1760, 0.08, 0.3, {type: 'square', vol: 0.06}); },
  reveal: tier => { const top = {icon: 4, legend: 3, elite: 2, gold: 1}[tier] || 1; for (let i = 0; i < 3 + top; i++) tone(440 * 2 ** (i / 4), i * 0.07, 0.35, {type: 'triangle', vol: 0.1}); if (top >= 3) noise(0.2, 1.4, {vol: 0.15, filter: 6000, q: 0.3, type: 'highpass'}); },
  promo: () => [392, 523, 659, 784].forEach((f, i) => tone(f, i * 0.12, 0.4, {type: 'triangle', vol: 0.14}))
};

export function play(name, arg) {
  if (!soundOn()) return;
  const c = audio();
  if (!c || c.state !== 'running') return;
  try { SOUNDS[name]?.(arg); } catch {}
}

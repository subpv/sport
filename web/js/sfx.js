// Little synthesized sound effects for the save celebration (no audio files: Web Audio only).
// Muted with the speaker button on the celebration; remembered per device.
let ctx = null, master = null;
const KEY = 'sfx-off';
export const sfxMuted = () => localStorage.getItem(KEY) === '1';
export const setSfxMuted = (off) => { localStorage.setItem(KEY, off ? '1' : '0'); if (off) ctx?.suspend(); else ctx?.resume(); };

function ac() {
  if (sfxMuted()) return null;
  try {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain(); master.gain.value = 0.55;
      const comp = ctx.createDynamicsCompressor(); // loud moments stack up: keep them from clipping
      master.connect(comp).connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  } catch { return null; }
}

function tone(freq, { at = 0, dur = 0.3, type = 'sine', vol = 0.3, to = null, attack = 0.005 } = {}) {
  const c = ac(); if (!c) return;
  const t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
}

function noise({ at = 0, dur = 0.4, vol = 0.25, from = 400, to = 4000, q = 1, type = 'bandpass' } = {}) {
  const c = ac(); if (!c) return;
  const t = c.currentTime + at, len = Math.ceil(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  src.buffer = buf; f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master); src.start(t); src.stop(t + dur + 0.05);
}

const bell = (f, at = 0, vol = 0.18, dur = 1.1) => { tone(f, { at, dur, vol }); tone(f * 2.01, { at, dur: dur * 0.6, vol: vol * 0.4 }); tone(f * 3.02, { at, dur: dur * 0.35, vol: vol * 0.2 }); };

export const sfx = {
  /** the ring drawing itself */
  whoosh: () => noise({ dur: 0.55, vol: 0.22, from: 300, to: 3500, q: 0.8 }),
  /** the check slamming in */
  impact: () => { tone(150, { dur: 0.45, vol: 0.7, to: 40 }); noise({ dur: 0.25, vol: 0.35, from: 2500, to: 300, type: 'lowpass' }); bell(1318, 0.06, 0.16, 1.4); bell(1975, 0.1, 0.08, 1.2); },
  tick: () => tone(2200, { dur: 0.03, vol: 0.06, type: 'square' }),
  pop: (i = 0) => tone(520 + i * 140, { dur: 0.14, vol: 0.22, to: 900 + i * 200, type: 'triangle' }),
  /** the streak catching fire */
  fire: () => { noise({ dur: 1.4, vol: 0.32, from: 120, to: 900, q: 0.5, type: 'lowpass' }); noise({ at: 0.1, dur: 1.1, vol: 0.12, from: 1500, to: 5000, q: 0.7 }); },
  /** the week number slamming in */
  boom: () => { tone(110, { dur: 0.7, vol: 0.8, to: 32 }); noise({ dur: 0.4, vol: 0.4, from: 3000, to: 200, type: 'lowpass' }); },
  fanfare: () => { [523, 659, 784, 1047].forEach((f, i) => { tone(f, { at: i * 0.09, dur: 0.28, vol: 0.16, type: 'sawtooth' }); tone(f, { at: i * 0.09, dur: 0.3, vol: 0.14, type: 'triangle' }); }); [1047, 1319, 1568].forEach((f) => tone(f, { at: 0.38, dur: 1.2, vol: 0.12, type: 'triangle' })); bell(2093, 0.38, 0.1); },
  /** a new personal record: power-up */
  power: () => { tone(180, { dur: 0.45, vol: 0.18, to: 1400, type: 'sawtooth' }); noise({ dur: 0.3, vol: 0.2, from: 6000, to: 800, type: 'highpass' }); bell(1760, 0.42, 0.16); bell(2637, 0.48, 0.1); },
  /** a trophy: sparkly arpeggio */
  sparkle: () => { [1568, 1976, 2349, 2637, 3136].forEach((f, i) => bell(f, i * 0.06, 0.09, 0.6)); },
  bloop: () => tone(300, { dur: 0.25, vol: 0.2, to: 700, type: 'sine' }),
};

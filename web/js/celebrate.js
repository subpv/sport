// The "activity saved" moment: ring + check, confetti, counting stats, streak, PRs and trophies,
// with haptics timed to each beat. Returns a Promise that resolves when the user taps Continue.
import { esc, icon, duration, distLabel, SPORTS, onBack, drinkCard } from './ui.js';
import { cardStats } from './share.js';
import { isGerman, loc } from './i18n.js';
import { nativePlugin } from './api.js';

const native = () => nativePlugin('Haptics');
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Haptic beats. Uses the phone's own click effects and amplitude waveforms where possible. */
export function haptic(kind) {
  const h = native();
  // all as waveforms: the phone's own click effects are too gentle for this moment
  const wave = {
    tick: [[0, 18], [0, 190]],
    click: [[0, 35], [0, 230]],
    heavy: [[0, 80], [0, 255]],
    double: [[0, 45, 70, 45], [0, 255, 0, 255]],
    success: [[0, 45, 60, 150], [0, 200, 0, 255]], // a firm "da" then a big "DUM"
    trophy: [[0, 32, 40, 32, 40, 45, 40, 160], [0, 160, 0, 205, 0, 240, 0, 255]], // rising
    pr: [[0, 65, 45, 65, 45, 170], [0, 225, 0, 245, 0, 255]],
    streak: [[0, 55, 35, 65, 35, 85, 30, 260], [0, 175, 0, 215, 0, 245, 0, 255]], // a flame catching: three build-ups and a roar
  }[kind];
  const fallback = () => {
    const flat = wave ? wave[0].slice(1) : 30;
    try { navigator.vibrate?.(flat); } catch { /* not allowed */ }
  };
  if (h) {
    // an app version without the native plugin rejects: then buzz the simple way
    (wave ? h.waveform({ timings: wave[0], amplitudes: wave[1] }) : h.effect({ name: kind })).catch(fallback);
    return;
  }
  fallback();
}

const ordinal = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Counts a displayed value up from zero, keeping its format (4.16, 39:56, 1:02:03, 12,400). */
function countUp(el, text, ms = 900, ticks = false) {
  const clock = /^\d+(:\d{2}){1,2}$/.test(text);
  const comma = /^\d+,\d{1,2}$/.test(text); // German decimal: 4,16
  const target = clock ? text.split(':').reduce((a, x) => a * 60 + Number(x), 0) : Number(comma ? text.replace(',', '.') : String(text).replace(/,/g, ''));
  if (!Number.isFinite(target) || target === 0 || reduced()) { el.textContent = text; return; }
  const decimals = clock ? 0 : (String(text).split(comma ? ',' : '.')[1] || '').length;
  const fmt = (v) => clock ? (text.split(':').length === 3 && v < 3600 ? `0:${duration(v).padStart(5, '0')}` : duration(v)) : decimals ? (comma ? v.toFixed(decimals).replace('.', ',') : v.toFixed(decimals)) : Math.round(v).toLocaleString(loc());
  const t0 = performance.now();
  let lastTick = 0;
  const step = (now) => {
    const p = Math.min(1, (now - t0) / ms), e = 1 - (1 - p) ** 4;
    el.textContent = fmt(target * e);
    if (ticks && now - lastTick > 90 && p < 0.9) { lastTick = now; haptic('tick'); }
    if (p < 1) requestAnimationFrame(step); else el.textContent = text;
  };
  requestAnimationFrame(step);
}

/** Physics confetti: a burst from (x, y), with drag, gravity, flutter and spin. */
export function confetti(canvas, x, y, { count = 140, power = 1 } = {}) {
  const g = canvas.getContext('2d');
  const dpr = devicePixelRatio || 1;
  const colors = ['#f76707', '#ff9f43', '#4caf98', '#f2a541', '#ffffff', '#ff6b9a', '#7aa2ff'];
  const parts = Array.from({ length: count }, () => {
    const a = Math.random() * Math.PI * 2, v = (6 + Math.random() * 10) * power;
    return {
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 6 * power, w: 6 + Math.random() * 6, h: 8 + Math.random() * 10,
      r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, f: Math.random() * 6, c: colors[(Math.random() * colors.length) | 0],
      round: Math.random() < 0.25, life: 0,
    };
  });
  canvas._parts = (canvas._parts || []).concat(parts);
  if (canvas._running) return;
  canvas._running = true;
  const tick = () => {
    const W = canvas.width = innerWidth * dpr, H = canvas.height = innerHeight * dpr;
    g.clearRect(0, 0, W, H);
    canvas._parts = canvas._parts.filter((p) => p.y < innerHeight + 40 && p.life < 420);
    for (const p of canvas._parts) {
      p.life++; p.vx *= 0.985; p.vy = p.vy * 0.985 + 0.32; p.f += 0.12; p.r += p.vr;
      p.x += p.vx + Math.sin(p.f) * 0.8; p.y += p.vy;
      g.save(); g.translate(p.x * dpr, p.y * dpr); g.rotate(p.r); g.scale(1, Math.cos(p.f) || 0.01);
      g.fillStyle = p.c; g.globalAlpha = Math.min(1, (420 - p.life) / 60);
      if (p.round) { g.beginPath(); g.arc(0, 0, p.w * 0.45 * dpr, 0, 7); g.fill(); } else g.fillRect(-p.w / 2 * dpr, -p.h / 2 * dpr, p.w * dpr, p.h * dpr);
      g.restore();
    }
    if (canvas._parts.length && canvas.isConnected) requestAnimationFrame(tick); else { canvas._running = false; g.clearRect(0, 0, W, H); }
  };
  requestAnimationFrame(tick);
}

/** This activity completed the week (2nd workout of 10+ min): that's the streak moment. */
const weekJustDone = (s) => s?.week && s.week.sessions === s.week.goal;
function streakLine(s) {
  const w = s?.week;
  if (!w) return '';
  if (weekJustDone(s)) return w.current > 1 ? `<b>${w.current}</b>-week streak` : 'Streak started';
  if (w.done) return `<b>${w.current}</b>-week streak`;
  const left = Math.max(1, w.goal - w.sessions), prev = w.previous ?? w.current;
  return `${left} more workout${left === 1 ? '' : 's'} (10+ min) this week ${prev ? `and your streak is ${prev + 1} weeks` : 'to start your streak'}`;
}

/** The whole celebration with made-up numbers (Settings → Test): nothing is saved, nothing counts. */
export function testCelebration() {
  const a = { sport: 'run', title: 'Test', distance_m: 5210, moving_s: 1570, elapsed_s: 1600 };
  return celebrateSave(a, {
    test: true,
    newTrophies: [{ icon: '🔥', tier: 'gold', name: 'Test trophy', description: 'Only a test' }],
    celebration: {
      count: 42,
      streak: { week: { sessions: 2, goal: 2, current: 5, done: true } },
      prs: [{ distance_m: 5000, time_s: 1490, previous_s: 1532 }],
      hydration: { drink_ml: 750, sweat_ml: 600, electrolytes: false },
    },
  });
}

/**
 * Full-screen celebration after saving an activity.
 * @param a the saved activity; @param res the save response ({ newTrophies, celebration })
 */
export async function celebrateSave(a, res = {}) {
  const c = res.celebration || {};
  const trophies = res.newTrophies || [];
  const prs = (c.prs || []).sort((x, y) => y.distance_m - x.distance_m).slice(0, 2); // the two longest are the proudest
  const sport = SPORTS[a.sport]?.label || 'Activity';
  const stats = cardStats(a);
  const el = document.createElement('div');
  el.className = 'cele';
  el.innerHTML = `<canvas class="cele-fx"></canvas>
    <div class="cele-body">
      <div class="cele-mark">
        <span class="cele-ripple"></span><span class="cele-ripple r2"></span>
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle class="cele-track" cx="60" cy="60" r="52"/>
          <circle class="cele-ring" cx="60" cy="60" r="52"/>
          <circle class="cele-fill" cx="60" cy="60" r="44"/>
          <path class="cele-check" d="M40 61 l13 13 l27 -28"/>
        </svg>
      </div>
      <h1 class="cele-title">${esc(sport)} saved</h1>
      <p class="cele-sub">${res.test ? `${icon('info')} Test: nothing was saved` : res.queued ? `${icon('wifi-off')} Saved on this phone. Uploads when you're online.` : c.count === 1 ? 'Your very first activity!' : c.count ? `Your ${ordinal(c.count)} activity` : esc(a.title || '')}</p>
      <div class="cele-stats">${stats.map(([label, value, unit]) => `<div><b data-v="${esc(value)}">${/\d/.test(value) ? '0' : esc(value)}</b>${unit ? `<small>${esc(unit)}</small>` : ''}<span>${esc(label)}</span></div>`).join('')}</div>
      ${c.streak ? `<div class="cele-pill streak">${icon('flame')}<span>${streakLine(c.streak)}</span></div>` : ''}
      <div class="cele-extra">
        ${prs.map((p) => `<div class="cele-card cele-pr">${icon('zap')}<div><small>New personal record</small><b>${distLabel(p.distance_m)} in ${duration(p.time_s)}</b><span>${isGerman() ? `${duration(p.previous_s - p.time_s)} schneller als vorher` : `${duration(p.previous_s - p.time_s)} faster than before`}</span></div></div>`).join('')}
        ${trophies.map((t) => `<div class="cele-card cele-trophy"><span class="medal ${esc(t.tier)}">${esc(t.icon)}</span><div><small>Trophy unlocked</small><b>${esc(t.name)}</b>${t.description ? `<span>${esc(t.description)}</span>` : ''}</div></div>`).join('')}
        ${drinkCard(c.hydration, 'cele-card cele-drink')}
      </div>
    </div>
    <button class="btn primary big cele-go">${icon('check')} Continue</button>`;
  document.body.append(el);
  const fx = el.querySelector('.cele-fx');
  const mark = () => { const r = el.querySelector('.cele-mark').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };

  let done, unback = () => {}, closed = false;
  const finished = new Promise((r) => (done = r));
  const close = () => { if (closed) return; closed = true; unback(); el.classList.add('out'); setTimeout(() => { el.remove(); done(); }, 260); };
  el.querySelector('.cele-go').onclick = close;
  setTimeout(() => { if (!closed) unback = onBack(close); }, 60); // after the page change below us, which closes modals

  requestAnimationFrame(() => el.classList.add('in'));
  haptic('tick');
  await wait(560); // ring closes
  haptic('success');
  el.classList.add('checked');
  if (!reduced()) confetti(fx, ...mark(), { count: 170 });
  await wait(380);
  el.classList.add('show-stats');
  el.querySelectorAll('.cele-stats b[data-v]').forEach((b, i) => setTimeout(() => countUp(b, b.dataset.v, 900, i === 0), i * 120));
  await wait(1000);
  if (c.streak) { el.classList.add('show-streak'); haptic(weekJustDone(c.streak) ? 'streak' : 'heavy'); }
  const cards = [...el.querySelectorAll('.cele-card')];
  for (const card of cards) {
    await wait(420);
    card.classList.add('show');
    if (card.classList.contains('cele-drink')) { haptic('click'); continue; } // advice, not a prize
    haptic(card.classList.contains('cele-pr') ? 'pr' : 'trophy');
    if (!reduced()) { const r = card.getBoundingClientRect(); confetti(fx, r.left + 34, r.top + r.height / 2, { count: 60, power: 0.6 }); }
  }
  await wait(300);
  el.classList.add('ready');
  return finished;
}

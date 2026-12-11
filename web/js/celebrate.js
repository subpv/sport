// The "activity saved" moment: ring + check, confetti, counting stats, streak, PRs and trophies,
// with haptics timed to each beat. Returns a Promise that resolves when the user taps Continue.
import { esc, icon, duration, distLabel, SPORTS, onBack, drinkCard } from './ui.js';
import { cardStats } from './share.js';
import { isGerman, loc } from './i18n.js';
import { nativePlugin } from './api.js';
import { sfx, sfxMuted, setSfxMuted } from './sfx.js';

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

/** Counts a displayed value up from zero, keeping its format (4.16, 39:56, 1:02:03, 12,400). */
function countUp(el, text, ms = 900, ticks = false, onDone = () => {}) {
  const clock = /^\d+(:\d{2}){1,2}$/.test(text);
  const comma = /^\d+,\d{1,2}$/.test(text); // German decimal: 4,16
  const target = clock ? text.split(':').reduce((a, x) => a * 60 + Number(x), 0) : Number(comma ? text.replace(',', '.') : String(text).replace(/,/g, ''));
  if (!Number.isFinite(target) || target === 0 || reduced()) { el.textContent = text; onDone(); return; }
  const decimals = clock ? 0 : (String(text).split(comma ? ',' : '.')[1] || '').length;
  const fmt = (v) => clock ? (text.split(':').length === 3 && v < 3600 ? `0:${duration(v).padStart(5, '0')}` : duration(v)) : decimals ? (comma ? v.toFixed(decimals).replace('.', ',') : v.toFixed(decimals)) : Math.round(v).toLocaleString(loc());
  const t0 = performance.now();
  let lastTick = 0;
  const step = (now) => {
    const p = Math.min(1, (now - t0) / ms), e = 1 - (1 - p) ** 4;
    el.textContent = fmt(target * e);
    if (ticks && now - lastTick > 90 && p < 0.9) { lastTick = now; haptic('tick'); sfx.tick(); }
    if (p < 1) requestAnimationFrame(step); else { el.textContent = text; onDone(); }
  };
  requestAnimationFrame(step);
}


// ---------------------------------------------------------------------------
// Particles: confetti (paper with flutter), embers (glowing, rising) and sparks (fast streaks).
const CONFETTI = ['#f76707', '#ff9f43', '#4caf98', '#f2a541', '#ffffff', '#ff6b9a', '#7aa2ff'];
const GOLD = ['#ffd54f', '#ffca28', '#ffe082', '#fff3c4', '#f2a541'];
const rnd = (a, b) => a + Math.random() * (b - a);

function run(canvas) {
  if (canvas._running) return;
  canvas._running = true;
  const g = canvas.getContext('2d');
  const tick = () => {
    const dpr = devicePixelRatio || 1, W = innerWidth * dpr, H = innerHeight * dpr;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; } else g.clearRect(0, 0, W, H);
    canvas._parts = canvas._parts.filter((p) => p.life < p.max && p.y < innerHeight + 60 && p.y > -80);
    for (const p of canvas._parts) {
      p.life++;
      const t = p.life / p.max;
      if (p.kind === 'ember') {
        p.vy -= 0.025; p.f += 0.08; p.x += p.vx + Math.sin(p.f) * 0.6; p.y += p.vy;
        const r = p.s * (1 - t * 0.7) * dpr;
        g.globalCompositeOperation = 'lighter';
        const grad = g.createRadialGradient(p.x * dpr, p.y * dpr, 0, p.x * dpr, p.y * dpr, r * 2.4);
        grad.addColorStop(0, `hsla(${48 - 40 * t}, 100%, ${70 - 25 * t}%, ${1 - t})`);
        grad.addColorStop(1, 'hsla(20, 100%, 50%, 0)');
        g.fillStyle = grad; g.beginPath(); g.arc(p.x * dpr, p.y * dpr, r * 2.4, 0, 7); g.fill();
        g.globalCompositeOperation = 'source-over';
      } else if (p.kind === 'spark') {
        p.vx *= 0.93; p.vy = p.vy * 0.93 + 0.22; p.x += p.vx; p.y += p.vy;
        g.globalCompositeOperation = 'lighter';
        g.strokeStyle = p.c; g.globalAlpha = 1 - t; g.lineWidth = 2.2 * dpr; g.lineCap = 'round';
        g.beginPath(); g.moveTo(p.x * dpr, p.y * dpr); g.lineTo((p.x - p.vx * 2.2) * dpr, (p.y - p.vy * 2.2) * dpr); g.stroke();
        g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      } else {
        p.vx *= 0.985; p.vy = p.vy * 0.985 + 0.32; p.f += 0.12; p.r += p.vr;
        p.x += p.vx + Math.sin(p.f) * 0.8; p.y += p.vy;
        g.save(); g.translate(p.x * dpr, p.y * dpr); g.rotate(p.r); g.scale(1, Math.cos(p.f) || 0.01);
        g.fillStyle = p.c; g.globalAlpha = Math.min(1, (p.max - p.life) / 60);
        if (p.round) { g.beginPath(); g.arc(0, 0, p.w * 0.45 * dpr, 0, 7); g.fill(); } else g.fillRect(-p.w / 2 * dpr, -p.h / 2 * dpr, p.w * dpr, p.h * dpr);
        g.restore();
      }
    }
    if ((canvas._parts.length || canvas._emitting) && canvas.isConnected) requestAnimationFrame(tick);
    else { canvas._running = false; g.clearRect(0, 0, canvas.width, canvas.height); }
  };
  requestAnimationFrame(tick);
}
const add = (canvas, parts) => { canvas._parts = (canvas._parts || []).concat(parts); run(canvas); };

/** Physics confetti: a burst from (x, y), or a cannon when angle/spread are given. */
export function confetti(canvas, x, y, { count = 140, power = 1, colors = CONFETTI, angle = null, spread = 0.6 } = {}) {
  add(canvas, Array.from({ length: count }, () => {
    const a = angle == null ? Math.random() * Math.PI * 2 : angle + (Math.random() - 0.5) * spread;
    const v = angle == null ? (6 + Math.random() * 10) * power : rnd(13, 25) * power;
    return {
      kind: 'confetti', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (angle == null ? 6 * power : 0), w: 6 + Math.random() * 6, h: 8 + Math.random() * 10,
      r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, f: Math.random() * 6, c: colors[(Math.random() * colors.length) | 0],
      round: Math.random() < 0.25, life: 0, max: 420,
    };
  }));
}
export const embers = (canvas, x, y, { count = 40, spread = 60, up = 1 } = {}) => add(canvas, Array.from({ length: count }, () => ({
  kind: 'ember', x: x + rnd(-spread, spread), y: y + rnd(-10, 10), vx: rnd(-0.8, 0.8), vy: rnd(-1.2, -3.6) * up, s: rnd(3, 8), f: Math.random() * 6, life: 0, max: rnd(50, 110) | 0,
})));
export const sparks = (canvas, x, y, { count = 40, colors = GOLD, power = 1 } = {}) => add(canvas, Array.from({ length: count }, () => {
  const a = Math.random() * Math.PI * 2, v = rnd(6, 15) * power;
  return { kind: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2, c: colors[(Math.random() * colors.length) | 0], life: 0, max: rnd(22, 45) | 0 };
}));
/** A steady drift of embers from the bottom edge, until stopped. */
function emitEmbers(canvas, perTick = 1) {
  canvas._emitting = true;
  const id = setInterval(() => { if (!canvas.isConnected) return stop(); embers(canvas, rnd(0, innerWidth), innerHeight + 10, { count: perTick, spread: 0, up: 0.8 }); }, 90);
  const stop = () => { clearInterval(id); canvas._emitting = false; };
  return stop;
}

// ---------------------------------------------------------------------------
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
      streak: { week: { sessions: 2, goal: 2, current: 5, previous: 4, done: true } },
      prs: [{ distance_m: 5000, time_s: 1490, previous_s: 1532 }],
      hydration: { drink_ml: 750, sweat_ml: 600, electrolytes: false },
    },
  });
}

/** Three layered tongues of fire; each flickers on its own. */
const FLAME = `<svg class="tk-flame" viewBox="0 0 120 160" aria-hidden="true">
  <defs>
    <linearGradient id="flO" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ff2d00"/><stop offset=".55" stop-color="#ff6d00"/><stop offset="1" stop-color="#ffab00"/></linearGradient>
    <linearGradient id="flM" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ff8f00"/><stop offset="1" stop-color="#ffd740"/></linearGradient>
    <linearGradient id="flC" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#fff8e1"/><stop offset="1" stop-color="#ffecb3"/></linearGradient>
  </defs>
  <path class="fl-o" fill="url(#flO)" d="M60 4C67 30 97 47 101 87c4 38-16 65-41 69-25-4-45-31-41-67 3-27 21-38 26-59 6 13 9 22 13 29 2-18 0-36 2-55z"/>
  <path class="fl-m" fill="url(#flM)" d="M62 48c6 21 26 35 26 62 0 24-13 39-28 41-15-2-27-16-27-38 0-20 14-27 18-43 4 10 7 15 9 20 2-13-1-27 2-42z"/>
  <path class="fl-c" fill="url(#flC)" d="M60 94c6 12 15 20 15 33 0 12-7 19-15 19s-15-7-15-19c0-11 9-19 15-33z"/>
</svg>`;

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
  const de = isGerman();
  const bigStreak = weekJustDone(c.streak) && !reduced();
  const wk = c.streak?.week || {};
  const el = document.createElement('div');
  el.className = 'cele';
  el.innerHTML = `<div class="cele-bg"><i></i><i></i><i></i></div><div class="cele-flash"></div><canvas class="cele-fx"></canvas>
    <button class="cele-mute" title="${de ? 'Ton' : 'Sound'}">${icon(sfxMuted() ? 'volume-x' : 'volume-2')}</button>
    <div class="cele-body">
      <div class="cele-mark">
        <div class="cele-rays"></div>
        <span class="cele-ripple"></span><span class="cele-ripple r2"></span><span class="cele-ripple r3"></span>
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
        ${prs.map((p) => `<div class="cele-card cele-pr">${icon('zap')}<div><small>New personal record</small><b>${distLabel(p.distance_m)} in ${duration(p.time_s)}</b><span>${de ? `${duration(p.previous_s - p.time_s)} schneller als vorher` : `${duration(p.previous_s - p.time_s)} faster than before`}</span></div></div>`).join('')}
        ${trophies.map((t) => `<div class="cele-card cele-trophy"><span class="medal ${esc(t.tier)}">${esc(t.icon)}</span><div><small>Trophy unlocked</small><b>${esc(t.name)}</b>${t.description ? `<span>${esc(t.description)}</span>` : ''}</div></div>`).join('')}
        ${drinkCard(c.hydration, 'cele-card cele-drink')}
      </div>
    </div>
    ${bigStreak ? `<div class="cele-tk" data-noi18n>
      <div class="tk-rays"></div>
      <div class="tk-fire">${FLAME}</div>
      <div class="tk-num"><span class="tk-old">${Math.max(0, wk.current - 1)}</span><span class="tk-new">${wk.current}</span></div>
      <div class="tk-label">${de ? (wk.current === 1 ? 'Serie gestartet!' : 'Wochen-Serie!') : (wk.current === 1 ? 'Streak started!' : 'week streak!')}</div>
      <div class="tk-weeks">${Array.from({ length: 6 }, (_, i) => { const n = wk.current - 5 + i; return `<span class="${n >= 1 ? 'lit' : ''}${i === 5 ? ' now' : ''}">${icon('flame')}</span>`; }).join('')}</div>
      <div class="tk-sub">${de ? `${wk.goal} Trainings diese Woche geschafft. Halt das Feuer am Brennen!` : `${wk.goal} workouts this week. Keep the fire burning!`}</div>
      <div class="tk-hint">${de ? 'Tippen zum Weitermachen' : 'Tap to continue'}</div>
    </div>` : ''}
    <button class="btn primary big cele-go">${icon('check')} Continue</button>`;
  document.body.append(el);
  const fx = el.querySelector('.cele-fx'), body = el.querySelector('.cele-body');
  const center = (sel) => { const r = el.querySelector(sel).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };

  // Tap during the show: skip ahead (no sounds while skipping). Tap during the streak: on to the rest.
  let fast = reduced(), cut = null, tkEnd = null;
  const wait = (ms) => new Promise((r) => { if (fast) return r(); const t = setTimeout(r, ms); cut = () => { clearTimeout(t); r(); }; });
  const play = (name, ...args) => { if (!fast) sfx[name](...args); };
  const shake = (n = 10, ms = 420) => { if (fast) return; body.animate([{ transform: 'none' }, { transform: `translate(${-n}px,${n * 0.5}px) rotate(-.6deg)` }, { transform: `translate(${n * 0.8}px,${-n * 0.6}px) rotate(.5deg)` }, { transform: `translate(${-n * 0.5}px,${-n * 0.3}px)` }, { transform: `translate(${n * 0.3}px,${n * 0.4}px)` }, { transform: 'none' }], { duration: ms, easing: 'ease-out' }); };
  const flash = (color = '#fff', o = 0.75, ms = 480) => { if (fast) return; const f = el.querySelector('.cele-flash'); f.style.background = color; f.animate([{ opacity: o }, { opacity: 0 }], { duration: ms, easing: 'ease-out' }); };

  let done, unback = () => {}, closed = false, stopEmbers = () => {};
  const finished = new Promise((r) => (done = r));
  const close = () => { if (closed) return; closed = true; stopEmbers(); unback(); el.classList.add('out'); setTimeout(() => { el.remove(); done(); }, 260); };
  el.querySelector('.cele-go').onclick = close;
  el.querySelector('.cele-mute').onclick = (e) => {
    e.stopPropagation();
    setSfxMuted(!sfxMuted());
    e.currentTarget.innerHTML = icon(sfxMuted() ? 'volume-x' : 'volume-2');
  };
  el.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    if (tkEnd) return tkEnd();
    if (!el.classList.contains('ready')) { fast = true; cut?.(); }
  });
  setTimeout(() => { if (!closed) unback = onBack(close); }, 60); // after the page change below us, which closes modals

  // 1. the ring draws itself
  requestAnimationFrame(() => el.classList.add('in'));
  haptic('tick'); play('whoosh');
  await wait(560);
  // 2. the check slams in: flash, shake, rays, confetti cannons
  haptic('success'); play('impact');
  el.classList.add('checked');
  flash('#fff', 0.55); shake(12);
  if (!fast) {
    confetti(fx, ...center('.cele-mark'), { count: 160 });
    confetti(fx, -10, innerHeight + 10, { count: 90, angle: -Math.PI / 3, spread: 0.5 });
    confetti(fx, innerWidth + 10, innerHeight + 10, { count: 90, angle: -Math.PI * 2 / 3, spread: 0.5 });
  }
  await wait(420);
  // 3. the numbers count up and land one by one
  el.classList.add('show-stats');
  el.querySelectorAll('.cele-stats b[data-v]').forEach((b, i) => setTimeout(() => countUp(b, b.dataset.v, fast ? 1 : 900, i === 0 && !fast, () => { b.parentElement.classList.add('land'); play('pop', i); }), fast ? 0 : i * 140));
  await wait(1150);
  // 4. the streak: a week completed takes over the whole screen
  if (c.streak && bigStreak && !fast) await streakShow();
  if (c.streak) {
    el.classList.add('show-streak');
    if (!bigStreak) { haptic(weekJustDone(c.streak) ? 'streak' : 'heavy'); play('fire'); }
    if (!fast) embers(fx, ...center('.cele-pill'), { count: 30, spread: 70 });
  }
  // 5. records and trophies
  for (const card of el.querySelectorAll('.cele-card')) {
    await wait(480);
    card.classList.add('show');
    if (card.classList.contains('cele-drink')) { haptic('click'); play('bloop'); continue; } // advice, not a prize
    const r = card.getBoundingClientRect(), x = r.left + 34, y = r.top + r.height / 2;
    if (card.classList.contains('cele-pr')) {
      haptic('pr'); play('power'); flash('#ffd54f', 0.35); shake(7);
      if (!fast) { sparks(fx, x, y, { count: 55, power: 1.2 }); confetti(fx, x, y, { count: 50, power: 0.6, colors: GOLD }); }
    } else {
      haptic('trophy'); play('sparkle');
      if (!fast) { sparks(fx, x + 10, y, { count: 45 }); confetti(fx, x + 10, y, { count: 70, power: 0.7, colors: GOLD }); }
    }
  }
  await wait(350);
  el.classList.add('ready');
  if (c.streak && !reduced()) stopEmbers = emitEmbers(fx, 1);
  return finished;

  /** Fire: the flame ignites, the week number flips over and slams in, this week's flame lights up. */
  async function streakShow() {
    const tk = el.querySelector('.cele-tk');
    el.classList.add('tk-on');
    tk.classList.add('on');
    play('fire'); haptic('heavy');
    const [fxX, fxY] = center('.tk-fire');
    embers(fx, fxX, fxY + 60, { count: 70, spread: 55 });
    const keep = setInterval(() => embers(fx, fxX, fxY + 70, { count: 4, spread: 40 }), 70);
    await wait(750);
    tk.classList.add('flip');
    await wait(260);
    play('boom'); haptic('streak');
    flash('#ff8a00', 0.55, 600);
    tk.animate([{ transform: 'none' }, { transform: 'translate(-12px,6px)' }, { transform: 'translate(10px,-8px)' }, { transform: 'translate(-6px,-4px)' }, { transform: 'translate(4px,5px)' }, { transform: 'none' }], { duration: 450, easing: 'ease-out' });
    sparks(fx, ...center('.tk-num'), { count: 60, colors: ['#ffab00', '#ff6d00', '#ffd740', '#fff'], power: 1.3 });
    await wait(500);
    tk.classList.add('weeks');
    await wait(520);
    play('fanfare');
    const now = tk.querySelector('.tk-weeks .now');
    now.classList.add('lit', 'ignite');
    embers(fx, ...center('.tk-weeks .now'), { count: 30, spread: 12 });
    await new Promise((r) => { const t = setTimeout(r, 2600); tkEnd = () => { clearTimeout(t); r(); }; });
    tkEnd = null;
    clearInterval(keep);
    tk.classList.add('leave');
    el.classList.remove('tk-on');
    await wait(420);
    tk.remove();
  }
}

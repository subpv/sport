import { get, tz } from '../api.js';
import { loc } from '../i18n.js';
import { state } from '../state.js';
import { $, $$, esc, icon, km, dec, duration, durationWords, pace, distLabel, sportIcon, sportBadge, sportLabel, sportColor, empty, ymd } from '../ui.js';

const PERIODS = [['week', 'Week'], ['month', 'Month'], ['year', 'Year'], ['all', 'All']];

export async function render(view, { params }) {
  const userId = params[0] ? Number(params[0]) : state.me.id;
  const [s, user] = await Promise.all([get(`/stats?tz=${tz()}&user=${userId}`), userId === state.me.id ? state.me : get(`/users/${userId}`)]);
  const sports = Object.keys(s.totals.all);
  let period = 'week', chartSport = sports.includes('run') ? 'run' : sports[0];

  view.innerHTML = `
    <h1>${userId === state.me.id ? 'Stats' : esc(user.display_name)}</h1>
    <div class="card"><div class="tiles four">
      <div class="tile">${icon('flame')}<b>${s.streaks.week.current}</b><small>Week streak</small></div>
      <div class="tile">${icon('crown')}<b>${s.streaks.week.longest}</b><small>Best streak</small></div>
      <div class="tile">${icon('calendar')}<b>${s.streaks.week.sessions}/${s.streaks.week.goal}</b><small>Days this week</small></div>
      <div class="tile">${icon('activity')}<b>${s.streaks.activeDays}</b><small>Active days</small></div>
    </div></div>
    <div class="card"><h3>${icon('calendar-days')} Last 26 weeks</h3>${heatmap(s.days)}</div>
    ${!sports.length ? empty('chart-column', 'Stats appear after your first workout.') : `
    <div class="tabs" id="period">${PERIODS.map(([p, l]) => `<button data-p="${p}">${l}</button>`).join('')}</div>
    <div id="totals"></div>
    <div class="card"><div class="row between" style="margin-bottom:6px"><h3 style="margin:0">${icon('chart-column')} 12 weeks</h3>
      <div class="chips" id="chartSport">${sports.map((x) => `<span class="chip" data-v="${x}" title="${sportLabel(x)}">${sportIcon(x)}</span>`).join('')}</div></div><div id="chart"></div></div>
    ${bestsHtml(s)}
    ${recordsHtml(s)}
    ${liftsHtml(s)}`}`;

  if (!sports.length) return;
  const drawTotals = () => {
    $$('#period button').forEach((b) => b.classList.toggle('on', b.dataset.p === period));
    const t = s.totals[period];
    const keys = Object.keys(t);
    $('#totals').innerHTML = keys.length ? keys.map((k) => {
      const x = t[k];
      return `<div class="card"><div class="row nowrap" style="margin-bottom:10px">${sportBadge(k, 34)}<b class="grow">${sportLabel(k)}</b><span class="pill">${icon('activity')} ${x.count}</span></div><div class="tiles">
        ${k === 'gym' ? `<div class="tile">${icon('weight')}<b>${dec(x.volume_kg / 1000, 1)}</b><small>Tonnes</small></div>` : `<div class="tile">${icon('route')}<b>${km(x.distance_m, 1)}</b><small>km</small></div>`}
        <div class="tile">${icon('clock')}<b>${durationWords(x.moving_s)}</b><small>Time</small></div>
        ${k === 'gym' ? `<div class="tile">${icon('dumbbell')}<b>${x.count}</b><small>${x.count === 1 ? 'Workout' : 'Workouts'}</small></div>` : `<div class="tile">${icon('trending-up')}<b>${Math.round(x.elev_gain_m)}</b><small>m climb</small></div>`}
      </div></div>`;
    }).join('') : `<div class="card">${empty('calendar', 'Nothing yet in this period.')}</div>`;
  };
  const drawChart = () => {
    $$('#chartSport .chip').forEach((c) => c.classList.toggle('on', c.dataset.v === chartSport));
    const vals = s.weeks.map((w) => w.sports[chartSport] || { distance_m: 0, moving_s: 0, count: 0 });
    const useDist = !['gym', 'swim', 'other'].includes(chartSport);
    const ys = vals.map((v) => (useDist ? v.distance_m / 1000 : v.moving_s / 3600));
    const max = Math.max(1, ...ys);
    const W = 600, H = 160, bw = W / 12, color = sportColor(chartSport);
    $('#chart').innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H + 20}">
      ${ys.map((y, i) => { const h = (y / max) * (H - 22); return `<rect x="${i * bw + 7}" y="${H - h}" width="${bw - 14}" height="${Math.max(h, 3)}" rx="5" fill="${color}" opacity="${i === 11 ? 1 : 0.45}"><title>${y.toFixed(1)} ${useDist ? 'km' : 'h'}</title></rect>
        ${y ? `<text x="${i * bw + bw / 2}" y="${H - h - 6}" text-anchor="middle" fill="#8d96a7" font-size="12" font-weight="600">${dec(y, useDist ? 0 : 1)}</text>` : ''}
        <text x="${i * bw + bw / 2}" y="${H + 16}" text-anchor="middle" fill="#8d96a7" font-size="10">${s.weeks[i].start.slice(8, 10)}/${s.weeks[i].start.slice(5, 7)}</text>`; }).join('')}
    </svg><div class="small muted" style="text-align:right">${useDist ? 'km' : 'hours'} / week</div>`;
  };
  $('#period').onclick = (e) => { const b = e.target.closest('button'); if (b) { period = b.dataset.p; drawTotals(); } };
  $('#chartSport').onclick = (e) => { const c = e.target.closest('.chip'); if (c) { chartSport = c.dataset.v; drawChart(); } };
  drawTotals(); drawChart();
}

const dayLabel = (d) => (d ? new Date(String(d).slice(0, 10) + 'T12:00:00').toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/** GitHub-style heatmap of active minutes per day, Monday-first columns. */
function heatmap(days = {}) {
  const today = new Date(); today.setHours(12, 0, 0, 0);
  const dow = (today.getDay() + 6) % 7; // 0 = Monday
  const start = new Date(today); start.setDate(start.getDate() - dow - 25 * 7);
  const cells = [];
  for (let i = 0; i < 26 * 7; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const key = ymd(d), min = days[key] || 0;
    const lvl = d > today ? 'future' : min === 0 ? '' : min < 30 ? 'l1' : min < 60 ? 'l2' : min < 90 ? 'l3' : 'l4';
    cells.push(`<span class="${lvl}" title="${new Date(key + 'T12:00:00').toLocaleDateString(loc(), { weekday: 'short', day: 'numeric', month: 'short' })}${min ? ` · ${min} min` : ''}"></span>`);
  }
  const active = Object.keys(days).length;
  return `<div class="heat">${cells.join('')}</div><div class="legend"><span class="muted" style="margin-right:auto">${active} active days</span>
    <i style="background:var(--bg2)"></i><i style="background:#5a2b0d"></i><i style="background:#9c4306"></i><i style="background:#d45a06"></i><i style="background:#ff7a1a"></i></div>`;
}

function bestsHtml(s) {
  const sports = Object.keys(s.best).filter((k) => Object.keys(s.best[k]).length);
  return sports.map((k) => `<div class="card"><h3>${icon('medal')} ${sportLabel(k)} bests</h3>
    ${Object.entries(s.best[k]).map(([d, b]) => `<a class="pr-row" href="#/activity/${b.activity_id}"><b>${distLabel(Number(d))}</b><span class="r"><b>${duration(b.time_s)}</b><div class="small muted">${k === 'ride' ? `${dec((d / b.time_s) * 3.6, 1)} km/h` : `${pace(Number(d), b.time_s)} /km`} · ${dayLabel(b.date)}</div></span></a>`).join('')}</div>`).join('');
}

function recordsHtml(s) {
  const rows = [];
  for (const [k, r] of Object.entries(s.records)) {
    if (r.longest) rows.push(`<a class="pr-row" href="#/activity/${r.longest.activity_id}"><span class="row nowrap">${sportIcon(k)} ${icon('route', 'muted')} <span class="muted">Longest distance</span></span><b>${km(r.longest.value, 1)} km</b></a>`);
    if (r.climb && r.climb.value > 20) rows.push(`<a class="pr-row" href="#/activity/${r.climb.activity_id}"><span class="row nowrap">${sportIcon(k)} ${icon('trending-up', 'muted')} <span class="muted">Most climbing</span></span><b>${Math.round(r.climb.value)} m</b></a>`);
    if (r.duration) rows.push(`<a class="pr-row" href="#/activity/${r.duration.activity_id}"><span class="row nowrap">${sportIcon(k)} ${icon('clock', 'muted')} <span class="muted">Longest time</span></span><b>${durationWords(r.duration.value)}</b></a>`);
  }
  return rows.length ? `<div class="card"><h3>${icon('crown')} Records</h3>${rows.join('')}</div>` : '';
}

function spark(history) {
  if (history.length < 2) return '';
  const ys = history.map((h) => h.e1rm), lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1;
  const pts = ys.map((y, i) => `${(i / (ys.length - 1)) * 80},${26 - ((y - lo) / span) * 24}`).join(' ');
  return `<svg class="spark" viewBox="0 0 80 28"><polyline points="${pts}" fill="none" stroke="#4caf98" stroke-width="2" stroke-linecap="round"/></svg>`;
}

function liftsHtml(s) {
  if (!s.lifts.length) return '';
  return `<div class="card"><h3>${icon('dumbbell')} Strength</h3>
    ${s.lifts.map((l) => `<div class="pr-row"><span class="grow"><b>${esc(l.name)}</b><div class="small muted">${l.best_set ? `${l.best_set.reps}×${l.best_set.weight_kg} kg` : ''} · ${l.sessions}×</div></span>
      ${spark(l.history)}<span class="r"><b>${l.max_kg} kg</b><div class="small muted" title="Estimated 1 rep max">1RM ~${Math.round(l.best_e1rm)}</div></span></div>`).join('')}</div>`;
}

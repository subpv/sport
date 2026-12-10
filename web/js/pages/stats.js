import { get, tz } from '../api.js';
import { state } from '../state.js';
import { $, $$, esc, km, duration, durationWords, pace, distLabel, sportIcon, sportLabel } from '../ui.js';

export async function render(view, { params }) {
  const userId = params[0] ? Number(params[0]) : state.me.id;
  const [s, user] = await Promise.all([get(`/stats?tz=${tz()}&user=${userId}`), userId === state.me.id ? state.me : get(`/users/${userId}`)]);
  const sports = Object.keys(s.totals.all);
  let period = 'week', chartSport = sports.includes('run') ? 'run' : sports[0];

  view.innerHTML = `
    <h1>${userId === state.me.id ? 'Your stats' : `${esc(user.display_name)}'s stats`}</h1>
    <div class="card"><div class="kpis">
      <div class="kpi"><b>🔥 ${s.streaks.day.current}</b><small>day streak</small></div>
      <div class="kpi"><b>${s.streaks.day.longest}</b><small>longest day streak</small></div>
      <div class="kpi"><b>📅 ${s.streaks.week.current}</b><small>week streak</small></div>
      <div class="kpi"><b>${s.streaks.week.longest}</b><small>longest week streak</small></div>
    </div></div>
    ${!sports.length ? `<div class="empty"><div class="big">📊</div>No activities yet: stats appear after your first workout.</div>` : `
    <div class="tabs" id="period">${['week', 'month', 'year', 'all'].map((p) => `<button data-p="${p}">${{ week: 'This week', month: 'Month', year: 'Year', all: 'All time' }[p]}</button>`).join('')}</div>
    <div id="totals"></div>
    <div class="card"><h2>Last 12 weeks <select id="chartSport" style="width:auto;padding:4px 8px">${sports.map((x) => `<option value="${x}">${sportIcon(x)} ${sportLabel(x)}</option>`).join('')}</select></h2><div id="chart"></div></div>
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
      return `<div class="card"><h3>${sportIcon(k)} ${sportLabel(k)}</h3><div class="kpis">
        <div class="kpi"><b>${x.count}</b><small>activities</small></div>
        ${k === 'gym' ? `<div class="kpi"><b>${Math.round(x.volume_kg / 1000).toLocaleString()} t</b><small>lifted</small></div>` : `<div class="kpi"><b>${km(x.distance_m, 1)}</b><small>km</small></div>`}
        <div class="kpi"><b>${durationWords(x.moving_s)}</b><small>time</small></div>
        ${k === 'gym' ? '' : `<div class="kpi"><b>${Math.round(x.elev_gain_m)} m</b><small>elevation</small></div>`}
      </div></div>`;
    }).join('') : `<div class="card empty">Nothing yet in this period. Go get it! 💪</div>`;
  };
  const drawChart = () => {
    const vals = s.weeks.map((w) => w.sports[chartSport] || { distance_m: 0, moving_s: 0, count: 0 });
    const useDist = !['gym', 'swim', 'other'].includes(chartSport);
    const ys = vals.map((v) => (useDist ? v.distance_m / 1000 : v.moving_s / 3600));
    const max = Math.max(1, ...ys);
    const W = 600, H = 160, bw = W / 12;
    $('#chart').innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H + 20}">
      ${ys.map((y, i) => { const h = (y / max) * (H - 20); return `<rect x="${i * bw + 6}" y="${H - h}" width="${bw - 12}" height="${Math.max(h, 2)}" rx="4" fill="${i === 11 ? '#ff5a1f' : '#4b5563'}"><title>${y.toFixed(1)} ${useDist ? 'km' : 'h'}</title></rect>
        ${y ? `<text x="${i * bw + bw / 2}" y="${H - h - 5}" text-anchor="middle" fill="#9aa4af" font-size="11">${y.toFixed(useDist ? 0 : 1)}</text>` : ''}
        <text x="${i * bw + bw / 2}" y="${H + 15}" text-anchor="middle" fill="#9aa4af" font-size="10">${s.weeks[i].start.slice(8, 10)}/${s.weeks[i].start.slice(5, 7)}</text>`; }).join('')}
    </svg><p class="small muted">${useDist ? 'Kilometres' : 'Hours'} per week</p>`;
  };
  $('#period').onclick = (e) => { if (e.target.dataset.p) { period = e.target.dataset.p; drawTotals(); } };
  $('#chartSport').value = chartSport;
  $('#chartSport').onchange = (e) => { chartSport = e.target.value; drawChart(); };
  drawTotals(); drawChart();
}

function bestsHtml(s) {
  const sports = Object.keys(s.best).filter((k) => Object.keys(s.best[k]).length);
  if (!sports.length) return '';
  return sports.map((k) => `<div class="card"><h2>🏅 ${sportLabel(k)} best efforts</h2>
    ${Object.entries(s.best[k]).map(([d, b]) => `<a class="pr-row" href="#/activity/${b.activity_id}"><span>${distLabel(Number(d))}</span><span><b>${duration(b.time_s)}</b> <span class="muted small">${k === 'ride' ? `${((d / b.time_s) * 3.6).toFixed(1)} km/h` : `${pace(Number(d), b.time_s)}/km`} · ${b.date}</span></span></a>`).join('')}</div>`).join('');
}

function recordsHtml(s) {
  const rows = [];
  for (const [k, r] of Object.entries(s.records)) {
    if (r.longest) rows.push(`<a class="pr-row" href="#/activity/${r.longest.activity_id}"><span>${sportIcon(k)} Longest ${sportLabel(k).toLowerCase()}</span><b>${km(r.longest.value, 1)} km</b></a>`);
    if (r.climb && r.climb.value > 20) rows.push(`<a class="pr-row" href="#/activity/${r.climb.activity_id}"><span>${sportIcon(k)} Biggest climb</span><b>${Math.round(r.climb.value)} m</b></a>`);
    if (r.duration) rows.push(`<a class="pr-row" href="#/activity/${r.duration.activity_id}"><span>${sportIcon(k)} Longest ${sportLabel(k).toLowerCase()} (time)</span><b>${durationWords(r.duration.value)}</b></a>`);
  }
  return rows.length ? `<div class="card"><h2>📌 Records</h2>${rows.join('')}</div>` : '';
}

function spark(history) {
  if (history.length < 2) return '';
  const ys = history.map((h) => h.e1rm), lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1;
  const pts = ys.map((y, i) => `${(i / (ys.length - 1)) * 90},${26 - ((y - lo) / span) * 24}`).join(' ');
  return `<svg class="spark" viewBox="0 0 90 28"><polyline points="${pts}" fill="none" stroke="#3ddc97" stroke-width="2"/></svg>`;
}

function liftsHtml(s) {
  if (!s.lifts.length) return '';
  return `<div class="card"><h2>🏋️ Strength PRs</h2><p class="small muted">Heaviest weight, best set and estimated 1-rep max (Epley). The line shows your e1RM trend.</p>
    ${s.lifts.map((l) => `<div class="pr-row"><span><b>${esc(l.name)}</b><br><span class="small muted">${l.best_set ? `best set ${l.best_set.reps} × ${l.best_set.weight_kg} kg` : ''} · ${l.sessions} sessions</span></span>
      <span class="row" style="gap:12px">${spark(l.history)}<span style="text-align:right"><b>${l.max_kg} kg</b><br><span class="small muted">e1RM ${l.best_e1rm}</span></span></span></div>`).join('')}</div>`;
}

import { loc, t } from '../i18n.js';
// Body composition: gym body scans (InBody, Tanita, Boditrax...) read by the coach from a photo or PDF,
// or typed in. Trends over time, and the coach uses them for plans. Private to you.
import { get, post, patch, del, api, waitForJob, tz, serverUrl, token } from '../api.js';
import { $, $$, esc, icon, modal, confirmBox, toast, empty, dec } from '../ui.js';
import { aboutCard, bindAbout } from './about.js';
import { viewerLinks } from '../viewer.js';

const METRICS = [
  ['weight_kg', 'Weight', 'kg', 'scale', 0],
  ['muscle_kg', 'Muscle', 'kg', 'biceps-flexed', 1], // +1: going up is good
  ['fat_pct', 'Body fat', '%', 'flame', -1],
  ['fat_kg', 'Fat mass', 'kg', 'flame', -1],
  ['lean_kg', 'Fat-free mass', 'kg', 'activity', 1],
  ['water_l', 'Body water', 'L', 'activity', 0],
  ['protein_kg', 'Protein', 'kg', 'activity', 0],
  ['minerals_kg', 'Minerals', 'kg', 'activity', 0],
  ['visceral', 'Visceral fat', 'level', 'target', -1],
  ['bmr_kcal', 'BMR', 'kcal', 'zap', 0],
  ['bmi', 'BMI', '', 'gauge', 0],
  ['score', 'Score', '/100', 'star', 1],
  ['metabolic_age', 'Metabolic age', 'years', 'clock', -1],
];
// Same plausible ranges as the server (server/lib/body.js): the form refuses anything outside them.
const BOUNDS = { weight_kg: [30, 300], muscle_kg: [5, 150], fat_pct: [1, 75], fat_kg: [0.5, 250], lean_kg: [10, 200], water_l: [5, 120], protein_kg: [1, 40],
  minerals_kg: [0.5, 15], visceral: [1, 60], bmr_kcal: [500, 5000], bmi: [10, 80], score: [0, 100], metabolic_age: [5, 120] };
const SEGMENTS = [['right_arm', 'Right arm'], ['left_arm', 'Left arm'], ['trunk', 'Trunk'], ['right_leg', 'Right leg'], ['left_leg', 'Left leg']];
const M = Object.fromEntries(METRICS.map((m) => [m[0], m]));
const fmt = (v) => (v == null ? '–' : Number.isInteger(v) ? String(v) : dec(v, 1));
const dateLabel = (d) => new Date(d + 'T12:00:00').toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: 'numeric' });
const fileUrl = (s, page = 0) => `${serverUrl()}/api/body/${s.id}/file?token=${encodeURIComponent(token())}${page ? `&page=${page}` : ''}`;

let chartKey = 'weight_kg';

export async function render(view) {
  const [scans, profile] = await Promise.all([get('/body'), get('/coach/profile')]);
  const ok = scans.filter((s) => s.status === 'ok' && Object.keys(s.data).length);
  const latest = ok.at(-1), prev = ok.at(-2);
  const reading = scans.filter((s) => s.status === 'reading');
  const failed = scans.filter((s) => s.status === 'error');

  const delta = (k) => {
    if (!latest || !prev || latest.data[k] == null || prev.data[k] == null) return '';
    const d = latest.data[k] - prev.data[k];
    if (Math.abs(d) < 0.05) return `<span class="delta">±0</span>`;
    const good = M[k][4] === 0 ? '' : (d > 0) === (M[k][4] > 0) ? 'good' : 'bad';
    return `<span class="delta ${good}">${d > 0 ? '+' : '−'}${fmt(Math.abs(d))}</span>`;
  };
  const tile = (k) => latest?.data[k] != null ? `<div class="tile">${icon(M[k][3], 'i')}<b>${fmt(latest.data[k])}<small style="font-size:.8rem;text-transform:none"> ${M[k][2]}</small></b><small>${M[k][1]} ${delta(k)}</small></div>` : '';
  const main = ['weight_kg', 'muscle_kg', 'fat_pct'].filter((k) => latest?.data[k] != null);
  const more = METRICS.map((m) => m[0]).filter((k) => !main.includes(k) && latest?.data[k] != null);
  const keys = METRICS.map((m) => m[0]).filter((k) => ok.filter((s) => s.data[k] != null).length >= 2);
  if (!keys.includes(chartKey)) chartKey = keys[0];

  view.innerHTML = `
    <div class="row nowrap" style="align-items:flex-end"><h1 class="grow" style="margin-bottom:4px">Body</h1></div>
    <p class="muted small" style="margin-top:0">${icon('lock')} Only you can see this. The coach uses it for your plans and weights.</p>
    ${aboutCard(profile, latest)}
    <div class="row nowrap" style="gap:8px;margin-bottom:12px">
      <label class="btn primary big grow" style="justify-content:center">${icon('camera')} Upload scan<input type="file" id="scanFile" accept="image/*,application/pdf" multiple hidden></label>
      <button class="btn big" id="manual">${icon('pencil')} Enter</button>
    </div>
    ${reading.map((s) => `<div class="card row nowrap reading" data-id="${s.id}"><span class="spinner"></span><div class="grow"><b>Coach is reading your scan…</b><div class="small muted">Usually takes under a minute.</div></div></div>`).join('')}
    ${failed.map((s) => `<div class="card row nowrap" data-id="${s.id}">${icon('triangle-alert')}<div class="grow"><b>Couldn't read the scan from ${dateLabel(s.measured_at)}</b><div class="small muted">${esc(s.error || '')}</div></div><button class="btn sm" data-retry="${s.id}">${icon('refresh-cw')}</button><button class="btn sm" data-edit="${s.id}">${icon('pencil')}</button></div>`).join('')}
    ${!latest && !reading.length ? `<div class="card">${empty('scale', 'Got a body scan at the gym (InBody, Tanita, …)? Take a photo of the printout or upload the PDF. The coach reads the numbers, you check them, done.')}</div>` : ''}
    ${latest ? `<div class="card">
      <div class="row nowrap"><b class="grow">Latest · ${dateLabel(latest.measured_at)}</b><span class="small muted">${esc(latest.device || '')}</span></div>
      <div class="tiles" style="margin-top:10px">${main.map(tile).join('')}</div>
      ${more.length ? `<div class="tiles" style="margin-top:8px">${more.map(tile).join('')}</div>` : ''}
      ${latest.data.segments ? segmentsHtml(latest.data.segments) : ''}
      ${latest.notes ? `<p class="small muted" style="margin:10px 0 0">${esc(latest.notes)}</p>` : ''}
    </div>` : ''}
    ${keys.length ? `<div class="card"><div class="chips" id="chartKeys">${keys.map((k) => `<button class="chip ${k === chartKey ? 'on' : ''}" data-k="${k}">${M[k][1]}</button>`).join('')}</div><div id="bchart"></div></div>` : ''}
    ${ok.length || failed.length ? `<h2>History</h2>${[...scans].reverse().filter((s) => s.status !== 'reading').map((s) => `<button class="card list-row" data-edit="${s.id}" style="width:100%;text-align:left">
      <span class="badge" style="--c:#8065ab;width:40px;height:40px">${icon(s.has_file ? 'file-up' : 'pencil')}</span>
      <div class="grow"><b>${dateLabel(s.measured_at)}</b><div class="small muted">${['weight_kg', 'muscle_kg', 'fat_pct'].filter((k) => s.data[k] != null).map((k) => `${t(M[k][1])} ${fmt(s.data[k])}${M[k][2] === '%' ? '%' : ' ' + M[k][2]}`).join(' · ') || esc(s.error || 'No values')}</div></div>
      <span class="chev">${icon('chevron-right')}</span></button>`).join('')}` : ''}`;

  bindAbout(view);
  if (keys.length) drawChart(ok);
  $$('#chartKeys .chip').forEach((b) => (b.onclick = () => { chartKey = b.dataset.k; $$('#chartKeys .chip').forEach((x) => x.classList.toggle('on', x === b)); drawChart(ok); }));
  const rerender = () => render(view);
  $('#scanFile').onchange = (e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) pickMode(files, rerender); };
  $('#manual').onclick = () => editModal(null, rerender, latest);
  $$('[data-edit]').forEach((b) => (b.onclick = () => editModal(scans.find((s) => s.id === Number(b.dataset.edit)), rerender)));
  $$('[data-retry]').forEach((b) => (b.onclick = async () => { const { job } = await post(`/body/${b.dataset.retry}/read`); rerender(); follow(job, rerender); }));
  // a scan still being read (e.g. you left the page): keep checking
  if (reading.length) { const t = setTimeout(() => view.isConnected && rerender(), 4000); return () => clearTimeout(t); }
}

function segmentsHtml(seg) {
  const max = Math.max(...Object.values(seg));
  const bar = (k, label) => seg[k] == null ? '' : `<div class="seg"><span>${label}</span><i><em style="width:${(seg[k] / max) * 100}%"></em></i><b>${fmt(seg[k])} kg</b></div>`;
  const diff = (a, b) => seg[a] && seg[b] && Math.abs(seg[a] - seg[b]) / Math.max(seg[a], seg[b]) > 0.06;
  const warn = diff('right_arm', 'left_arm') || diff('right_leg', 'left_leg');
  return `<div class="segs"><div class="small muted" style="margin:12px 0 6px">Lean mass per body part</div>${SEGMENTS.map(([k, l]) => bar(k, l)).join('')}
    ${warn ? `<div class="small" style="color:var(--gold);margin-top:6px">${icon('info')} Left/right differ by more than 6%: the coach adds some one-sided work.</div>` : ''}</div>`;
}

function drawChart(ok) {
  const pts = ok.filter((s) => s.data[chartKey] != null).map((s) => [Date.parse(s.measured_at), s.data[chartKey], s.measured_at]);
  const W = 400, H = 170, P = 26;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const pad = (y1 - y0) * 0.25 || 1;
  const X = (x) => P + ((x - x0) / (x1 - x0 || 1)) * (W - 2 * P), Y = (y) => H - P - ((y - (y0 - pad)) / (y1 - y0 + 2 * pad)) * (H - 2 * P);
  const line = pts.map((p) => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' ');
  $('#bchart').innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}">
    <defs><linearGradient id="bg1" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#8065ab" stop-opacity=".45"/><stop offset="1" stop-color="#8065ab" stop-opacity="0"/></linearGradient></defs>
    <polygon points="${X(pts[0][0])},${H - P} ${line} ${X(pts.at(-1)[0])},${H - P}" fill="url(#bg1)"/>
    <polyline points="${line}" fill="none" stroke="#a48be0" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
    ${pts.map((p) => `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="5" fill="#a48be0" stroke="#11151c" stroke-width="2"/><text x="${X(p[0])}" y="${Y(p[1]) - 11}" text-anchor="middle" fill="#cfd5df" font-size="12.5" font-weight="700">${fmt(p[1])}</text>`).join('')}
    <text x="${P}" y="${H - 6}" fill="#8d96a7" font-size="11">${dateLabel(pts[0][2])}</text>
    <text x="${W - P}" y="${H - 6}" fill="#8d96a7" font-size="11" text-anchor="end">${dateLabel(pts.at(-1)[2])}</text></svg>`;
}

/** Phone photos can be 10+ MB: scale to a size that is still sharp enough to read. */
async function shrink(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 2.5e6) return file;
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) return file;
  const s = Math.min(1, 2400 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
  return blob ? new File([blob], 'scan.jpg', { type: 'image/jpeg' }) : file;
}

/** More than one file: pages of one scan (a 2-page InBody printout), or several scans (older ones). */
function pickMode(files, rerender) {
  if (files.length > 10) { toast('Up to 10 files at once', 'error'); return; }
  if (files.length === 1) { uploadScan(files, 'pages', rerender); return; }
  modal(`<h2>${icon('file-up')} ${files.length} files</h2>
    <div class="ob-list" id="mode">
      <button class="ob-row" data-m="pages">${icon('layers')}<div><b>One scan</b><span>Pages or photos of the same printout</span></div></button>
      <button class="ob-row" data-m="separate">${icon('history')}<div><b>Separate scans</b><span>${files.length} different measurements, e.g. older ones</span></div></button>
    </div>
    <div class="row end" style="margin-top:12px"><button class="btn ghost" data-close>Cancel</button></div>`, {
    onMount: (m, close) => {
      m.querySelector('#mode').onclick = (e) => { const b = e.target.closest('[data-m]'); if (!b) return; close(); uploadScan(files, b.dataset.m, rerender); };
    },
  });
}

async function uploadScan(files, mode, rerender) {
  const fd = new FormData();
  fd.append('mode', mode); // before the files, so the server knows it while they stream in
  fd.append('tz', String(tz()));
  for (const f of files) fd.append('file', await shrink(f));
  try {
    const { scans, jobs, scan, job } = await api('POST', '/body/scan', fd);
    rerender();
    follow(jobs || [job], rerender, (scans || [scan]).map((s) => s.id));
  } catch (e) { toast(e.message, 'error'); }
}

async function follow(jobs, rerender, ids = []) {
  if (!Array.isArray(jobs)) jobs = [jobs]; // a single job (retry)
  const done = await Promise.allSettled(jobs.map((j) => waitForJob(j)));
  const failed = done.filter((r) => r.status === 'rejected');
  if (failed.length) toast(failed[0].reason?.message || 'Could not read the scan', 'error');
  try {
    const [scans, profile] = await Promise.all([get('/body'), get('/coach/profile')]);
    await rerender();
    if (failed.length === jobs.length) return;
    if (ids.length > 1) { toast(`${ids.length - failed.length} scans read: check the numbers in the history`, 'ok'); return; }
    toast('Scan read: check the numbers', 'ok');
    const s = scans.find((x) => x.id === ids[0]);
    if (s) editModal(s, rerender);
  } catch (e) { toast(e.message, 'error'); }
}

function editModal(s, rerender, latest = null) {
  const d = s?.data || {};
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const field = ([k, label, unit]) => `<div><label>${label}${unit ? ` <span class="muted">(${unit})</span>` : ''}</label><input name="${k}" type="number" step="any" inputmode="decimal" min="${BOUNDS[k][0]}" max="${BOUNDS[k][1]}" value="${d[k] ?? ''}" placeholder="${latest?.data[k] ?? ''}"></div>`;
  const segField = ([k, label]) => `<div><label>${label}</label><input name="seg_${k}" type="number" step="any" inputmode="decimal" min="0.1" max="80" value="${d.segments?.[k] ?? ''}"></div>`;
  modal(`<h2>${icon('scale')} ${s ? 'Body scan' : 'Enter values'}</h2>
    ${s?.has_file ? `<div class="scan-pages ${s.pages > 1 ? 'multi' : ''}">${(s.page_mimes?.length ? s.page_mimes : [s.mime]).map((mime, i) => `<a class="scan-file" href="${fileUrl(s, i)}" data-view="scan" data-mime="${esc(mime)}">${mime === 'application/pdf' ? `${icon('file-up')} Open PDF` : `<img src="${fileUrl(s, i)}" alt="Scan">`}</a>`).join('')}</div>` : ''}
    ${s?.status === 'ok' && s.has_file ? `<p class="small muted" style="margin:6px 0 0">${icon('sparkles')} Read by the coach. Check the numbers against the printout.</p>` : ''}
    <form id="bf">
      <div class="grid2"><div><label>${icon('calendar')} Date</label><input name="measured_at" type="date" value="${s?.measured_at || today}" max="${today}" required></div>
      <div><label>Device</label><input name="device" value="${esc(s?.device || '')}" placeholder="e.g. InBody 570"></div></div>
      <div class="grid2">${METRICS.slice(0, 4).map(field).join('')}</div>
      <details ${METRICS.slice(4).some(([k]) => d[k] != null) ? 'open' : ''}><summary class="small muted" style="margin:12px 0 4px;cursor:pointer">More values</summary><div class="grid2">${METRICS.slice(4).map(field).join('')}</div></details>
      <details ${d.segments ? 'open' : ''}><summary class="small muted" style="margin:12px 0 4px;cursor:pointer">Lean mass per body part (kg)</summary><div class="grid2">${SEGMENTS.map(segField).join('')}</div></details>
      <label>Notes</label><input name="notes" value="${esc(s?.notes || '')}" placeholder="Optional">
      <div class="row end" style="margin-top:16px">${s ? `<button type="button" class="btn danger ghost" id="bdel">${icon('trash-2')}</button><span class="grow"></span>` : ''}<button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">${icon('check')} Save</button></div>
    </form>`, {
    onMount: (m, close) => {
      viewerLinks(m); // the scan opens full screen in the app, PDFs too
      $('#bf', m).onsubmit = async (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        const data = {};
        for (const [k] of METRICS) if (f.get(k) !== '') data[k] = Number(f.get(k));
        const seg = {};
        for (const [k] of SEGMENTS) if (f.get('seg_' + k) !== '') seg[k] = Number(f.get('seg_' + k));
        if (Object.keys(seg).length) data.segments = seg;
        const body = { measured_at: f.get('measured_at'), device: f.get('device'), notes: f.get('notes'), data, tz: tz() };
        try { s ? await patch(`/body/${s.id}`, body) : await post('/body', body); close(); toast('Saved', 'ok'); rerender(); }
        catch (err) { toast(err.message, 'error'); }
      };
      $('#bdel', m)?.addEventListener('click', async () => {
        if (!(await confirmBox('Delete this scan?', 'Delete'))) return;
        await del(`/body/${s.id}`); close(); rerender();
      });
    },
  });
}


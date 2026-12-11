// New Garmin/Strava imports (last 2 days) never went through the save screen, so nobody asked
// how they felt. When you open the app on Home, a small sheet asks, one activity at a time.
import { get, patch } from './api.js';
import { state } from './state.js';
import { isGerman } from './i18n.js';
import { modal, icon, esc, feelPicker, sportBadge, km, duration, when, toast } from './ui.js';

const skipKey = () => `feel-skip:${state.me?.id}`;
const skipped = () => new Set(JSON.parse(localStorage.getItem(skipKey()) || '[]'));
const skip = (id) => localStorage.setItem(skipKey(), JSON.stringify([...skipped(), id].slice(-50)));
const onHome = () => ['', '#', '#/'].includes(location.hash);
let busy = false;

export async function askFeelings() {
  if (busy || !state.me || !onHome() || document.querySelector('.modal-back')) return;
  busy = true;
  try {
    const no = skipped();
    const due = (await get('/activities/feeling-due')).filter((a) => !no.has(a.id));
    for (const a of due) {
      if (!onHome()) break;
      if (!(await askOne(a))) break; // closed without answering: ask again another time
    }
  } catch { /* offline or old server: the feed still asks */ }
  busy = false;
}

function askOne(a) {
  return new Promise((resolve) => {
    let answered = false;
    const from = a.source === 'garmin' ? 'Garmin' : 'Strava';
    const t = a.moving_s || a.elapsed_s;
    modal(`<div class="feel-sheet">
      <div class="row nowrap">${sportBadge(a.sport, 46)}<div class="grow" style="min-width:0"><small class="muted">${icon(a.source === 'garmin' ? 'watch' : 'route')} ${isGerman() ? `Neu von ${from}` : `New from ${from}`} · ${when(a.start_time)}</small>
        <b class="ellipsis" style="display:block;font-size:1.1rem" data-noi18n>${esc(a.title)}</b>
        <div class="small muted" data-noi18n>${[a.distance_m ? `${km(a.distance_m)} km` : '', t ? duration(t) : ''].filter(Boolean).join(' · ')}</div></div></div>
      <h2 style="margin:16px 0 10px">How did it feel?</h2>
      ${feelPicker(null, 'sheetFeel')}
      <div class="row end" style="margin-top:12px"><button class="btn ghost" id="notNow">Not now</button></div></div>`, {
      onMount: (m, close) => {
        m.querySelector('#sheetFeel').onclick = async (e) => {
          const b = e.target.closest('button[data-v]');
          if (!b || answered) return;
          answered = true;
          m.querySelectorAll('#sheetFeel button').forEach((x) => x.classList.toggle('on', x === b));
          navigator.vibrate?.(10);
          try {
            await patch(`/activities/${a.id}`, { feeling: Number(b.dataset.v) });
            const inFeed = document.querySelector(`.act-feel[data-feel="${a.id}"]`);
            if (inFeed) inFeed.hidden = true;
          } catch (err) { toast(err.message, 'error'); }
          setTimeout(close, 350);
        };
        m.querySelector('#notNow').onclick = () => { skip(a.id); answered = true; close(); };
      },
      onClose: () => resolve(answered),
    });
  });
}

/** Ask again when the app comes back to the front (a sync may have brought new ones). */
let started = false;
export function initFeelAsk() {
  if (started) return;
  started = true;
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(askFeelings, 1500); });
}

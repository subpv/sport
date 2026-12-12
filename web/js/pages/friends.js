import { isGerman } from '../i18n.js';
import { get, post, del, tz } from '../api.js';
import { state } from '../state.js';
import { $, esc, avatar, icon, km, durationWords, toast, confirmBox, loading } from '../ui.js';
import { inviteCard, shareFile, copyText } from '../share.js';

const SORTS = [['streak', 'flame', 'Streak'], ['distance', 'route', 'Km'], ['time', 'clock', 'Time'], ['count', 'activity', 'Workouts']];

/** A dot on "More" and a count on "Friends" while someone waits for your answer. */
export function markRequests(n) {
  state.me && (state.me.friend_requests = n);
  const badge = (sel, k) => document.querySelectorAll(sel).forEach((el) => {
    el.classList.toggle('has-req', k > 0);
    el.dataset.req = k > 0 ? String(k) : '';
  });
  badge('[data-nav="friends"], a[href="#/friends"].card', n);
  badge('[data-nav="more"]', n + (state.me?.feedback_done || 0)); // + answered feedback not read yet
}

/** The buttons for one person, depending on where you stand with them. */
export function friendButtons(u) {
  switch (u.relation) {
    case 'received': return `<button class="btn primary sm" data-accept="${u.id}">${icon('check')} Accept</button><button class="btn ghost sm" data-decline="${u.id}" title="Decline">${icon('x')}</button>`;
    case 'sent': return `<button class="btn ghost sm" data-cancel="${u.id}">${icon('clock')} Requested</button>`;
    case 'friends': return '';
    default: return `<button class="btn sm" data-add="${u.id}">${icon('user-plus')} Add</button>`;
  }
}

/** Click handling for those buttons; onChange re-draws. */
export function bindFriendButtons(root, onChange) {
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-accept], [data-decline], [data-cancel], [data-add], [data-unfriend]');
    if (!b) return;
    e.preventDefault();
    const d = b.dataset;
    try {
      if (d.add) { await post(`/friends/${d.add}`); toast('Friend request sent', 'ok'); }
      else if (d.accept) { await post(`/friends/${d.accept}`); toast('You are friends now', 'ok'); navigator.vibrate?.(12); }
      else if (d.decline) await del(`/friends/${d.decline}`);
      else if (d.cancel) { if (!(await confirmBox('Take back your friend request?', 'Take back'))) return; await del(`/friends/${d.cancel}`); }
      else if (d.unfriend) { if (!(await confirmBox('Remove from your friends? You no longer see each other\'s activities.', 'Remove'))) return; await del(`/friends/${d.unfriend}`); }
      await onChange?.();
    } catch (err) { toast(err.message, 'error'); }
  });
}

const personRow = (u) => `<div class="lb person">${avatar(u, 40)}<span class="ellipsis grow"><b>${esc(u.display_name)}</b><br><span class="small muted">@${esc(u.username)}</span></span><span class="row nowrap" style="gap:6px">${friendButtons(u)}</span></div>`;

const topTabs = (on) => `<div class="tabs page-tabs">${[['', 'users', 'Friends'], ['/invite', 'gift', 'Invite']].map(([h, ic, l]) => `<a href="#/friends${h}" class="${on === h ? 'on' : ''}">${icon(ic)} ${l}</a>`).join('')}</div>`;

export async function render(view, { params = [] } = {}) {
  if (params[0] === 'invite') return renderInvite(view);
  let sort = 'streak', users = [], fr = { incoming: [], friends: [], sent: [], others: [] }, q = '';
  view.innerHTML = `<h1>Friends</h1>
    ${topTabs('')}
    <div id="requests"></div>
    <p class="small muted">${icon('calendar')} Last 7 days</p>
    <div class="tabs" id="sortTabs">${SORTS.map(([k, ic, l]) => `<button data-s="${k}" title="${l}">${icon(ic)} ${l}</button>`).join('')}</div>
    <div class="card" id="lb"></div>
    <div class="sec-title"><span>Find friends</span>${icon('user-plus')}</div>
    <p class="small muted" style="margin-top:-4px">Everyone on this server. They see your activities once they accept.</p>
    <input id="find" type="search" placeholder="Search by name" autocomplete="off" style="margin-bottom:10px">
    <div class="card" id="people"></div>`;

  const drawBoard = () => {
    const key = { streak: (u) => u.streaks.week.current, distance: (u) => u.week.d, time: (u) => u.week.t, count: (u) => u.week.n }[sort];
    const list = [...users].sort((a, b) => key(b) - key(a));
    $('#lb').innerHTML = (list.length < 2 ? `<p class="muted small" style="margin:4px 0 10px">${icon('users')} No friends yet. Add someone below, then you see each other's workouts and streaks here.</p>` : '')
      + list.map((u, i) => `<a class="lb" href="#/athlete/${u.id}"><span class="rank ${i < 3 && list.length > 1 ? 'top' : ''}">${i < 3 && list.length > 1 ? icon(['crown', 'medal', 'award'][i]) : i + 1}</span>${avatar(u, 40)}
      <span class="ellipsis"><b>${esc(u.display_name)}</b>${u.id === state.me.id ? ' <span class="pill">you</span>' : ''}<br><span class="small muted">${icon('flame')} ${u.streaks.week.current} ${isGerman() ? 'Wo' : 'wk'} · ${icon('calendar')} ${u.streaks.week.sessions} ${isGerman() ? (u.streaks.week.sessions === 1 ? 'Training' : 'Trainings') : (u.streaks.week.sessions === 1 ? 'workout' : 'workouts')}</span></span>
      <b>${{ streak: `${u.streaks.week.current} ${isGerman() ? 'Wo' : 'wk'}`, distance: `${km(u.week.d, 1)} km`, time: durationWords(u.week.t), count: u.week.n }[sort]}</b></a>`).join('');
    view.querySelectorAll('#sortTabs button').forEach((b) => b.classList.toggle('on', b.dataset.s === sort));
  };
  const drawPeople = () => {
    $('#requests').innerHTML = fr.incoming.length ? `<div class="card req-card"><h3>${icon('user-plus')} Friend requests</h3>${fr.incoming.map(personRow).join('')}</div>` : '';
    const match = (u) => !q || `${u.display_name} ${u.username}`.toLowerCase().includes(q);
    const list = [...fr.sent, ...fr.others].filter(match);
    $('#people').innerHTML = list.length ? list.map(personRow).join('') : `<p class="muted small" style="margin:4px 0">${q ? 'Nobody found.' : 'You are friends with everyone here.'}</p>`;
    markRequests(fr.incoming.length);
  };
  const load = async () => {
    [users, fr] = await Promise.all([get(`/users?tz=${tz()}`), get('/friends')]);
    drawBoard(); drawPeople();
  };
  $('#sortTabs').onclick = (e) => { const b = e.target.closest('button'); if (b) { sort = b.dataset.s; drawBoard(); } };
  $('#find').oninput = (e) => { q = e.target.value.trim().toLowerCase(); drawPeople(); };
  bindFriendButtons(view, load);
  await load();
}

// ---- invite tab: your personal link (+ the server's invite code) to send to friends ----
async function renderInvite(view) {
  const de = isGerman();
  const L = (en, g) => (de ? g : en);
  view.innerHTML = `<h1>Friends</h1>${topTabs('/invite')}<div id="inv">${loading()}</div>`;
  const inv = await get('/invite');
  const msg = [
    L(`Join me on ${inv.name}! We track our workouts, keep our streaks and cheer each other on.`, `Komm zu ${inv.name}! Wir tracken unsere Trainings, halten unsere Streaks und feuern uns an.`),
    `${L('My invite link', 'Mein Einladungslink')}: ${inv.url}`,
    inv.code ? `${L('Invite code', 'Einladungscode')}: ${inv.code}` : '',
    inv.apk ? `${L('Android app (BrochStore)', 'Android-App (BrochStore)')}: ${inv.apk}` : '',
  ].filter(Boolean).join('\n');
  const row = (ic, label, value, key) => `<div class="inv-row"><span class="badge" style="--c:#3ddc97;width:38px;height:38px">${icon(ic)}</span>
    <div class="grow ellipsis"><div class="small muted">${label}</div><b class="ellipsis" data-noi18n>${esc(value)}</b></div>
    <button class="btn ghost sm" data-copy="${key}" title="${L('Copy', 'Kopieren')}">${icon('copy')}</button></div>`;
  $('#inv').innerHTML = `
    <div class="card inv-hero"><span class="badge" style="--c:#3ddc97;width:56px;height:56px">${icon('gift')}</span>
      <h2>${L('Invite your friends', 'Lade deine Freunde ein')}</h2>
      <p class="muted small">${L('Send them your link. Whoever signs up with it is your friend right away, no request needed.', 'Schick ihnen deinen Link. Wer sich damit anmeldet, ist sofort mit dir befreundet, ohne Anfrage.')}</p>
      <button class="btn primary big block" id="invShare">${icon('share-2')} ${L('Share invite', 'Einladung teilen')}</button></div>
    <div class="card">
      ${row('link', L('Your invite link', 'Dein Einladungslink'), inv.url, 'url')}
      ${inv.code ? row('key-round', L('Invite code', 'Einladungscode'), inv.code, 'code') : ''}
      ${inv.apk ? row('smartphone', L('Android app (BrochStore)', 'Android-App (BrochStore)'), inv.apk, 'apk') : ''}
      <button class="btn block" data-copy="all" style="margin-top:10px">${icon('copy')} ${L('Copy whole message', 'Ganze Nachricht kopieren')}</button>
    </div>
    <div class="sec-title"><span>${L('How it works', "So geht's")}</span>${icon('info')}</div>
    <div class="card inv-steps">
      <div><span class="step-n">1</span>${L('Your friend opens the link', 'Dein Freund öffnet den Link')}</div>
      <div><span class="step-n">2</span>${inv.apk ? L('Creates an account (in the browser or the Android app)', 'Legt ein Konto an (im Browser oder in der Android-App)') : L('Creates an account', 'Legt ein Konto an')}</div>
      <div><span class="step-n">3</span>${L("You're friends and see each other's workouts", 'Ihr seid befreundet und seht eure Trainings')}</div>
      ${inv.apk ? `<p class="small muted" style="margin:8px 0 0">${L('In the Android app: enter the server address', 'In der Android-App: Serveradresse eintragen')} <b data-noi18n>${esc(inv.server)}</b>${inv.code ? L(' and the invite code.', ' und den Einladungscode.') : '.'}</p>` : ''}
    </div>`;
  view.querySelectorAll('[data-copy]').forEach((b) => b.onclick = async () => {
    const text = { url: inv.url, code: inv.code, apk: inv.apk, all: msg }[b.dataset.copy];
    toast(await copyText(text) ? L('Copied', 'Kopiert') : L('Could not copy', 'Kopieren ging nicht'), 'ok');
  });
  $('#invShare').onclick = async () => {
    const b = $('#invShare'); b.disabled = true;
    const title = L(`Invite to ${inv.name}`, `Einladung zu ${inv.name}`);
    try {
      if (window.Capacitor?.isNativePlatform?.()) { // native share sheet: picture + text (WhatsApp, Signal ...)
        const png = await inviteCard({ inviter: state.me.display_name, name: inv.name, url: inv.url, de });
        await shareFile(png, de ? 'einladung.png' : 'invite.png', { text: msg, title });
      } else if (navigator.share) {
        await navigator.share({ title, text: msg }).catch((e) => { if (e.name !== 'AbortError') throw e; });
      } else {
        toast(await copyText(msg) ? L('Message copied: paste it in WhatsApp, Signal ...', 'Nachricht kopiert: in WhatsApp, Signal ... einfügen') : L('Could not copy', 'Kopieren ging nicht'), 'ok');
      }
    } catch (e) { toast(e.message || String(e), 'error'); }
    b.disabled = false;
  };
}

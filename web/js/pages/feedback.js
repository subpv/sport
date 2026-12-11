// Feedback: tell the admin what's broken or what you'd like. When it's done you get a message in the app.
// The admin sees everyone's feedback, answers and ticks it off; Claude can read the same list (Markdown)
// with a feedback key made here.
import { isGerman } from '../i18n.js';
import { get, post, patch, del, api, isNative, serverUrl, token } from '../api.js';
import { state } from '../state.js';
import { $, $$, esc, icon, avatar, toast, modal, loading, empty, when, sqlDate } from '../ui.js';
import { copyText } from '../share.js';
import { markRequests } from './friends.js';
import { installedVersion } from '../update.js';

const L = (en, de) => (isGerman() ? de : en);
const KINDS = () => [['bug', 'bug', L('Bug', 'Fehler'), '#ff6b70'], ['idea', 'lightbulb', L('Idea', 'Idee'), '#f2a541'], ['other', 'message-square-text', L('Other', 'Sonstiges'), '#4f9dff']];
const kindOf = (k) => KINDS().find(([id]) => id === k) || KINDS()[2];
const ago = (s) => when(sqlDate(s).toISOString());

/** Count on "More" and the Feedback tile while an answer waits to be read. */
export function markFeedback(n) {
  if (state.me) state.me.feedback_done = n;
  document.querySelectorAll('a[href="#/feedback"].card').forEach((el) => { el.classList.toggle('has-req', n > 0); el.dataset.req = n > 0 ? String(n) : ''; });
  markRequests(state.me?.friend_requests || 0); // the dot on "More" adds both up
}

/** App start / back to the front: "Your feedback is done" (once per answer, until you open the list). */
let lastCheck = 0;
export async function checkFeedbackDone() {
  if (!token() || Date.now() - lastCheck < 60000 || /^#\/feedback/.test(location.hash)) return;
  lastCheck = Date.now();
  let list;
  try { list = await get('/feedback/unseen'); } catch { return; }
  markFeedback(list.length);
  const told = new Set(JSON.parse(localStorage.getItem('fb-told') || '[]'));
  const fresh = list.filter((f) => !told.has(`${f.id}:${f.reply || ''}`));
  if (!fresh.length) return;
  fresh.forEach((f) => told.add(`${f.id}:${f.reply || ''}`));
  localStorage.setItem('fb-told', JSON.stringify([...told].slice(-100)));
  const f = fresh[0];
  modal(`<div class="fb-done-pop">
      <span class="badge" style="--c:#3ddc97;width:58px;height:58px">${icon('mail-check')}</span>
      <h2>${fresh.length > 1 ? L(`${fresh.length} of your feedbacks are done`, `${fresh.length} deiner Feedbacks sind erledigt`) : L('Your feedback is done', 'Dein Feedback ist erledigt')}</h2>
      <blockquote>${esc(f.text.length > 160 ? f.text.slice(0, 160) + '…' : f.text)}</blockquote>
      ${f.reply ? `<div class="fb-reply">${icon('message-circle')}<span>${esc(f.reply)}</span></div>` : ''}
      <div class="row nowrap" style="gap:8px;margin-top:14px"><button class="btn grow" data-close>${L('OK', 'OK')}</button><a class="btn primary grow" href="#/feedback" data-close>${L('Show', 'Ansehen')}</a></div>
    </div>`);
}

export async function render(view, { params = [] } = {}) {
  const admin = !!state.me.is_admin;
  const tab = admin && params[0] === 'all' ? 'all' : 'mine';
  view.innerHTML = `<h1>${icon('message-square-text')} Feedback</h1>
    ${admin ? `<div class="tabs page-tabs">${[['', 'user-round', L('Mine', 'Meins')], ['/all', 'inbox', L('All', 'Alle')]].map(([h, ic, l]) => `<a href="#/feedback${h}" class="${(tab === 'all') === !!h ? 'on' : ''}">${icon(ic)} ${l}</a>`).join('')}</div>` : ''}
    <div id="fb">${loading()}</div>`;
  return tab === 'all' ? renderAll($('#fb')) : renderMine($('#fb'));
}

// ---- send + my feedback ------------------------------------------------------------------
async function renderMine(box) {
  let kind = 'bug', image = null;
  const draw = (list) => {
    box.innerHTML = `
      <form class="card fb-form" id="fbf">
        <div class="fb-kinds">${KINDS().map(([k, ic, l, c]) => `<button type="button" data-k="${k}" style="--c:${c}" class="${k === kind ? 'on' : ''}">${icon(ic)} ${l}</button>`).join('')}</div>
        <textarea name="text" rows="4" maxlength="5000" placeholder="${L('What happened, or what would you like? The more exact, the faster it gets fixed.', 'Was ist passiert oder was wünschst du dir? Je genauer, desto schneller ist es gelöst.')}"></textarea>
        <div class="row nowrap" style="gap:8px">
          <label class="btn ghost sm fb-pic">${icon('image')} <span>${L('Screenshot', 'Screenshot')}</span><input type="file" accept="image/*" hidden></label>
          <span class="grow"></span>
          <button class="btn primary" id="fbSend">${icon('send')} ${L('Send', 'Senden')}</button>
        </div>
        <div id="fbPrev"></div>
        <p class="small muted" style="margin:8px 0 0">${icon('info')} ${L("Goes straight to the admin. You'll get a message here as soon as it's done.", 'Geht direkt an den Admin. Du bekommst hier eine Nachricht, sobald es erledigt ist.')}</p>
      </form>
      <div class="sec-title"><span>${L('Your feedback', 'Dein Feedback')}</span>${icon('history')}</div>
      <div id="fbList">${list.length ? list.map(mineItem).join('') : `<div class="card">${empty('message-square-text', L('Nothing sent yet.', 'Noch nichts gesendet.'))}</div>`}</div>`;
    const f = $('#fbf');
    f.querySelector('.fb-kinds').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; kind = b.dataset.k; $$('.fb-kinds button', f).forEach((x) => x.classList.toggle('on', x === b)); };
    f.querySelector('input[type=file]').onchange = async (e) => {
      const file = e.target.files?.[0]; if (!file) return;
      try { image = await shrink(file); } catch { toast(L('The picture could not be read', 'Das Bild konnte nicht gelesen werden'), 'error'); return; }
      $('#fbPrev').innerHTML = `<div class="fb-thumb"><img src="${image}" alt=""><button type="button" class="btn ghost sm" id="fbNoPic" title="${L('Remove', 'Entfernen')}">${icon('x')}</button></div>`;
      $('#fbNoPic').onclick = () => { image = null; $('#fbPrev').innerHTML = ''; e.target.value = ''; };
    };
    f.onsubmit = async (e) => {
      e.preventDefault();
      const text = f.text.value.trim();
      if (text.length < 3) { toast(L('Please write a few words', 'Bitte schreib ein paar Worte'), 'error'); f.text.focus(); return; }
      const btn = $('#fbSend'); btn.disabled = true;
      try {
        await post('/feedback', { kind, text, image, context: await context() });
        toast(L('Thanks! Your feedback is on its way.', 'Danke! Dein Feedback ist unterwegs.'), 'ok');
        image = null; kind = 'bug';
        draw(await get('/feedback'));
      } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
    };
  };
  const list = await get('/feedback');
  draw(list);
  // opening the list = the answers are read
  if (list.some((x) => x.status === 'done' && !x.seen)) post('/feedback/seen').then(() => markFeedback(0)).catch(() => {});
}

const statusPill = (f) => (f.status === 'done'
  ? `<span class="pill fb-st done">${icon('circle-check')} ${L('Done', 'Erledigt')}</span>`
  : `<span class="pill fb-st open">${icon('clock')} ${L('Open', 'Offen')}</span>`);

function mineItem(f) {
  const [, ic, label, c] = kindOf(f.kind);
  return `<div class="card fb-item ${f.status === 'done' && !f.seen ? 'fb-new' : ''}">
    <div class="row nowrap" style="gap:10px"><span class="badge" style="--c:${c};width:34px;height:34px">${icon(ic)}</span>
      <div class="grow"><b>${label}</b><div class="small muted">${ago(f.created_at)}${f.image ? ` · ${icon('image')}` : ''}</div></div>${statusPill(f)}</div>
    <p class="fb-text">${esc(f.text)}</p>
    ${f.status === 'done' ? `<div class="fb-reply">${icon('message-circle')}<span>${f.reply ? esc(f.reply) : L('Done, thanks for telling!', 'Erledigt, danke fürs Melden!')}</span></div>` : ''}
  </div>`;
}

/** Phone screenshots are big: send a JPEG of at most 1600 px. */
function shrink(file) {
  return new Promise((ok, bad) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      ok(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = bad;
    img.src = URL.createObjectURL(file);
  });
}

/** Where it happened: helps to find the problem without asking back. */
async function context() {
  const ua = navigator.userAgent;
  const platform = isNative() ? 'android app' : /Electron/.test(ua) ? 'desktop app' : /Android|iPhone|iPad/.test(ua) ? 'phone browser' : 'browser';
  return {
    page: state.prevPage || null, lang: isGerman() ? 'de' : 'en', platform,
    app: isNative() ? await installedVersion().catch(() => null) : null,
    screen: `${innerWidth}x${innerHeight}`,
  };
}

// ---- admin: everyone's feedback ----------------------------------------------------------
async function renderAll(box) {
  let status = 'open';
  const draw = async () => {
    const [list, key] = await Promise.all([get(`/admin/feedback?status=${status}`), get('/admin/feedback-key')]);
    box.innerHTML = `
      <div class="row nowrap" style="gap:8px;margin-bottom:10px">
        <div class="tabs grow" id="fbSt" style="margin:0">${[['open', L('Open', 'Offen')], ['done', L('Done', 'Erledigt')], ['all', L('All', 'Alle')]].map(([k, l]) => `<button data-s="${k}" class="${k === status ? 'on' : ''}">${l}</button>`).join('')}</div>
        <button class="btn sm" id="fbMd" title="${L('Copy as text for Claude', 'Als Text für Claude kopieren')}">${icon('copy')} Claude</button>
      </div>
      ${list.length ? list.map(adminItem).join('') : `<div class="card">${empty('inbox', status === 'open' ? L('Nothing open. 🎉', 'Nichts offen. 🎉') : L('Nothing here.', 'Hier ist nichts.'))}</div>`}
      <div class="sec-title"><span>${L('Access for Claude', 'Zugang für Claude')}</span>${icon('key-round')}</div>
      <div class="card">
        <p class="small muted" style="margin-top:0">${L('With a feedback key, Claude reads the open feedback straight from the server and ticks it off when it is fixed. The sender then gets a message.', 'Mit einem Feedback-Schlüssel liest Claude das offene Feedback direkt vom Server und hakt es ab, wenn es gelöst ist. Der Absender bekommt dann eine Nachricht.')}</p>
        <p class="small" style="margin:6px 0 10px">${key.exists ? `${icon('circle-check')} ${L('Key active since', 'Schlüssel aktiv seit')} ${ago(key.created_at)}` : `${icon('info')} ${L('No key yet.', 'Noch kein Schlüssel.')}`}</p>
        <div class="row nowrap" style="gap:8px"><button class="btn grow" id="fbKey">${icon('key-round')} ${key.exists ? L('New key', 'Neuer Schlüssel') : L('Create key', 'Schlüssel erstellen')}</button>
          ${key.exists ? `<button class="btn ghost" id="fbKeyOff" title="${L('Turn off', 'Abschalten')}">${icon('trash-2')}</button>` : ''}</div>
      </div>`;
    $('#fbSt').onclick = (e) => { const b = e.target.closest('button'); if (b) { status = b.dataset.s; draw(); } };
    $('#fbMd').onclick = async () => {
      const res = await api('GET', `/admin/feedback?status=${status}&format=md`, null, { raw: true });
      toast(await copyText(await res.text()) ? L('Copied: paste it into Claude', 'Kopiert: bei Claude einfügen') : L('Could not copy', 'Kopieren ging nicht'), 'ok');
    };
    $('#fbKey').onclick = async () => {
      const { key: k, url } = await post('/admin/feedback-key');
      modal(`<h2>${icon('key-round')} ${L('Feedback key', 'Feedback-Schlüssel')}</h2>
        <p class="small muted" style="margin-top:0">${L('Shown only now. Keep it like a password; a new key replaces this one.', 'Wird nur jetzt angezeigt. Wie ein Passwort behandeln; ein neuer Schlüssel ersetzt diesen.')}</p>
        <div class="fb-key" data-noi18n>${esc(k)}</div>
        <button class="btn primary block" id="kCopy">${icon('copy')} ${L('Copy key', 'Schlüssel kopieren')}</button>
        <div class="plan-hint" style="margin-top:12px">${icon('info')}<span>${L('For Claude Code on the web: let it reach', 'Für Claude Code im Web: Zugriff erlauben auf')} <b data-noi18n>${esc(new URL(url).host)}</b> ${L("and save this key for that host when Claude asks for it (it's typed into a secure form, never into the chat). Then say: “read the feedback”.", 'und diesen Schlüssel für diese Adresse speichern, wenn Claude danach fragt (er kommt in ein sicheres Formular, nie in den Chat). Dann sag: „lies das Feedback“.')}</span></div>`,
      { onMount: (el) => { el.querySelector('#kCopy').onclick = async () => toast(await copyText(k) ? L('Copied', 'Kopiert') : L('Could not copy', 'Kopieren ging nicht'), 'ok'); } });
      draw();
    };
    $('#fbKeyOff') && ($('#fbKeyOff').onclick = async () => { await del('/admin/feedback-key'); toast(L('Key turned off', 'Schlüssel abgeschaltet'), 'ok'); draw(); });
    box.querySelectorAll('[data-done]').forEach((b) => b.onclick = async () => {
      const id = b.dataset.done;
      const reply = box.querySelector(`[data-reply="${id}"]`)?.value.trim();
      b.disabled = true;
      try { await patch(`/admin/feedback/${id}`, { status: 'done', reply }); toast(L('Done: the sender gets a message', 'Erledigt: der Absender bekommt eine Nachricht'), 'ok'); draw(); }
      catch (err) { toast(err.message, 'error'); b.disabled = false; }
    });
    box.querySelectorAll('[data-reopen]').forEach((b) => b.onclick = async () => { await patch(`/admin/feedback/${b.dataset.reopen}`, { status: 'open' }); draw(); });
    box.querySelectorAll('.fb-shot img').forEach((im) => im.onclick = () => modal(`<img src="${im.src}" alt="" style="width:100%;border-radius:12px">`, { wide: true }));
  };
  await draw();
}

function adminItem(f) {
  const [, ic, label, c] = kindOf(f.kind);
  const ctx = [f.context.platform, f.context.app && `v${f.context.app}`, f.context.page, f.context.lang].filter(Boolean).join(' · ');
  return `<div class="card fb-item">
    <div class="row nowrap" style="gap:10px">${avatar(f.user, 34)}
      <div class="grow ellipsis"><b>${esc(f.user.display_name)}</b> <span class="fb-kind" style="--c:${c}">${icon(ic)} ${label}</span><div class="small muted">#${f.id} · ${ago(f.created_at)}${ctx ? ` · <span data-noi18n>${esc(ctx)}</span>` : ''}</div></div>${statusPill(f)}</div>
    <p class="fb-text">${esc(f.text)}</p>
    ${f.image ? `<div class="fb-shot"><img src="${esc(f.image)}?token=${encodeURIComponent(token())}" alt="" loading="lazy"></div>` : ''}
    ${f.status === 'done'
      ? `${f.reply ? `<div class="fb-reply">${icon('message-circle')}<span>${esc(f.reply)}</span></div>` : ''}<button class="btn ghost sm" data-reopen="${f.id}" style="margin-top:8px">${icon('rotate-ccw')} ${L('Reopen', 'Wieder öffnen')}</button>`
      : `<textarea data-reply="${f.id}" rows="2" placeholder="${L('Answer (optional): what changed?', 'Antwort (optional): was wurde geändert?')}"></textarea>
         <button class="btn primary block" data-done="${f.id}" style="margin-top:8px">${icon('check')} ${L('Mark done', 'Erledigt')}</button>`}
  </div>`;
}

// "About you" on the Body page: birthday (shown as the age), sex, weight, height, injuries.
// Every field saves on its own; the coach uses all of it for plans and weights.
import { patch } from '../api.js';
import { isGerman } from '../i18n.js';
import { minmax } from '../ranges.js';
import { $, $$, esc, icon, toast } from '../ui.js';

/** Full years since a birthday (YYYY-MM-DD), or null. */
export function ageFrom(birthdate, today = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthdate || '');
  if (!m) return null;
  const [y, mo, d] = m.slice(1).map(Number);
  let age = today.getFullYear() - y;
  if (today.getMonth() + 1 < mo || (today.getMonth() + 1 === mo && today.getDate() < d)) age--;
  return age;
}

export const youAre = (age) => (isGerman() ? `Du bist ${age} Jahre alt` : `You're ${age}`);
const ageText = (age) => (age == null ? '' : isGerman() ? `${age} Jahre` : `${age} years`);
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

/**
 * The age box: shows "23 years"; tapping it opens the date picker for the birthday.
 * `name` is the input's name, for forms.
 */
export function birthdayField(birthdate, age, name = 'birthdate') {
  return `<label class="bday" data-noi18n>
      <span class="bday-age">${age != null ? ageText(age) : `<span class="muted">${isGerman() ? 'Geburtstag' : 'Birthday'}</span>`}</span>
      <span class="bday-date small muted">${birthdate ? new Date(birthdate + 'T12:00:00').toLocaleDateString(isGerman() ? 'de-DE' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : ''}</span>
      ${icon('calendar')}
      <input type="date" name="${name}" value="${esc(birthdate || '')}" min="1920-01-01" max="${today()}">
    </label>`;
}

/** Wires a birthday box: the picker opens on tap; `onPick(date, age)` runs once a date is chosen. */
export function bindBirthday(root, onPick) {
  $$('.bday', root).forEach((box) => {
    const input = $('input', box);
    // the input covers the box (tap = native picker); showPicker also opens it where a tap on the text would not
    box.addEventListener('click', (e) => { if (e.target === input) { try { input.showPicker(); } catch { /* opens anyway */ } } });
    input.addEventListener('change', () => {
      const age = ageFrom(input.value);
      if (age == null || age < 5) return;
      $('.bday-age', box).textContent = ageText(age);
      $('.bday-date', box).textContent = new Date(input.value + 'T12:00:00').toLocaleDateString(isGerman() ? 'de-DE' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
      onPick?.(input.value, age);
    });
  });
}

export function aboutCard(p, latestScan) {
  const v = p || {};
  const fromScan = latestScan?.data?.weight_kg != null;
  return `<div class="card about" id="about">
      <b>${icon('user-round')} About you</b>
      <div class="grid2">
        <div><label>${icon('cake')} Age</label>${birthdayField(v.birthdate, v.birthdate ? v.age : null)}</div>
        <div><label>${icon('user-round')} Sex</label><div class="ob-seg pick-seg" id="sexPick">${[['male', 'Male'], ['female', 'Female']].map(([x, l]) => `<button type="button" class="${v.sex === x ? 'on' : ''}" data-v="${x}">${l}</button>`).join('')}</div></div>
        <div><label>${icon('scale')} Weight kg</label><input name="weight_kg" type="number" step="any" inputmode="decimal" ${minmax('weight_kg')} value="${v.weight_kg ?? ''}"></div>
        <div><label>${icon('ruler')} Height cm</label><input name="height_cm" type="number" inputmode="numeric" ${minmax('height_cm')} value="${v.height_cm ?? ''}"></div>
      </div>
      ${fromScan ? `<div class="small muted">${icon('refresh-cw')} Weight updates with every new scan.</div>` : ''}
      <label>${icon('heart-pulse')} Injuries / limits</label><textarea name="injuries" placeholder="Sensitive left knee, no overhead pressing">${esc(v.injuries || '')}</textarea>
    </div>`;
}

export function bindAbout(root) {
  const card = $('#about', root);
  if (!card) return;
  const save = async (body, msg = 'Saved') => {
    try { await patch('/coach/profile', body); toast(msg, 'ok'); return true; } catch (err) { toast(err.message, 'error'); return false; }
  };
  bindBirthday(card, (birthdate, age) => save({ birthdate }, youAre(age)));
  // tap again to clear: sex is optional
  $$('#sexPick button', card).forEach((c) => (c.onclick = () => {
    const on = !c.classList.contains('on');
    $$('#sexPick button', card).forEach((x) => x.classList.toggle('on', on && x === c));
    save({ sex: on ? c.dataset.v : null });
  }));
  $$('input[type=number], textarea', card).forEach((el) => {
    let last = el.value;
    el.addEventListener('change', async () => {
      if (el.value === last) return;
      if (el.type === 'number' && el.value && !el.checkValidity()) { el.reportValidity(); return; }
      if (await save({ [el.name]: el.value })) last = el.value;
    });
  });
}

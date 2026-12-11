import { icon, avatar, esc } from '../ui.js';
import { state } from '../state.js';
import { markRequests } from './friends.js';
import { markFeedback } from './feedback.js';

const ITEMS = [['#/trophies', 'trophy', 'Trophies', '#f2a541'], ['#/friends', 'users', 'Friends', '#4f9dff'], ['#/gym', 'dumbbell', 'Gyms', '#8065ab'], ['#/body', 'scale', 'Body', '#a48be0'], ['#/feedback', 'message-square-text', 'Feedback', '#3ddc97'], ['#/settings', 'settings', 'Settings', '#8d96a7']];

export async function render(view) {
  view.innerHTML = `
    <a class="card list-row" href="#/athlete/${state.me.id}">${avatar(state.me, 52)}<div class="grow"><b style="font-size:1.15rem">${esc(state.me.display_name)}</b><div class="small muted">@${esc(state.me.username)}</div></div><span class="chev">${icon('chevron-right')}</span></a>
    <div class="grid2">${ITEMS.map(([h, ic, l, c]) => `<a class="card" href="${h}" style="display:flex;flex-direction:column;gap:10px;margin:0"><span class="badge" style="--c:${c};width:44px;height:44px">${icon(ic)}</span><b>${l}</b></a>`).join('')}</div>`;
  markRequests(state.me.friend_requests || 0); // someone waits for your answer
  markFeedback(state.me.feedback_done || 0); // an answer to your feedback waits
}

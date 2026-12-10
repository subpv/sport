export async function render(view) {
  view.innerHTML = `<h1>More</h1>
    ${[['#/trophies', '🏆', 'Trophies'], ['#/friends', '👥', 'Friends & leaderboard'], ['#/gym', '🏋️', 'Gyms & equipment'], ['#/settings', '⚙️', 'Settings']]
      .map(([h, i, l]) => `<a class="card row between" href="${h}" style="display:flex"><span style="font-size:1.05rem">${i}&nbsp;&nbsp;${l}</span><span class="muted">›</span></a>`).join('')}`;
}

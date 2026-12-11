// The server's flyover renderer (web/flyover.html in headless Chromium): fly.start(activity, lang) once,
// then fly.frame(k) for every frame, each a JPEG for ffmpeg. Nothing here talks to the API.
window.fly = {
  async start(activity, lang) {
    localStorage.setItem('lang', lang === 'de' ? 'de' : 'en');
    const { flyoverRender } = await import('./map.js');
    await document.fonts.load('800 40px Inter').catch(() => {});
    this.r = flyoverRender(document.getElementById('map'), activity);
    return this.r.ready;
  },
  frame(k) { return this.r.frame(k); },
};
window.flyReady = true;

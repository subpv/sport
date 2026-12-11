// Photos, scans and PDFs open right here in the app, full screen, instead of in the browser.
// Swipe sideways between files, pinch or double-tap to zoom, back button or ✕ to close.
// PDFs are drawn with pdf.js (web/vendor), loaded only the first time one is opened.
import { icon, onBack, toast, NO_POSTER } from './ui.js';
import { token } from './api.js';

let pdfjs = null;
async function loadPdfJs() {
  if (!pdfjs) {
    const base = new URL('../vendor/', import.meta.url).href;
    pdfjs = await import(`${base}pdf.min.mjs`);
    pdfjs.GlobalWorkerOptions.workerSrc = `${base}pdf.worker.min.mjs`;
  }
  return pdfjs;
}

/** Bytes of a file of ours (sends the login along, so it also works for the native app). */
async function fetchBytes(url) {
  const r = await fetch(url, { headers: token() ? { authorization: `Bearer ${token()}` } : {} });
  if (!r.ok) throw new Error(`Could not load the file (${r.status})`);
  return new Uint8Array(await r.arrayBuffer());
}

/**
 * items: [{ url, mime }] (images, videos or PDFs). Opens at `start`.
 */
export function openViewer(items, start = 0) {
  const el = document.createElement('div');
  el.className = 'viewer';
  el.innerHTML = `<div class="v-track">${items.map((it, i) => `<div class="v-slide" data-i="${i}"><div class="v-zoom">${
    it.mime === 'application/pdf' ? '<div class="v-pdf"><span class="spinner"></span></div>'
      : it.mime?.startsWith('video') ? `<video src="${it.url}" poster="${NO_POSTER}" controls playsinline ${i === start ? 'autoplay' : ''}></video>`
        : `<img src="${it.url}" alt="" draggable="false">`}</div></div>`).join('')}</div>
    <div class="v-bar"><span class="v-count" data-noi18n>${items.length > 1 ? `${start + 1}/${items.length}` : ''}</span>
      <button class="icon-btn v-close" title="Close">${icon('x')}</button></div>`;
  document.body.append(el);
  document.body.classList.add('viewing');
  const track = el.querySelector('.v-track');
  requestAnimationFrame(() => { track.scrollLeft = start * track.clientWidth; });

  let closed = false;
  const unBack = onBack(() => close());
  function close() {
    if (closed) return;
    closed = true; unBack();
    el.querySelectorAll('video').forEach((v) => v.pause());
    el.remove();
    document.body.classList.remove('viewing');
  }
  el.querySelector('.v-close').onclick = close;
  track.addEventListener('scroll', () => {
    const i = Math.round(track.scrollLeft / track.clientWidth);
    const c = el.querySelector('.v-count'); if (c && items.length > 1) c.textContent = `${i + 1}/${items.length}`;
    el.querySelectorAll('.v-slide').forEach((s, k) => { if (k !== i) { s.querySelector('video')?.pause(); setZoom(s, 1); } });
  }, { passive: true });

  // PDFs: every page as a picture, as wide as the screen (sharp up to about 2x zoom)
  items.forEach(async (it, i) => {
    if (it.mime !== 'application/pdf') return;
    const box = el.querySelector(`.v-slide[data-i="${i}"] .v-pdf`);
    try {
      const lib = await loadPdfJs();
      const doc = await lib.getDocument({ data: await fetchBytes(it.url), isEvalSupported: false }).promise;
      box.innerHTML = '';
      const width = Math.min(track.clientWidth, 900) * Math.min(3, (devicePixelRatio || 1) * 2);
      for (let p = 1; p <= doc.numPages && !closed; p++) {
        const page = await doc.getPage(p);
        const vp = page.getViewport({ scale: 1 });
        const view = page.getViewport({ scale: width / vp.width });
        const c = document.createElement('canvas');
        c.width = Math.round(view.width); c.height = Math.round(view.height);
        box.append(c);
        await page.render({ canvasContext: c.getContext('2d'), viewport: view }).promise;
      }
    } catch (e) { box.innerHTML = `<p class="muted">${icon('info')} ${e.message}</p>`; toast(e.message, 'error'); }
  });

  // zoom: two fingers to pinch, double-tap to toggle; a zoomed slide pans instead of swiping on
  el.querySelectorAll('.v-slide').forEach((slide) => {
    const pts = new Map();
    let pinch = null, lastTap = 0;
    slide.addEventListener('pointerdown', (e) => {
      pts.set(e.pointerId, e);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: slide._z || 1, x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
      }
    });
    slide.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, e);
      if (!pinch || pts.size !== 2) return;
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      setZoom(slide, pinch.z * (d / pinch.d), pinch.x, pinch.y);
    });
    const up = (e) => {
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (e.type !== 'pointerup' || e.pointerType === 'mouse' && e.button !== 0) return;
      const now = Date.now();
      if (now - lastTap < 300) { setZoom(slide, (slide._z || 1) > 1.05 ? 1 : 2.5, e.clientX, e.clientY); lastTap = 0; } else lastTap = now;
    };
    slide.addEventListener('pointerup', up);
    slide.addEventListener('pointercancel', up);
  });
  return { close };
}

/** Zoom a slide to z (1..4) around a point on screen, keeping that point under the fingers. */
function setZoom(slide, z, cx, cy) {
  z = Math.max(1, Math.min(4, z));
  const old = slide._z || 1;
  if (Math.abs(z - old) < 0.001) return;
  const r = slide.getBoundingClientRect();
  const px = (cx ?? r.left + r.width / 2) - r.left, py = (cy ?? r.top + r.height / 2) - r.top;
  const fx = (slide.scrollLeft + px) / old, fy = (slide.scrollTop + py) / old;
  slide._z = z;
  slide.querySelector('.v-zoom').style.width = `${z * 100}%`;
  slide.classList.toggle('zoomed', z > 1.01);
  slide.scrollLeft = fx * z - px;
  slide.scrollTop = fy * z - py;
}

/** Click handler for links to our own files: opens them in the viewer instead of the browser. */
export function viewerLinks(root, selector = 'a[data-view]') {
  root.addEventListener('click', (e) => {
    const a = e.target.closest(selector);
    if (!a || !root.contains(a)) return;
    e.preventDefault();
    const group = a.dataset.view ? [...root.querySelectorAll(`${selector}[data-view="${a.dataset.view}"]`)] : [a];
    openViewer(group.map((x) => ({ url: x.href, mime: x.dataset.mime || 'image/jpeg' })), Math.max(0, group.indexOf(a)));
  });
}

// Phone notifications for planned outdoor sessions that will get wet: the evening before
// (19:00), or on the morning of the day (7:00) if that's too late. Rebuilt from the latest
// forecast whenever the plan or the home screen loads. Android app only.
import { t } from './i18n.js';
import { weatherAdvice } from './ui.js';
import { state } from './state.js';

const FIRST_ID = 7100, MAX = 20;
const plugin = () => (window.Capacitor?.isNativePlatform?.() ? window.Capacitor.registerPlugin('LocalNotifications') : null);
const at = (ymd, days, hour) => { const d = new Date(ymd + 'T00:00:00'); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return d; };

let last = '';
export async function scheduleWeatherAlerts(sessions) {
  const ln = plugin();
  if (!ln || !Array.isArray(sessions)) return;
  const now = Date.now();
  const list = sessions
    .filter((s) => s.weather?.warn && !s.activity_id && !s.skipped)
    .map((s) => {
      const when = [at(s.date, -1, 19), at(s.date, 0, 7)].find((d) => d.getTime() > now + 60000);
      if (!when) return null;
      const a = weatherAdvice(s.weather, s.sport);
      const tomorrow = when.getDate() !== new Date(s.date + 'T12:00:00').getDate();
      return { when, title: `${a.title} · ${s.title}`, body: `${tomorrow ? t('Tomorrow') : t('Today')}: ${a.text}`, id: s.id };
    })
    .filter(Boolean).slice(0, MAX);
  const key = JSON.stringify(list.map((x) => [x.id, x.when.getTime(), x.title]));
  if (key === last) return; // nothing changed since the last run
  last = key;
  try {
    const old = Array.from({ length: MAX }, (_, i) => ({ id: FIRST_ID + i }));
    await ln.cancel({ notifications: old }).catch(() => {});
    if (!list.length || !state.me) return;
    const perm = await ln.checkPermissions().catch(() => ({}));
    if (perm.display !== 'granted' && (await ln.requestPermissions().catch(() => ({}))).display !== 'granted') return;
    await ln.schedule({
      notifications: list.map((x, i) => ({
        id: FIRST_ID + i, title: x.title, body: x.body,
        schedule: { at: x.when, allowWhileIdle: true },
        extra: { url: `#/coach/plan` },
      })),
    });
  } catch { /* notifications are a bonus */ }
}

// How much to drink after a workout. Estimates the sweat loss from sport, time, intensity and
// body weight (no thermometer, so it assumes mild conditions), then recommends replacing about
// 125% of it over the next hours, as sports-medicine guidance suggests (you keep losing some).

import { db } from '../db.js';

// Sweat rate in litres per hour at a moderate effort for a ~70 kg person, mild weather.
const RATE = { run: 0.9, ride: 0.7, hike: 0.6, walk: 0.35, swim: 0.4, gym: 0.5, other: 0.55 };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round50 = (ml) => Math.round(ml / 50) * 50;

/**
 * @returns {{ sweat_ml, drink_ml, electrolytes }} or null for very short sessions.
 * electrolytes: long or big sessions, where water alone isn't ideal.
 */
export function hydration({ sport, moving_s, elapsed_s, distance_m, weight_kg }) {
  const secs = moving_s || elapsed_s || 0;
  if (secs < 10 * 60) return null;
  const h = secs / 3600;
  let intensity = 1;
  if (distance_m > 0) {
    const kmh = distance_m / 1000 / h;
    if (sport === 'run') intensity = clamp(kmh / 9, 0.75, 1.35);       // 9 km/h (6:40/km) = moderate
    else if (sport === 'ride') intensity = clamp(kmh / 24, 0.7, 1.35);
    else if (sport === 'walk' || sport === 'hike') intensity = clamp(kmh / 5, 0.75, 1.3);
  }
  const body = weight_kg ? clamp(weight_kg / 70, 0.75, 1.4) : 1;
  const sweat = (RATE[sport] ?? RATE.other) * intensity * body * h * 1000;
  return {
    sweat_ml: round50(sweat),
    drink_ml: Math.max(250, round50(sweat * 1.25)),
    electrolytes: h >= 1.5 || sweat >= 1500,
  };
}

/** For an activity row: uses the owner's weight from their coach profile. */
export function hydrationFor(a) {
  const weight = db.prepare('SELECT weight_kg FROM coach_profiles WHERE user_id = ?').get(a.user_id)?.weight_kg;
  return hydration({ ...a, weight_kg: weight });
}

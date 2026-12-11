import { db } from '../db.js';
// Body composition values (InBody, Tanita, Boditrax, Withings, smart scales...): one list of
// metrics shared by validation, the scan reader prompt and the coach context.
export const METRICS = [
  // key, label, unit, min, max
  ['weight_kg', 'Weight', 'kg', 30, 300], // same as the profile (lib/ranges.js)
  ['muscle_kg', 'Skeletal muscle mass', 'kg', 5, 150],
  ['fat_pct', 'Body fat', '%', 1, 75],
  ['fat_kg', 'Body fat mass', 'kg', 0.5, 250],
  ['lean_kg', 'Fat-free mass', 'kg', 10, 200],
  ['water_l', 'Total body water', 'L', 5, 120],
  ['protein_kg', 'Protein', 'kg', 1, 40],
  ['minerals_kg', 'Minerals', 'kg', 0.5, 15],
  ['visceral', 'Visceral fat level', '', 1, 60],
  ['bmr_kcal', 'Basal metabolic rate', 'kcal', 500, 5000],
  ['bmi', 'BMI', '', 10, 80],
  ['score', 'Score', '/100', 0, 100],
  ['metabolic_age', 'Metabolic age', 'years', 5, 120],
];
export const SEGMENTS = ['right_arm', 'left_arm', 'trunk', 'right_leg', 'left_leg'];

const num = (v, min, max) => {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : null;
};

const rangeError = (label, min, max, unit) => Object.assign(new Error(`${label} must be between ${min} and ${max}${unit ? (unit === '%' ? ' %' : ` ${unit}`) : ''}`), { status: 400 });
const given = (v) => v != null && v !== '';

/**
 * Keeps only known metrics with plausible numbers. segments: lean mass per body part in kg.
 * strict (typed in by a person): a value out of range is an error instead of being dropped.
 */
export function cleanValues(v = {}, { strict = false } = {}) {
  const out = {};
  for (const [key, label, unit, min, max] of METRICS) {
    const n = num(v[key], min, max);
    if (n != null) out[key] = n;
    else if (strict && given(v[key])) throw rangeError(label, min, max, unit);
  }
  if (v.segments && typeof v.segments === 'object') {
    const seg = {};
    for (const k of SEGMENTS) {
      const n = num(v.segments[k], 0.1, 80);
      if (n != null) seg[k] = n;
      else if (strict && given(v.segments[k])) throw rangeError(`Lean mass (${k.replace('_', ' ')})`, 0.1, 80, 'kg');
    }
    if (Object.keys(seg).length) out.segments = seg;
  }
  return out;
}

export const cleanDate = (d, fallback) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !Number.isNaN(Date.parse(d)) ? d : fallback);

export const SCAN_SYSTEM = `You read body composition reports (InBody, Tanita, Boditrax, Withings, Evolt, smart-scale apps and similar printouts or screenshots) and turn them into JSON. You only extract numbers that are printed; you never guess.`;

export function scanPrompt(pages = 1) {
  return `Read the attached body composition report${pages > 1 ? ` (${pages} attached files: pages or photos of the SAME report; combine the values from all of them)` : ''} and reply with ONLY this JSON (no prose, no code fence):
{
  "measured_at": "YYYY-MM-DD or null",
  "device": "machine/app name if printed, else null",
${METRICS.map(([k, label, unit]) => `  "${k}": number or null,  // ${label}${unit ? ` (${unit})` : ''}`).join('\n')}
  "segments": { ${SEGMENTS.map((s) => `"${s}": kg or null`).join(', ')} },  // segmental LEAN mass
  "notes": "one short sentence on anything notable, or null"
}
Rules: all masses in kg. Body fat % is a percentage, not kg. "Skeletal muscle mass" (SMM) is not "muscle mass"/"soft lean mass": use SMM for muscle_kg when both are printed, otherwise the muscle value shown. If the image is not a body composition report, reply {"error": "not a body composition report"}.`;
}

/** Text block for the coach: latest values, change since the previous and the first scan. */
export function bodyText(rows) {
  if (!rows.length) return 'No body composition scans uploaded.';
  const fmt = (r) => METRICS.filter(([k]) => r.data[k] != null).map(([k, label, unit]) => `${label} ${r.data[k]}${unit && unit !== '/100' ? ' ' + unit : unit}`).join(', ');
  const latest = rows[rows.length - 1];
  const lines = [`Latest (${latest.measured_at}${latest.device ? ', ' + latest.device : ''}): ${fmt(latest)}`];
  if (latest.data.segments) lines.push(`Segmental lean mass (kg): ${Object.entries(latest.data.segments).map(([k, v]) => `${k.replace('_', ' ')} ${v}`).join(', ')}`);
  const delta = (a, b) => ['weight_kg', 'muscle_kg', 'fat_pct', 'fat_kg'].filter((k) => a.data[k] != null && b.data[k] != null)
    .map((k) => `${METRICS.find((m) => m[0] === k)[1]} ${b.data[k] - a.data[k] >= 0 ? '+' : ''}${(b.data[k] - a.data[k]).toFixed(1)}`).join(', ');
  if (rows.length > 1) lines.push(`Change since previous scan (${rows[rows.length - 2].measured_at}): ${delta(rows[rows.length - 2], latest) || 'n/a'}`);
  if (rows.length > 2) lines.push(`Change since first scan (${rows[0].measured_at}): ${delta(rows[0], latest) || 'n/a'}`);
  return lines.join('\n');
}

/** The newest scan's weight becomes the coach profile's bodyweight, so loads use the current value. */
export function syncProfileWeight(userId) {
  const r = db.prepare(`SELECT data FROM body_scans WHERE user_id = ? AND status = 'ok' ORDER BY measured_at DESC, id DESC LIMIT 1`).get(userId);
  const w = r && JSON.parse(r.data || '{}').weight_kg;
  if (w) db.prepare('UPDATE coach_profiles SET weight_kg = ? WHERE user_id = ?').run(w, userId);
}

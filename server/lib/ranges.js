// Allowed ranges for profile numbers. The web app has the same list in web/js/ranges.js:
// inputs get these as min/max, and the server answers 400 instead of quietly changing a value.
export const RANGES = {
  age: [10, 100, 'years', 'Age'],
  weight_kg: [30, 300, 'kg', 'Weight'],
  height_cm: [100, 250, 'cm', 'Height'],
  days_per_week: [1, 14, 'days', 'Days per week'],
  session_min: [10, 300, 'min', 'Session length'],
};

/** Parses a number (comma decimals allowed). Empty: null. Out of range or not a number: throws a 400. */
export function inRange(key, v, [min, max, unit, label] = RANGES[key]) {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n) || n < min || n > max) {
    const e = new Error(`${label} must be between ${min} and ${max}${unit === '%' ? ' %' : unit ? ` ${unit}` : ''}`);
    e.status = 400;
    throw e;
  }
  return n;
}

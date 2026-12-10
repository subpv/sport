// Allowed ranges for profile numbers: the same as server/lib/ranges.js.
export const RANGES = {
  age: [10, 100],
  weight_kg: [30, 300],
  height_cm: [100, 250],
};
/** min/max attributes for an <input type=number>. */
export const minmax = (key) => `min="${RANGES[key][0]}" max="${RANGES[key][1]}"`;

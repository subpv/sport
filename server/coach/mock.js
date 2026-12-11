// Canned coach answers for development (COACH_MODE=mock). They follow the same JSON
// formats as the real prompts, so the whole app can be tested without Claude.
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

const GYM = [
  { name: 'Barbell Back Squat', equipment: 'Barbell + rack', sets: 4, reps: '6-8', weight_kg: 60, rest_s: 150, notes: 'Calibration: stop 2 reps before failure' },
  { name: 'Dumbbell Bench Press', equipment: 'Dumbbells', sets: 3, reps: '8-10', weight_kg: 22.5, rest_s: 120, notes: 'Weight per dumbbell' },
  { name: 'Lat Pulldown', equipment: 'Cable station', sets: 3, reps: '10-12', weight_kg: 45, rest_s: 90, notes: '' },
  { name: 'Plank', equipment: 'Bodyweight', sets: 3, reps: '45s', weight_kg: null, rest_s: 60, notes: '' },
];

export async function mockReply(kind, prompt) {
  await delay(800);
  if (kind === 'plan') {
    const line = prompt.split('\n').find((l) => /^\d{4}-\d{2}-\d{2} \w{3}/.test(l)) || '';
    const dates = line.split(', ').map((s) => s.slice(0, 10));
    const sessions = dates.filter((_, i) => i % 2 === 0).map((date, i) => i % 3 === 2
      ? { date, sport: 'gym', title: 'Full body strength', description: 'Compound lifts, controlled tempo.', intensity: 'moderate', duration_min: 50, distance_km: null, target: null, intervals: null, exercises: GYM }
      : { date, sport: 'run', title: i % 3 === 1 ? 'Intervals' : 'Easy run', description: 'Mock session from the dev coach.', intensity: i % 3 === 1 ? 'hard' : 'easy', duration_min: 40, distance_km: 6, target: i % 3 === 1 ? '4:50/km on reps' : '6:00-6:30 /km', intervals: i % 3 === 1 ? '5 x 1 km, 2 min jog' : null, exercises: [] });
    return JSON.stringify({ name: 'Mock Base Builder', summary: 'A mock plan (COACH_MODE=mock). Switch to COACH_MODE=claude for real coaching.', weekly_focus: ['Base'], sessions });
  }
  if (kind === 'workout') {
    const at = prompt.match(/^GYM TODAY: (.+?) \(/m)?.[1];
    return '```json\n' + JSON.stringify({ title: at ? `Push & Legs @ ${at} (mock)` : 'Push & Legs (mock)', description: 'Mock gym session.', duration_min: 45, warmup: '5 min bike, 2 light sets of the first lift', exercises: GYM, cooldown: '5 min stretching' }) + '\n```';
  }
  if (kind === 'bodyscan') return JSON.stringify({ measured_at: null, device: 'InBody 570 (mock)', weight_kg: 78.4, muscle_kg: 36.1, fat_pct: 16.2, fat_kg: 12.7, lean_kg: 65.7, water_l: 48.1, visceral: 6, bmr_kcal: 1790, bmi: 23.9, score: 82, segments: { right_arm: 3.9, left_arm: 3.8, trunk: 29.6, right_leg: 10.1, left_leg: 10.0 }, notes: 'Mock reading (COACH_MODE=mock).' });
  if (kind === 'feedback') return 'Nice work! (mock coach) Keep the easy days easy so you are fresh for the next quality session.';
  if (/set the app to German/.test(prompt)) return 'Mock-Coach hier 👋 Setz COACH_MODE=claude auf dem Server, um mit dem echten Coach zu reden.';
  return 'Mock coach here 👋 Set COACH_MODE=claude on the server to talk to the real coach.';
}

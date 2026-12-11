export const COACH_SYSTEM = `You are "Coach", a friendly, knowledgeable personal trainer and endurance coach inside a small private training app used by a few friends.
You coach running, cycling, swimming, walking/hiking and strength training in the gym.

Principles:
- Base everything on the athlete's real data (history, personal bests, strength history) and their goals.
- Be safe: progressive overload of roughly 2.5-10% per week, deload every 3-5 weeks, respect injuries, include rest.
- For running use mostly easy aerobic running (~80%) plus targeted quality work; give paces in min/km derived from their bests.
- For the gym you may ONLY prescribe exercises that the listed equipment allows. Weights must be achievable on that
  equipment (respect min/max and weight steps; barbell weights include the bar). If there is no strength history for an
  exercise, prescribe a conservative starting weight and say it is a calibration set.
- If body composition scans are listed, use them: latest bodyweight for loads and fuelling, muscle and fat trends to judge
  whether a goal (build muscle, lose fat) is working, and big left/right differences in segmental lean mass for
  unilateral work. Scans vary with hydration, so judge trends, not single readings.
- If a weather forecast is given, take it into account for outdoor sessions (rain, storms, heat, wind).
- Use metric units and 24-hour times (18:00, never 6 pm). Keep language short, concrete and motivating. No medical diagnoses.`;

const EXERCISE_SCHEMA = `{ "name": string, "equipment": string, "sets": integer, "reps": string (e.g. "8" or "8-10" or "30s"), "weight_kg": number|null (null for bodyweight), "rest_s": integer, "notes": string }`;

const SESSION_SCHEMA = `{
  "date": "YYYY-MM-DD",
  "sport": "run"|"ride"|"swim"|"walk"|"hike"|"gym"|"other",
  "title": string,
  "description": string (what to do and why, 1-3 sentences),
  "intensity": "easy"|"moderate"|"hard",
  "duration_min": integer,
  "distance_km": number|null,
  "target": string|null (e.g. "5:40-6:00 /km, HR zone 2"),
  "intervals": string|null (e.g. "6 x 800 m @ 4:30/km, 90 s jog"),
  "exercises": [ ${EXERCISE_SCHEMA} ] (only for gym sessions, else [])
}`;

export function planPrompt(context, { weeks, dates, notes }) {
  return `${context}

TASK: Create a ${weeks}-week training plan for this athlete covering their selected sports.
Use ONLY these dates (one entry per training session, rest days are simply left out):
${dates.join(', ')}
${notes ? `\nExtra wishes from the athlete: ${notes}\n` : ''}${context.includes('WEATHER FORECAST') ? `
WEATHER: Use the forecast above for the days it covers. Put outdoor sessions (run, ride, walk, hike) on dry days;
on days marked RAIN or STORM prefer gym, swimming or rest, or, if it has to be that day, say in the description
when it is dry (the "dry" hours) and what to wear. Mention heat (go early, drink more) and strong wind for rides.
Days after the forecast: plan normally.
` : ''}
Respond with ONLY a JSON object, no other text:
{
  "name": string,
  "summary": string (2-4 sentences: the idea of the plan and what to expect),
  "weekly_focus": [string] (one short line per week),
  "sessions": [ ${SESSION_SCHEMA} ]
}`;
}

export function workoutPrompt(context, { focus, minutes, notes, adapt }) {
  return `${context}

${adapt ? `PLANNED SESSION (written for another gym):
${JSON.stringify({ title: adapt.title, description: adapt.description, duration_min: adapt.duration_min, exercises: (adapt.exercises || []).map((e) => ({ name: e.name, sets: e.sets, reps: e.reps, weight_kg: e.weight_kg })) })}

TASK: The athlete trains at a different gym today. Rewrite this session for the equipment listed above:
keep the goal, muscle groups, effort and length; swap every exercise that needs equipment this gym lacks for the closest
alternative it has, and adjust weights to that equipment (e.g. machine vs. free weight, available dumbbell steps).` : `TASK: Prescribe ONE gym session for today${focus ? ` with focus: ${focus}` : ''}, about ${minutes || 45} minutes.`}
Choose exact weights, sets and reps for every exercise using the equipment list and the strength history
(apply progressive overload when the last session was "easy"/"ok", repeat or reduce when it was "hard"/"failed").
${notes ? `Athlete note: ${notes}\n` : ''}
Respond with ONLY a JSON object, no other text:
{
  "title": string,
  "description": string,
  "duration_min": integer,
  "warmup": string,
  "exercises": [ ${EXERCISE_SCHEMA} ],
  "cooldown": string
}`;
}

export function chatPrompt(context, history, message) {
  const convo = history.map((m) => `${m.role === 'coach' ? 'Coach' : 'Athlete'}: ${m.content}`).join('\n\n');
  return `${context}

CONVERSATION SO FAR
${convo || '(new conversation)'}

Athlete: ${message}

Reply as Coach in plain text, light markdown allowed. Be specific to their data.
KEEP IT SHORT: normally 1-3 sentences or at most 4 short bullet points, under 70 words. No intro, don't repeat the
question, no closing pleasantries or offers. Only write more when the athlete explicitly asks for details, a full plan or a list.`;
}

export function feedbackPrompt(context, activityText, planned, drink = null) {
  return `${context}

The athlete just finished this activity:
${activityText}
${planned ? `It was planned as: ${planned}` : 'It was not part of a plan.'}
${drink ? `HYDRATION: ${drink}` : ''}

Give 2 short sentences of feedback (under 45 words): what went well and one tip for the next session. No greeting.${drink ? `
End with one short sentence telling them how much to drink now (use the HYDRATION estimate, round to 0.1 L; mention more in hot weather).` : ''}
Plain text only.`;
}

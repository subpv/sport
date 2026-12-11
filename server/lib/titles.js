// Default activity titles ("Lunch Ride") are stored in English and shown in the app's language.
// The app translates them on screen; this does the same for text the server writes (coach messages).
const PART = { Night: 'Nacht', Morning: 'Morgen', Lunch: 'Mittags', Afternoon: 'Nachmittags', Evening: 'Abend' };
const NOUN = { Run: 'lauf', Ride: 'radfahrt', Walk: 'spaziergang', Hike: 'wanderung', Swim: 'schwimmen', 'Gym Session': '-Gym-Training', Workout: 'training' };

export function localTitle(title, lang) {
  if (lang !== 'de' || !title) return title;
  const m = /^(Night|Morning|Lunch|Afternoon|Evening) (Run|Ride|Walk|Hike|Swim|Gym Session|Workout)$/.exec(title);
  return m ? `${PART[m[1]]}${NOUN[m[2]]}` : title;
}

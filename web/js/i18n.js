// Languages: English (default) and German. The UI is written in English; in German mode every
// text that appears on screen is swapped for its translation as it is inserted (text nodes,
// placeholders, titles), so pages need no changes. t() is for text drawn on canvases, spoken or
// sent to native code. Dates follow the language too, and the coach answers in it.

const KEY = 'lang';
export const LANGS = [['en', 'English'], ['de', 'Deutsch']];
export function lang() {
  const s = localStorage.getItem(KEY);
  if (s) return s;
  return /^de\b/i.test(navigator.language || '') ? 'de' : 'en';
}
export const isGerman = () => lang() === 'de';
export function setLang(l) { localStorage.setItem(KEY, l); }
/** The language picked by hand on this device (null = following the phone or the account). */
export const chosenLang = () => localStorage.getItem(KEY);
/** Locale for dates and numbers: the device's own in English mode, German in German mode. */
// English in British style: 24-hour clock and day-month dates, like the rest of Europe.
export const loc = () => (isGerman() ? 'de-DE' : 'en-GB');

const DE = {
  // navigation & common
  'Home': 'Start', 'Stats': 'Statistik', 'Record': 'Aufnehmen', 'Coach': 'Coach', 'More': 'Mehr', 'Trophies': 'Trophäen',
  'Body': 'Körper', 'Friends': 'Freunde', 'Invite': 'Einladen', 'Feedback': 'Feedback', 'Settings': 'Einstellungen', 'Gym': 'Gym', 'Gyms': 'Gyms', 'Feed': 'Feed',
  'Cancel': 'Abbrechen', 'Save': 'Speichern', 'Delete': 'Löschen', 'Edit': 'Bearbeiten', 'Close': 'Schließen', 'Back': 'Zurück',
  'Continue': 'Weiter', 'Next': 'Weiter', 'Done': 'Fertig', 'Finish': 'Fertig', 'Add': 'Hinzufügen', 'Remove': 'Entfernen',
  'Send': 'Senden', 'Share': 'Teilen', 'Post': 'Posten', 'Update': 'Aktualisieren', 'Later': 'Später', 'Retry': 'Nochmal',
  'Try again': 'Nochmal versuchen', 'Loading': 'Lädt', 'Saved': 'Gespeichert', 'Optional': 'Optional', 'None': 'Keins',
  'Skip': 'Überspringen', 'Unskip': 'Doch machen', 'Start': 'Starten', 'View': 'Ansehen', 'Build': 'Erstellen', 'Clear': 'Leeren',
  'Like': 'Gefällt mir', 'Add a comment…': 'Kommentieren…', 'View 1 comment': '1 Kommentar ansehen', 'Drink now': 'Jetzt trinken', 'Offline · showing saved data': 'Offline · gespeicherte Daten',
  "Saved on this phone. Uploads when you're online.": 'Auf diesem Handy gespeichert. Wird hochgeladen, sobald du online bist.',
  "Uploads automatically when you're online.": 'Wird automatisch hochgeladen, sobald du online bist.', "Still offline. It'll upload later.": 'Noch offline. Wird später hochgeladen.',
  "You're offline. This needs internet.": 'Du bist offline. Dafür brauchst du Internet.', '1 activity waiting to upload': '1 Aktivität wartet aufs Hochladen', 'Best streak': 'Beste Serie', 'Days this week': 'Tage diese Woche', 'Active days': 'Aktive Tage', 'Week done': 'Geschafft',
  'Streak extended. Rest well.': 'Serie verlängert. Erhol dich gut.', 'Streak started. Rest well.': 'Serie gestartet. Erhol dich gut.',
  'Two Months Strong': 'Zwei starke Monate', 'Longest distance': 'Längste Distanz', 'Most climbing': 'Meiste Höhenmeter', 'Longest time': 'Längste Dauer',
  'Delete this comment?': 'Diesen Kommentar löschen?', 'Recording resumed': 'Aufzeichnung fortgesetzt', 'paused': 'pausiert', 'running': 'läuft',
  'Today': 'Heute', 'Tomorrow': 'Morgen', 'Yesterday': 'Gestern', 'This week': 'Diese Woche', 'Week': 'Woche', 'Month': 'Monat', 'Year': 'Jahr', 'All': 'Alle',
  'Name': 'Name', 'Type': 'Typ', 'Date': 'Datum', 'Notes': 'Notizen', 'Title': 'Titel', 'Message': 'Nachricht', 'Count': 'Anzahl',
  'Other': 'Andere', 'Unknown': 'Unbekannt', 'Available': 'Verfügbar', 'High': 'Hoch', 'OK': 'OK', 'Connected': 'Verbunden',
  'Locked': 'Gesperrt', 'Manual': 'Manuell', 'Photo': 'Foto', 'Colour': 'Farbe', 'Device': 'Gerät', 'History': 'Verlauf',
  'Hi': 'Hi', 'Comment': 'Kommentieren', 'Comments': 'Kommentare', 'Kudos': 'Kudos', 'Media': 'Medien', 'Profile': 'Profil',
  'Plan': 'Plan', 'Chat': 'Chat', 'Enter': 'Eingeben', 'Resume': 'Fortsetzen', 'Pause': 'Pause', 'Discard': 'Verwerfen',
  'Save anyway': 'Trotzdem speichern', 'Start new': 'Neu starten', 'Saving…': 'Speichert…', 'Uploading': 'Lädt hoch', 'Uploaded': 'Hochgeladen',
  'Go!': 'Los!',

  // sports & feelings
  'Run': 'Lauf', 'Ride': 'Radfahrt', 'Walk': 'Spaziergang', 'Hike': 'Wanderung', 'Swim': 'Schwimmen', 'Workout': 'Training',
  'Activity': 'Aktivität', 'Activities': 'Aktivitäten', 'Gym session': 'Gym-Training', 'Gym Session': 'Gym-Training',
  'Awful': 'Mies', 'Bad': 'Schlecht', 'Good': 'Gut', 'Great': 'Super', 'Easy': 'Leicht', 'Hard': 'Schwer', 'Fail': 'Nicht geschafft',

  // stats words
  'Time': 'Zeit', 'Distance': 'Distanz', 'Pace': 'Pace', 'Speed': 'Tempo', 'Elevation': 'Höhenmeter', 'Elev': 'Höhe',
  'Moving': 'In Bewegung', 'Elapsed': 'Gesamt', 'Feeling': 'Gefühl', 'Exercises': 'Übungen', 'Volume': 'Volumen', 'Sets': 'Sätze',
  'Splits': 'Splits', 'Best efforts': 'Bestleistungen', 'Records': 'Rekorde', 'Strength': 'Kraft', 'Estimated 1 rep max': 'Geschätztes 1RM',
  'Sessions': 'Einheiten', 'Tonnes': 'Tonnen', 'Workouts': 'Trainings', 'Streak': 'Serie', 'Day streak': 'Tage-Serie',
  'Week streak': 'Wochen-Serie', 'Best days': 'Beste Tage', 'Best weeks': 'Beste Wochen', 'day streak': 'Tage-Serie',
  'Last 7 days': 'Letzte 7 Tage', 'Last 26 weeks': 'Letzte 26 Wochen', '12 weeks': '12 Wochen', '/ week': '/ Woche',
  'active days': 'aktive Tage', 'm climb': 'm Anstieg', 'Half': 'Halbmarathon', 'Marathon': 'Marathon',
  'Weeks in a row with an activity': 'Wochen in Folge mit Aktivität', 'No streak yet': 'Noch keine Serie', 'This week is still open': 'Diese Woche noch offen',
  'Stats appear after your first workout.': 'Statistiken gibt es nach deinem ersten Training.',
  'Nothing yet in this period.': 'In diesem Zeitraum noch nichts.',

  // home & feed
  'Good night': 'Gute Nacht', 'Good morning': 'Guten Morgen', 'Good afternoon': 'Guten Tag', 'Good evening': 'Guten Abend',
  'Start training': 'Training starten', 'Ask your coach': 'Frag deinen Coach', 'Plan or gym workout': 'Plan oder Gym-Training',
  'Unfinished': 'Unfertig', 'Unfinished gym session': 'Unfertiges Gym-Training', 'No activities yet.': 'Noch keine Aktivitäten.',
  'No activities yet. Hit + and get moving!': 'Noch keine Aktivitäten. Tipp auf + und leg los!',
  'Synced from Garmin': 'Von Garmin synchronisiert', 'Imported from Strava': 'Von Strava importiert',
  'Only me': 'Nur ich', 'Everyone': 'Alle',

  // activity page
  'Flyover': 'Flyover', '3D flyover': '3D-Flyover', 'Replay': 'Nochmal abspielen', 'Save image': 'Bild speichern',
  'Delete this activity permanently?': 'Diese Aktivität endgültig löschen?', 'Activity deleted': 'Aktivität gelöscht',
  'Delete this file?': 'Diese Datei löschen?', 'Image saved': 'Bild gespeichert', 'Video saved': 'Video gespeichert',
  'Flyover posted': 'Flyover gepostet', 'Video recording is not supported on this device': 'Videoaufnahme wird auf diesem Gerät nicht unterstützt',
  'Write a comment…': 'Kommentar schreiben…', 'Add a comment…': 'Kommentar schreiben…',

  // celebration
  'New personal record': 'Neuer persönlicher Rekord', 'Trophy unlocked': 'Trophäe freigeschaltet', 'faster than before': 'schneller als vorher',
  'Streak started': 'Serie gestartet', '-day streak': '-Tage-Serie', '-week streak': '-Wochen-Serie', 'Your very first activity!': 'Deine allererste Aktivität!',
  'Run saved': 'Lauf gespeichert', 'Ride saved': 'Radfahrt gespeichert', 'Walk saved': 'Spaziergang gespeichert', 'Hike saved': 'Wanderung gespeichert',
  'Swim saved': 'Schwimmen gespeichert', 'Gym saved': 'Gym-Training gespeichert', 'Workout saved': 'Training gespeichert', 'Activity saved': 'Aktivität gespeichert',

  // auth
  'I already have an account': 'Ich habe schon ein Konto', 'Create an account': 'Konto erstellen', 'Change server': 'Server ändern',
  'Your name': 'Dein Name', 'Username': 'Benutzername', 'Password': 'Passwort', 'Invite code': 'Einladungscode',
  'Your server address': 'Deine Serveradresse', 'Connect': 'Verbinden', 'Create your account': 'Erstelle dein Konto',
  'Welcome back': 'Willkommen zurück', 'Create account': 'Konto erstellen', 'Log in': 'Anmelden', 'Connecting…': 'Verbinde…',
  'Create the first account (admin)': 'Erstelle das erste Konto (Admin)',
  'Could not reach a server at that address.': 'Unter dieser Adresse ist kein Server erreichbar.',

  // record
  'GPX file': 'GPX-Datei', 'Manual activity': 'Manuelle Aktivität', 'Minutes': 'Minuten', 'Km': 'Km', 'GPS': 'GPS', 'Start': 'Starten',
  'How did it feel?': 'Wie hat es sich angefühlt?', 'How did it go?': 'Wie lief es?', 'Photos & videos': 'Fotos & Videos',
  'Import a GPX file from your watch': 'GPX-Datei von deiner Uhr importieren', 'Voice updates every km': 'Sprachansage jeden Kilometer',
  'Voice updates on': 'Sprachansagen an', 'Waiting for GPS…': 'Warte auf GPS…', 'Recording activity': 'Aktivität wird aufgenommen',
  'Tracking your route': 'Deine Route wird aufgezeichnet', 'Location permission denied': 'Standortzugriff verweigert',
  'Location permission denied. Allow "all the time" in Android settings.': 'Standortzugriff verweigert. Erlaube „Immer“ in den Android-Einstellungen.',
  'Discard the unfinished gym session?': 'Unfertiges Gym-Training verwerfen?', 'Discard the unfinished recording?': 'Unfertige Aufnahme verwerfen?',
  'This is not a valid GPX file': 'Das ist keine gültige GPX-Datei', 'No track points found in this GPX file': 'Keine Trackpunkte in dieser GPX-Datei gefunden',
  'Saved offline: uploads when you are online': 'Offline gespeichert: wird hochgeladen, sobald du online bist',
  'Recording resumed': 'Aufnahme fortgesetzt', 'Discard this activity? It will be lost.': 'Aktivität verwerfen? Sie geht verloren.',
  'No connection: saved on this device, uploads automatically later.': 'Keine Verbindung: auf dem Gerät gespeichert, wird später automatisch hochgeladen.',
  'Upload failed': 'Hochladen fehlgeschlagen', 'Private': 'Privat', 'Description': 'Beschreibung',

  // gym & workout logger
  'Gym workout now': 'Gym-Training jetzt', 'Weights, sets & reps for your gym': 'Gewichte, Sätze & Wiederholungen für dein Gym',
  'What do you want to train?': 'Was willst du trainieren?', 'The coach picks exercises and weights for your gym.': 'Der Coach wählt Übungen und Gewichte für dein Gym.',
  'Coach is thinking…': 'Coach denkt nach…', 'Build workout': 'Training erstellen', 'Add exercise': 'Übung hinzufügen', 'Add set': 'Satz hinzufügen',
  'You have an unfinished gym session. Discard it and start this one?': 'Du hast ein unfertiges Gym-Training. Verwerfen und dieses starten?',
  'Rest over: next set!': 'Pause vorbei: nächster Satz!', 'Discard this gym session?': 'Dieses Gym-Training verwerfen?',
  'Gym session discarded': 'Gym-Training verworfen', 'Add at least one exercise': 'Füge mindestens eine Übung hinzu',
  'Tip: rate each exercise so the coach knows when to add weight': 'Tipp: Bewerte jede Übung, damit der Coach weiß, wann er Gewicht erhöhen soll',
  'Legs': 'Beine', 'Push': 'Drücken', 'Pull': 'Ziehen', 'Core': 'Core', 'Full body': 'Ganzkörper', 'Upper': 'Oberkörper', 'Skip rest': 'Pause überspringen',
  'Save animation and vibration': 'Speicher-Animation und Vibration', 'Test': 'Testen', 'Test: nothing was saved': 'Test: nichts wurde gespeichert',
  'Test trophy': 'Test-Trophäe', 'Only a test': 'Nur ein Test',
  'Interface': 'Oberfläche', 'New version ready': 'Neue Version bereit', 'Reload': 'Neu laden',
  'eGym circuit': 'eGym-Zirkel', 'eGym circuit added': 'eGym-Zirkel hinzugefügt', 'All eGym machines are already in this gym': 'Alle eGym-Geräte sind schon in diesem Gym',
  'Smart machines that set the weight themselves. Pick the ones in your gym, in the order of your circuit.': 'Smarte Geräte, die das Gewicht selbst einstellen. Wähl die aus, die dein Gym hat, in der Reihenfolge deines Zirkels.',
  'Pick at least one machine': 'Wähl mindestens ein Gerät', 'Rounds': 'Runden', 'Start circuit': 'Zirkel starten',
  'eGym · sets itself': 'eGym · stellt sich selbst ein', "Enter the weight from the machine's display.": 'Trag das Gewicht vom Display des Geräts ein.',
  'Typical gym': 'Typisches Gym', 'Min kg': 'Min kg', 'Max kg': 'Max kg', 'Step kg': 'Schritt kg', 'Equipment': 'Geräte',
  'New gym name': 'Name des neuen Gyms', 'Add gym': 'Gym hinzufügen', 'Name, e.g. Smith machine': 'Name, z. B. Multipresse',
  'Busy after 17:00, no deadlift platform': 'Nach 17 Uhr voll, keine Kreuzhebe-Plattform', 'Pin-loaded…': 'Steckgewichte…',
  'Add your gym and its equipment. The coach only picks exercises you can do there.': 'Füge dein Gym und seine Geräte hinzu. Der Coach wählt nur Übungen, die dort möglich sind.',
  'Squat rack': 'Squat-Rack', 'Flat bench': 'Flachbank', 'Adjustable bench': 'Verstellbare Bank', 'Dumbbells': 'Kurzhanteln',
  'Kettlebells': 'Kettlebells', 'Lat pulldown': 'Latzug', 'Cable crossover': 'Kabelzug-Station', 'Seated row': 'Rudern sitzend',
  'Leg press': 'Beinpresse', 'Leg extension': 'Beinstrecker', 'Leg curl': 'Beinbeuger', 'Chest press machine': 'Brustpresse',
  'Pull-up bar': 'Klimmzugstange', 'Dip station': 'Dip-Station', 'Treadmill': 'Laufband', 'Rowing machine': 'Rudergerät',
  'Barbells & racks': 'Langhanteln & Racks', 'Plates': 'Hantelscheiben', 'Machines': 'Maschinen', 'Cables': 'Kabelzüge',
  'Bodyweight': 'Körpergewicht', 'Cardio': 'Cardio', 'Olympic barbell (20 kg)': 'Olympische Langhantel (20 kg)', 'with safety bars': 'mit Sicherheitsablagen',

  // coach
  'Building your plan…': 'Dein Plan wird erstellt…', "Hi, I'm your coach!": 'Hi, ich bin dein Coach!',
  'Tell me about you. I use it for every plan and workout.': 'Erzähl mir von dir. Ich nutze es für jeden Plan und jedes Training.',
  'Set up profile': 'Profil einrichten', 'Create plan': 'Plan erstellen', 'Weeks': 'Wochen',
  'Replaces your current plan. Finished sessions stay.': 'Ersetzt deinen aktuellen Plan. Erledigte Einheiten bleiben.',
  'Sports': 'Sportarten', 'Goals': 'Ziele', 'Level': 'Level', 'Days / week': 'Tage / Woche', 'Min / session': 'Min / Einheit',
  'Preferred days': 'Bevorzugte Tage', 'Age': 'Alter', 'Sex': 'Geschlecht', 'Weight kg': 'Gewicht kg', 'Height cm': 'Größe cm',
  'Injuries / limits': 'Verletzungen / Einschränkungen', 'About this plan': 'Über diesen Plan', 'New plan': 'Neuer Plan', 'Stop plan': 'Plan beenden',
  'Race on 12 April, away in week 2, more upper body…': 'Wettkampf am 12. April, Woche 2 im Urlaub, mehr Oberkörper…',
  '10K under 50 min by June · bench 100 kg · lose 5 kg': '10 km unter 50 Min bis Juni · 100 kg Bankdrücken · 5 kg abnehmen',
  'Manage gyms': 'Gyms verwalten', 'Sensitive left knee, no overhead pressing': 'Empfindliches linkes Knie, kein Überkopfdrücken',
  'Stop this plan? Upcoming sessions are removed.': 'Plan beenden? Kommende Einheiten werden entfernt.', 'Your plan is ready': 'Dein Plan ist fertig',
  'Clear the whole conversation?': 'Den ganzen Chat löschen?', 'Pick at least one sport': 'Wähle mindestens eine Sportart',
  'Tell me your sports and goals first.': 'Erzähl mir zuerst deine Sportarten und Ziele.',
  'No plan yet. I build one from your goals, gym and history.': 'Noch kein Plan. Ich erstelle einen aus deinen Zielen, deinem Gym und deinem Verlauf.',
  'Add your city for rain warnings': 'Stadt eintragen für Regenwarnungen', 'City': 'Stadt', '(for the weather)': '(fürs Wetter)',
  'Your city': 'Deine Stadt', '(for rain warnings)': '(für Regenwarnungen)', 'e.g. Berlin': 'z. B. Berlin', 'Moved to a dry day': 'Auf einen trockenen Tag verschoben',
  'Reminders': 'Erinnerungen', 'Coach sessions': 'Coach-Einheiten', 'On days with a planned session': 'An Tagen mit geplanter Einheit',
  'Enter a time like 18:00': 'Gib eine Uhrzeit wie 18:00 ein', 'Start time': 'Startzeit',
  'Accept': 'Annehmen', 'Decline': 'Ablehnen', 'Requested': 'Angefragt', 'Friend request sent': 'Freundschaftsanfrage gesendet',
  'You are friends now': 'Ihr seid jetzt Freunde', 'Take back your friend request?': 'Freundschaftsanfrage zurückziehen?', 'Take back': 'Zurückziehen',
  "Remove from your friends? You no longer see each other's activities.": 'Aus deinen Freunden entfernen? Ihr seht dann eure Aktivitäten nicht mehr.',
  'Friend requests': 'Freundschaftsanfragen', 'Find friends': 'Freunde finden', 'Search by name': 'Nach Namen suchen',
  'Everyone on this server. They see your activities once they accept.': 'Alle auf diesem Server. Sie sehen deine Aktivitäten, sobald sie annehmen.',
  "No friends yet. Add someone below, then you see each other's workouts and streaks here.": 'Noch keine Freunde. Füg unten jemanden hinzu, dann seht ihr hier eure Trainings und Serien.',
  'Nobody found.': 'Niemand gefunden.', 'You are friends with everyone here.': 'Du bist mit allen hier befreundet.',
  'wants to be friends': 'möchte mit dir befreundet sein', 'Add friends': 'Freunde hinzufügen', 'Remove friend': 'Freund entfernen',
  'Waiting for an answer. Add more people from this server.': 'Wartet auf Antwort. Füg weitere Leute von diesem Server hinzu.',
  "See each other's workouts and streaks.": 'Seht gegenseitig eure Trainings und Serien.',
  'wants to be friends with you.': 'möchte mit dir befreundet sein.', 'has not answered your friend request yet.': 'hat deine Freundschaftsanfrage noch nicht beantwortet.',
  "Become friends to see each other's workouts, streaks and stats.": 'Werdet Freunde, um eure Trainings, Serien und Statistiken zu sehen.',
  'Make video': 'Video erstellen', 'Share video': 'Video teilen', 'The video is being made on the server': 'Das Video wird auf dem Server erstellt',
  'The server is making the video. It shows up with the activity when it is ready.': 'Der Server erstellt das Video. Es erscheint bei der Aktivität, sobald es fertig ist.',
  'The 3D video is ready': 'Das 3D-Video ist fertig', 'This server cannot make videos': 'Dieser Server kann keine Videos erstellen',
  'This activity has no GPS track': 'Diese Aktivität hat keine GPS-Strecke', 'Rendering took too long': 'Das Erstellen hat zu lange gedauert',
  'Only the person who added this gym can delete it': 'Nur wer das Gym angelegt hat, kann es löschen',
  'When you still need workouts this week': 'Wenn dir diese Woche noch Trainings fehlen',
  'Rain warnings': 'Regenwarnungen', 'The evening before a rainy outdoor session': 'Am Vorabend, wenn es bei einer Einheit draußen regnet', 'Time of day': 'Uhrzeit',
  'One scan': 'Ein Scan', 'Pages or photos of the same printout': 'Seiten oder Fotos vom selben Ausdruck', 'Separate scans': 'Getrennte Scans',
  'Up to 10 files at once': 'Höchstens 10 Dateien auf einmal',
  'Not now': 'Nicht jetzt',
  'Start time': 'Startzeit', 'Distance (km)': 'Distanz (km)',
  'Start date': 'Startdatum',
  'ex': 'Üb.',
  'Home-screen widgets': 'Widgets für den Startbildschirm',
  'Your widgets update every half hour and whenever you open the app.': 'Deine Widgets aktualisieren sich jede halbe Stunde und immer, wenn du die App öffnest.',
  'See your streak and next session without opening the app.': 'Sieh deine Serie und dein nächstes Training, ohne die App zu öffnen.',
  'Long-press your home screen, tap Widgets and pick Sport.': 'Halte den Startbildschirm gedrückt, tippe auf Widgets und wähle Sport.',
  'Pick your birthday': 'Wähle deinen Geburtstag',
  'Weight updates with every new scan.': 'Das Gewicht wird mit jedem neuen Scan aktualisiert.',
  'Age, weight, height, injuries': 'Alter, Gewicht, Größe, Verletzungen',
  'On the Body page': 'Auf der Seite Körper',
  'Rest day': 'Ruhetag', 'Ask me anything about your training.': 'Frag mich alles zu deinem Training.',
  'How did my week go?': 'Wie lief meine Woche?', 'Make tomorrow easier': 'Mach morgen leichter', 'Swap a session': 'Einheit tauschen',
  'My legs are sore': 'Ich habe Muskelkater in den Beinen', 'Tips for my next race': 'Tipps für meinen nächsten Wettkampf',
  'beginner': 'Anfänger', 'intermediate': 'Fortgeschritten', 'advanced': 'Erfahren', 'Beginner': 'Anfänger', 'Intermediate': 'Fortgeschritten', 'Advanced': 'Erfahren',
  'male': 'männlich', 'female': 'weiblich', 'other': 'divers', 'None (bodyweight)': 'Keins (Körpergewicht)',
  'easy': 'locker', 'moderate': 'mittel', 'hard': 'hart', 'Warm-up': 'Aufwärmen', 'Cool-down': 'Abwärmen', 'Target': 'Ziel', 'Intervals': 'Intervalle',
  'Coach failed': 'Coach-Fehler', 'Claude usage': 'Claude-Nutzung', 'Claude usage limit reached': 'Claude-Limit erreicht',
  'Claude usage: 5-hour window / week': 'Claude-Nutzung: 5-Stunden-Fenster / Woche', 'Shared by everyone on this server.': 'Wird von allen auf diesem Server geteilt.',
  'No tokens': 'Keine Tokens', 'Exact percentages come from Claude\'s usage page, which the server could not read': 'Genaue Prozentwerte kommen von Claudes Nutzungsseite, die der Server nicht lesen konnte',

  // body
  'Coach is reading your scan…': 'Coach liest deinen Scan…', 'Usually takes under a minute.': 'Dauert meist unter einer Minute.',
  'Lean mass per body part': 'Magermasse pro Körperteil', 'More values': 'Weitere Werte',
  'Only you can see this. The coach uses it for your plans and weights.': 'Nur du siehst das. Der Coach nutzt es für deine Pläne und Gewichte.',
  'Upload scan': 'Scan hochladen', 'Open PDF': 'PDF öffnen', 'Read by the coach. Check the numbers against the printout.': 'Vom Coach gelesen. Prüf die Zahlen mit dem Ausdruck.',
  'Left/right differ by more than 6%: the coach adds some one-sided work.': 'Links/rechts unterscheiden sich um mehr als 6 %: der Coach plant einseitige Übungen ein.',
  'e.g. InBody 570': 'z. B. InBody 570', 'Scan read: check the numbers': 'Scan gelesen: prüf die Zahlen', 'Delete this scan?': 'Diesen Scan löschen?',
  'Weight': 'Gewicht', 'Muscle': 'Muskeln', 'Body fat': 'Körperfett', 'Fat mass': 'Fettmasse', 'Fat-free mass': 'Fettfreie Masse',
  'Body water': 'Körperwasser', 'Protein': 'Protein', 'Minerals': 'Mineralien', 'Visceral fat': 'Viszeralfett', 'BMR': 'Grundumsatz',
  'BMI': 'BMI', 'Score': 'Score', 'Metabolic age': 'Stoffwechselalter', 'Right arm': 'Rechter Arm', 'Left arm': 'Linker Arm', 'Trunk': 'Rumpf',
  'Right leg': 'Rechtes Bein', 'Left leg': 'Linkes Bein', 'No values': 'Keine Werte', 'Body scan': 'Körperscan', 'Enter values': 'Werte eingeben',
  'Lean mass per body part (kg)': 'Magermasse pro Körperteil (kg)', 'level': 'Stufe', 'years': 'Jahre',
  'Got a body scan at the gym (InBody, Tanita, …)? Take a photo of the printout or upload the PDF. The coach reads the numbers, you check them, done.':
    'Körperscan im Gym gemacht (InBody, Tanita, …)? Fotografier den Ausdruck oder lad das PDF hoch. Der Coach liest die Zahlen, du prüfst sie, fertig.',

  // onboarding
  "Let's go": "Los geht's", 'What do you do?': 'Was machst du?', 'Pick everything you want to train.': 'Wähle alles, was du trainieren willst.',
  'About you': 'Über dich', 'For training zones, calories and gym weights.': 'Für Trainingszonen, Kalorien und Gewichte im Gym.',
  'Your training': 'Dein Training', 'Where are you right now?': 'Wo stehst du gerade?', 'Days per week': 'Tage pro Woche',
  'Time per session': 'Zeit pro Einheit', "What's the goal?": 'Was ist das Ziel?', 'Tap a few, or write your own.': 'Tipp ein paar an oder schreib dein eigenes.',
  "You're all set!": 'Alles bereit!', 'Your coach knows you now. Want a plan for the next weeks?': 'Dein Coach kennt dich jetzt. Willst du einen Plan für die nächsten Wochen?',
  'Only you and your coach see this.': 'Nur du und dein Coach sehen das.', 'Injuries or limits': 'Verletzungen oder Einschränkungen',
  'Make my plan': 'Plan erstellen', 'Go to the app': 'Zur App', 'Add a profile picture': 'Profilbild hinzufügen', 'Add a photo (optional)': 'Foto hinzufügen (optional)',
  'e.g. 10K under 50 min by June, bench 100 kg': 'z. B. 10 km unter 50 Min bis Juni, 100 kg Bankdrücken', 'e.g. sensitive left knee': 'z. B. empfindliches linkes Knie',
  'Just starting': 'Fange gerade an', 'Train regularly': 'Trainiere regelmäßig', 'Experienced': 'Erfahren', 'Male': 'Männlich', 'Female': 'Weiblich',
  'Run a 5K': '5 km laufen', 'Run a 10K': '10 km laufen', 'Half marathon': 'Halbmarathon', 'Build muscle': 'Muskeln aufbauen',
  'Get stronger': 'Stärker werden', 'Lose fat': 'Fett verlieren', 'Get fitter': 'Fitter werden', 'Ride further': 'Weiter Rad fahren',
  'Stay consistent': 'Dranbleiben', 'Height': 'Größe', 'Takes about a minute.': 'Dauert etwa eine Minute.',
  "Let's set you up so your coach can plan around you. Takes about a minute.": 'Lass uns alles einrichten, damit dein Coach rund um dich planen kann. Dauert etwa eine Minute.',

  // settings
  'App': 'App', 'Language': 'Sprache', 'Drag to move': 'Ziehen zum Verschieben', 'Importing…': 'Importiere…', 'New password': 'Neues Passwort',
  'Check for updates': 'Nach Updates suchen', 'waiting to upload': 'wartet auf Upload', 'Log out': 'Abmelden', 'Profile picture': 'Profilbild',
  'Use this picture': 'Dieses Bild verwenden', 'Keep syncing new activities': 'Neue Aktivitäten weiter synchronisieren', 'Imported once': 'Einmal importiert',
  'Connect again': 'Erneut verbinden', 'Import past': 'Vergangene importieren', 'Continue to Strava': 'Weiter zu Strava', 'Garmin email': 'Garmin-E-Mail',
  'Verify': 'Bestätigen', 'Change profile picture': 'Profilbild ändern', 'Leave empty to keep': 'Leer lassen zum Beibehalten', 'How to set up': 'So richtest du es ein',
  'Sync now': 'Jetzt synchronisieren', 'Disconnect': 'Trennen', 'Remove your profile picture?': 'Profilbild entfernen?',
  'You have the newest version': 'Du hast die neueste Version', 'Your server has no app update yet': 'Dein Server hat noch kein App-Update',
  'Log out on this device?': 'Auf diesem Gerät abmelden?', 'Profile picture saved': 'Profilbild gespeichert', 'Auto-import from your watch': 'Automatischer Import von deiner Uhr',
  'Import your Strava activities': 'Deine Strava-Aktivitäten importieren', 'Not set up on this server yet': 'Auf diesem Server noch nicht eingerichtet',
  'Login expired': 'Login abgelaufen', 'Sync failed': 'Synchronisierung fehlgeschlagen', 'Auto-sync on': 'Auto-Sync an',
  'Auto-sync off: only “Sync now” imports': 'Auto-Sync aus: nur „Jetzt synchronisieren“ importiert', 'Importing in the background': 'Importiert im Hintergrund',
  'Up to date': 'Aktuell', 'Garmin connected, importing your history': 'Garmin verbunden, dein Verlauf wird importiert', 'Garmin connected': 'Garmin verbunden',
  'Garmin sent you a verification code.': 'Garmin hat dir einen Bestätigungscode geschickt.',
  'Imports your whole history in the background. Years of activities can take a while.': 'Importiert deinen ganzen Verlauf im Hintergrund. Jahre an Aktivitäten können etwas dauern.',
  'Your password is only used once to log in. The server keeps Garmin\'s login token, encrypted.': 'Dein Passwort wird nur einmal zum Anmelden benutzt. Der Server speichert nur Garmins Login-Token, verschlüsselt.',
  "You log in on Strava's own page. Sport only gets read access to your activities.": 'Du meldest dich auf Stravas eigener Seite an. Sport bekommt nur Lesezugriff auf deine Aktivitäten.',
  'Strava allows about 100 activities per 15 minutes, so a long history comes in over a few hours. It carries on by itself.': 'Strava erlaubt etwa 100 Aktivitäten pro 15 Minuten, ein langer Verlauf kommt also über ein paar Stunden. Das läuft von selbst weiter.',
  'New version': 'Neue Version', 'Update needs the newest app: download it once from your server': 'Das Update braucht die neueste App: lad sie einmal von deinem Server',
  'Allow Sport to install updates, then tap Update again': 'Erlaube Sport, Updates zu installieren, und tippe dann nochmal auf Aktualisieren',
  'Maps © OpenStreetMap · OpenFreeMap · Icons: Lucide': 'Karten © OpenStreetMap · OpenFreeMap · Icons: Lucide',

  // friends & trophies
  'Leaderboard': 'Rangliste', 'This week, km': 'Diese Woche, km',
  'First Step': 'Erster Schritt', 'Record your first activity': 'Nimm deine erste Aktivität auf', 'Off and Running': 'Losgelaufen',
  'Complete your first run': 'Absolviere deinen ersten Lauf', 'Iron Initiation': 'Eisen-Einweihung', 'Log your first gym session': 'Trag dein erstes Gym-Training ein',
  'Two Wheels': 'Zwei Räder', 'Complete your first ride': 'Absolviere deine erste Radfahrt', 'All-Rounder': 'Allrounder', 'Do 3 different sports': 'Mach 3 verschiedene Sportarten',
  '5K Finisher': '5-km-Finisher', 'Run 5 km in one go': 'Lauf 5 km am Stück', '10K Finisher': '10-km-Finisher', 'Run 10 km in one go': 'Lauf 10 km am Stück',
  'Half Marathoner': 'Halbmarathoni', 'Run 21.1 km in one go': 'Lauf 21,1 km am Stück', 'Marathoner': 'Marathoni', 'Run 42.2 km in one go': 'Lauf 42,2 km am Stück',
  'Sub-30 5K': '5 km unter 30', 'Run 5 km in under 30 minutes': 'Lauf 5 km unter 30 Minuten', 'Sub-25 5K': '5 km unter 25', 'Run 5 km in under 25 minutes': 'Lauf 5 km unter 25 Minuten',
  'Sub-20 5K': '5 km unter 20', 'Run 5 km in under 20 minutes': 'Lauf 5 km unter 20 Minuten', 'Sub-60 10K': '10 km unter 60', 'Run 10 km in under an hour': 'Lauf 10 km unter einer Stunde',
  'Sub-50 10K': '10 km unter 50', 'Run 10 km in under 50 minutes': 'Lauf 10 km unter 50 Minuten', '50 km Club': '50-km-Club', 'Run 50 km in total': 'Lauf insgesamt 50 km',
  '250 km Club': '250-km-Club', 'Run 250 km in total': 'Lauf insgesamt 250 km', '1000 km Club': '1000-km-Club', 'Run 1000 km in total': 'Lauf insgesamt 1000 km',
  'Road Warrior': 'Straßenkrieger', 'Ride 500 km in total': 'Fahr insgesamt 500 km Rad', 'Climber': 'Kletterer', 'Climb 1000 m in total': 'Sammle insgesamt 1000 Höhenmeter',
  'Everesting': 'Everesting', 'Climb 8849 m in total': 'Sammle insgesamt 8849 Höhenmeter', 'Getting Going': 'In Fahrt', 'Record 10 activities': 'Nimm 10 Aktivitäten auf',
  'Regular': 'Stammgast', 'Record 25 activities': 'Nimm 25 Aktivitäten auf', 'Half Century': 'Halbes Hundert', 'Record 50 activities': 'Nimm 50 Aktivitäten auf',
  'Centurion': 'Zenturio', 'Record 100 activities': 'Nimm 100 Aktivitäten auf', 'Double Century': 'Doppeltes Hundert', 'Record 200 activities': 'Nimm 200 Aktivitäten auf',
  'Spartan': 'Spartaner', 'Record 300 activities': 'Nimm 300 Aktivitäten auf', 'Five Hundred': 'Fünfhundert', 'Record 500 activities': 'Nimm 500 Aktivitäten auf',
  'Relentless': 'Unaufhaltsam', 'Record 750 activities': 'Nimm 750 Aktivitäten auf', 'Legend': 'Legende', 'Record 1000 activities': 'Nimm 1000 Aktivitäten auf',
  'Gym Regular': 'Gym-Stammgast', 'Log 10 gym sessions': 'Trag 10 Gym-Trainings ein', 'Gym Rat': 'Gym-Ratte', 'Log 50 gym sessions': 'Trag 50 Gym-Trainings ein',
  '10 Tonnes': '10 Tonnen', 'Lift 10,000 kg total volume': 'Heb insgesamt 10.000 kg', '100 Tonnes': '100 Tonnen', 'Lift 100,000 kg total volume': 'Heb insgesamt 100.000 kg',
  'Megaton': 'Megatonne', 'Lift 1,000,000 kg total volume': 'Heb insgesamt 1.000.000 kg', 'Bodyweight Bench': 'Körpergewicht-Bankdrücken',
  'Bench press your own bodyweight': 'Drück dein eigenes Körpergewicht auf der Bank', 'On Fire': 'Am Brennen', '3-day streak': '3-Tage-Serie',
  'Week Warrior': 'Wochenkrieger', '7-day streak': '7-Tage-Serie', 'Unstoppable': 'Nicht zu stoppen', '30-day streak': '30-Tage-Serie',
  'Month of Motion': 'Monat in Bewegung', '4-week streak': '4-Wochen-Serie', 'Quarter Strong': 'Starkes Quartal', '12-week streak': '12-Wochen-Serie',
  'Year-Rounder': 'Ganzjährig', '52-week streak': '52-Wochen-Serie', 'Early Bird': 'Frühaufsteher', 'Start an activity between 4:00 and 7:00': 'Starte eine Aktivität zwischen 4:00 und 7:00',
  'Night Owl': 'Nachteule', 'Start an activity between 22:00 and 4:00': 'Starte eine Aktivität zwischen 22:00 und 4:00', 'Long Haul': 'Langstrecke', 'One activity lasting 2+ hours': 'Eine Aktivität über 2 Stunden',
  'Coachable': 'Coachbar', 'Complete 5 coach-planned sessions': 'Absolviere 5 vom Coach geplante Einheiten', 'Crowd Pleaser': 'Publikumsliebling', 'Receive 10 kudos': 'Bekomme 10 Kudos',


  // found by crawling the app in German
  'workout': 'Training', 'workouts': 'Trainings', 'sets': 'Sätze', 'km / week': 'km / Woche', 'admin': 'Admin', 'you': 'du', 'pace': 'Pace', 'avg': 'Ø',
  'kg lifted': 'kg gehoben', '(level)': '(Stufe)', '(years)': '(Jahre)', '(kcal)': '(kcal)', '5-hour window': '5-Stunden-Fenster',
  '7 days': '7 Tage', '30 days': '30 Tage', '1 year': '1 Jahr', 'No equipment yet. Tap': 'Noch keine Geräte. Tipp auf',
  "and remove what yours doesn't have.": 'und entferne, was deins nicht hat.', 'Toggle attribution': 'Quellenangaben anzeigen', 'Map marker': 'Kartenmarkierung',
  "Coach's Favourite": 'Liebling des Coachs', 'Complete 25 coach-planned sessions': 'Absolviere 25 vom Coach geplante Einheiten',
  'test mode': 'Testmodus', 'Data from': 'Daten von',

  // server errors
  'Activity not found': 'Aktivität nicht gefunden', 'Empty comment': 'Leerer Kommentar', 'Empty message': 'Leere Nachricht',
  'Enter at least one value': 'Gib mindestens einen Wert ein', 'Fill in your coach profile first': 'Füll zuerst dein Coach-Profil aus',
  'Gym not found': 'Gym nicht gefunden', 'Name required': 'Name erforderlich', 'Not found': 'Nicht gefunden', 'Not logged in': 'Nicht angemeldet',
  'Password must be at least 6 characters': 'Das Passwort braucht mindestens 6 Zeichen', 'Session expired, please log in again': 'Sitzung abgelaufen, bitte melde dich neu an',
  'Upload a photo (JPG/PNG) or PDF of the scan': 'Lad ein Foto (JPG/PNG) oder PDF des Scans hoch', 'Username taken': 'Benutzername vergeben',
  'Username: 2-32 letters, numbers, _ . -': 'Benutzername: 2–32 Buchstaben, Zahlen, _ . -', 'Wrong invite code': 'Falscher Einladungscode',
  'Wrong username or password': 'Falscher Benutzername oder falsches Passwort', 'Coach timed out': 'Coach hat zu lange gebraucht',
  'The coach returned a plan without any sessions. Try again.': 'Der Coach hat einen Plan ohne Einheiten geliefert. Versuch es nochmal.',
};

// Texts with numbers or names inside.
const PART = { Night: 'Nacht', Morning: 'Morgen', Lunch: 'Mittags', Afternoon: 'Nachmittags', Evening: 'Abend' };
const NOUN = { Run: 'lauf', Ride: 'radfahrt', Walk: 'spaziergang', Hike: 'wanderung', Swim: 'schwimmen', 'Gym Session': '-Gym-Training', Workout: 'training' };
const tr = (x) => DE[x] || DE[x[0].toUpperCase() + x.slice(1)] || x;
const PATTERNS = [
  [/^(\d+) files$/, (m, n) => `${n} Dateien`],
  [/^Sport updated to ([\d.]+)$/, (m, v) => `Sport aktualisiert auf ${v}`],
  [/^([\d.]+) · loads on the next start$/, (m, v) => `${v} · wird beim nächsten Start geladen`],
  [/^(\d+) different measurements, e\.g\. older ones$/, (m, n) => `${n} verschiedene Messungen, z. B. ältere`],
  [/^(\d+) scans read: check the numbers in the history$/, (m, n) => `${n} Scans gelesen: prüf die Werte im Verlauf`],
  [/^Couldn't find "(.+)"\. Check the spelling or add the country, e\.g\. "Freiburg, Germany"\.$/, (m, c) => `„${c}“ nicht gefunden. Prüf die Schreibweise oder gib das Land an, z. B. „Freiburg, Deutschland“.`],
  [/^Good (morning|afternoon|evening|night), (.+)$/, (m, p, n) => `${DE['Good ' + p]}, ${n}`],
  [/^About (\d.*)$/, (m, v) => `Etwa ${v}`],
  [/^Over the next 2–3 hours\. You sweated out roughly (.+?)\.( Add some salt or an electrolyte drink\.)? More if it was hot\.$/, (m, v, salt) => `In den nächsten 2–3 Stunden. Du hast ungefähr ${v} ausgeschwitzt.${salt ? ' Nimm etwas Salz oder ein Elektrolytgetränk dazu.' : ''} Bei Hitze mehr.`],
  [/^(\d+) activities waiting to upload$/, (m, n) => `${n} Aktivitäten warten aufs Hochladen`],
  [/^View all (\d+) comments$/, (m, n) => `Alle ${n} Kommentare ansehen`],
  [/^Coach back (.+)$/, (m, d) => `Coach wieder da: ${d}`],
  [/^Limit reached, back (.+)$/, (m, d) => `Limit erreicht, wieder da: ${d}`],
  [/^(\d+) day streak$/, (m, n) => `${n}-Tage-Serie`],
  [/^(\d+) of (\d+) days this week$/, (m, a, b) => `${a} von ${b} Tagen diese Woche`],
  [/^Train on (\d+) days this week to (keep|start) your streak$/, (m, n, k) => `Trainier diese Woche an ${n} Tagen, um deine Serie ${k === 'keep' ? 'zu halten' : 'zu starten'}`],
  [/^3D video(?: · (\d+) %)?$/, (m, p) => `3D-Video${p ? ` · ${p} %` : ''}`],
  [/^3D video: (.+)$/, (m, e) => `3D-Video: ${e}`],
  [/^Could not load the file \((\d+)\)$/, (m, c) => `Datei konnte nicht geladen werden (${c})`],
  [/^(\d+) more workouts? \(10\+ min\) this week and your streak is (\d+) weeks$/, (m, n, w) => `Noch ${n} Training${n === '1' ? '' : 's'} (ab 10 Min) diese Woche, dann hast du ${w} Wochen Serie`],
  [/^(\d+) more workouts? \(10\+ min\) this week to start your streak$/, (m, n) => `Noch ${n} Training${n === '1' ? '' : 's'} (ab 10 Min) diese Woche, um deine Serie zu starten`],
  [/^Weeks in a row with (\d+)\+ workouts of 10\+ min$/, (m, n) => `Wochen in Folge mit ${n}+ Trainings ab 10 Min`],
  [/^(?:1 more day|Train on (\d+) days) this week and your streak is (\d+) weeks$/, (m, n, w) => `${n ? `Trainier an ${n} Tagen` : 'Noch 1 Tag'} diese Woche, dann hast du ${w} Wochen Serie`],
  [/^1 more day this week to (keep|start) your streak$/, (m, k) => `Noch 1 Tag diese Woche, um deine Serie ${k === 'keep' ? 'zu halten' : 'zu starten'}`],
  [/^Weeks in a row with training on (\d+)\+ days$/, (m, n) => `Wochen in Folge mit Training an ${n}+ Tagen`],
  [/^(\d+) week streak$/, (m, n) => `${n}-Wochen-Serie`],
  [/^(\d+) active days$/, (m, n) => `${n} aktive Tage`],
  [/^(Run|Ride|Walk|Hike|Swim) bests$/, (m, sp) => `Bestleistungen ${DE[sp]}`],
  [/^(5h|Week) · resets (.+)$/, (m, w, d) => `${w === 'Week' ? 'Woche' : '5h'} · neu ab ${d}`],
  [/^Lowest (\d+) m$/, (m, n) => `Tiefster Punkt ${n} m`],
  [/^Highest (\d+) m$/, (m, n) => `Höchster Punkt ${n} m`],
  [/^(.+) must be between (.+) and (.+)$/, (m, what, a, b) => `${tr(what)} muss zwischen ${a} und ${b} liegen`],
  [/^You have an unfinished (.+)\. Discard it and start a new (.+)\?$/, (m, a, b) => `Du hast noch eine unbeendete Aufzeichnung (${tr(a)}). Verwerfen und neu starten (${tr(b)})?`],
  [/^(.+) km in (.+) is (\d+) km\/h\. Save anyway\?$/, (m, d, tm, v) => `${d.replace('.', ',')} km in ${tm} sind ${v} km/h. Trotzdem speichern?`],
  [/^(.+) · (paused|running)$/, (m, a, st) => `${a} · ${st === 'paused' ? 'pausiert' : 'läuft'}`],
  [/^Week (\d+(?:–\d+)?)$/, (m, n) => `Woche ${n}`],
  [/^(.+) · (\d+) items$/, (m, g, n) => `${g} · ${n} Geräte`],
  [/^(\d+)% used$/, (m, n) => `${n} % verbraucht`],
  [/^Shared by everyone on this server\. (.+)$/, (m, rest) => `Wird von allen auf diesem Server geteilt. ${rest.replace('test mode', 'Testmodus')}`],
  [/^Powered by Claude · test mode$/, () => 'Powered by Claude · Testmodus'],
  [/^(Night|Morning|Lunch|Afternoon|Evening) (Run|Ride|Walk|Hike|Swim|Gym Session|Workout)$/, (m, p, n) => `${PART[p]}${NOUN[n]}`],
  [/^Your (\d+)(?:st|nd|rd|th) activity$/, (m, n) => `Deine ${n}. Aktivität`],
  [/^(\d+)-day streak$/, (m, n) => `${n}-Tage-Serie`],
  [/^(\d+)-week streak$/, (m, n) => `${n}-Wochen-Serie`],
  [/^(.+) saved$/, (m, s) => (DE[s] ? `${DE[s]} gespeichert` : null)],
  [/^Hi (.+)!$/, (m, n) => `Hi ${n}!`],
  [/^Latest · (.+)$/, (m, d) => `Neuester · ${d}`],
  [/^Couldn't read the scan from (.+)$/, (m, d) => `Scan vom ${d} konnte nicht gelesen werden`],
  [/^Too many attempts\. Try again in (\d+) min\.$/, (m, n) => `Zu viele Versuche. Versuch es in ${n} Min nochmal.`],
  [/^(\d+) min$/, (m, n) => `${n} Min`],
  [/^(\d+) (?:sessions|activities)$/, (m, n) => `${n} Einheiten`],
  [/^Upload failed: (.+)$/, (m, e) => `Hochladen fehlgeschlagen: ${DE[e] || e}`],
  [/^Uploaded (\d+) activit(?:y|ies) recorded offline$/, (m, n) => `${n} offline aufgenommene Aktivität${n === '1' ? '' : 'en'} hochgeladen`],
];

/** Translates one string (exact text, then patterns). Unknown text is returned unchanged. */
export function t(s) {
  if (!isGerman() || s == null) return s;
  const str = String(s);
  const core = str.trim();
  if (!core) return str;
  let out = DE[core];
  if (out == null) {
    for (const [re, fn] of PATTERNS) { const m = core.match(re); if (m) { out = fn(...m); if (out != null) break; } }
  }
  if (out == null) { missing(core); return str; }
  return str.replace(core, out);
}
/** Default activity titles ("Morning Run") in the current language. */
export const tTitle = (s) => t(s);

const seen = new Set();
let OUT;
function missing(s) {
  OUT ||= new Set(Object.values(DE));
  if (!/[a-z]{3}/.test(s) || seen.has(s) || OUT.has(s)) return;
  seen.add(s);
  (window.__i18nMissing ||= []).push(s);
}

// ---- DOM translation -------------------------------------------------------------------------------
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE']);
const skipEl = (el) => !el || SKIP.has(el.nodeName) || el.closest?.('[data-noi18n], .md, .msg, .bubble, [contenteditable]');

function translateNode(node) {
  if (node.nodeType === 3) {
    const p = node.parentElement;
    if (skipEl(p)) return;
    const v = node.nodeValue;
    if (!/[A-Za-z]/.test(v)) return;
    const n = t(v);
    if (n !== v) node.nodeValue = n;
    return;
  }
  if (node.nodeType === 1 && node.nodeName === 'TEXTAREA' && node.placeholder && !node.closest('[data-noi18n]')) { const v = node.placeholder, n = t(v); if (n !== v) node.placeholder = n; }
  if (node.nodeType !== 1 || skipEl(node)) return;
  for (const a of ['placeholder', 'title', 'aria-label']) {
    if (node.hasAttribute?.(a)) { const v = node.getAttribute(a), n = t(v); if (n !== v) node.setAttribute(a, n); }
  }
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let cur = walker.nextNode();
  while (cur) {
    if (cur.nodeType === 1) {
      // a text box's typed content stays as it is, but its placeholder is ours
      if (cur.nodeName === 'TEXTAREA' && cur.placeholder && !cur.closest('[data-noi18n]')) { const v = cur.placeholder, n = t(v); if (n !== v) cur.placeholder = n; }
      if (skipEl(cur)) { cur = nextOutside(walker, cur); continue; }
      for (const a of ['placeholder', 'title', 'aria-label']) {
        if (cur.hasAttribute(a)) { const v = cur.getAttribute(a), n = t(v); if (n !== v) cur.setAttribute(a, n); }
      }
    } else translateNode(cur);
    cur = walker.nextNode();
  }
}
function nextOutside(walker, el) {
  // skip the subtree of el
  let n = el;
  while (n && !n.nextSibling) { n = n.parentNode; if (!n || n === walker.root) return null; }
  if (!n) return null;
  walker.currentNode = n.nextSibling;
  return walker.currentNode;
}

/** Starts translating everything shown on the page (German mode only). */
export function startI18n() {
  document.documentElement.lang = lang();
  if (!isGerman()) return;
  translateNode(document.body);
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') translateNode(m.target);
      else if (m.type === 'attributes') translateNode(m.target);
      else m.addedNodes.forEach(translateNode);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['placeholder', 'title', 'aria-label'] });
}

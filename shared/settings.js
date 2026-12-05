// Gemeinsame Standardwerte für Popup, Content Scripts und Service Worker.
const MS_DEFAULTS = {
  enabled: true,
  delay: 0, // Sekunden, bevor übersprungen wird
  showToast: true,
  debug: false,

  netflix_intro: true,
  netflix_recap: true,
  netflix_credits: true,
  netflix_stillWatching: true,

  prime_intro: true,
  prime_recap: true,
  prime_credits: true,

  disney_intro: true,
  disney_recap: true,
  disney_credits: true,

  crunchyroll_intro: true,
  crunchyroll_recap: true,
  crunchyroll_credits: true,
  crunchyroll_preview: true,

  // Medientasten: Belegung für einfachen und doppelten Druck (siehe MS_KEY_ACTIONS)
  mediaKeys: true,
  key_prev_single: 'backShort',
  key_prev_double: 'none',
  key_play_single: 'playPause',
  key_play_double: 'none',
  key_next_single: 'skip',
  key_next_double: 'next',
  seekShort: 10, // Sekunden
  seekLong: 85, // Sekunden, typische Intro-/Outro-Länge
  doublePressMs: 400,
};

const MS_STAT_KEYS = ['intro', 'recap', 'credits', 'preview', 'stillWatching'];
const MS_PRIVATE_STORAGE_PREFIX = 'ms-private-v1:';

const MS_KEY_ACTIONS = {
  none: 'Nichts',
  default: 'Standard des Dienstes',
  playPause: 'Play/Pause',
  skip: 'Abschnitt überspringen',
  next: 'Nächste Folge',
  undo: 'Skip rückgängig',
  fwdShort: 'Vorspulen (kurz)',
  fwdLong: 'Vorspulen (lang)',
  backShort: 'Zurückspulen (kurz)',
  backLong: 'Zurückspulen (lang)',
  toggle: 'Auto-Skip ein/aus',
};

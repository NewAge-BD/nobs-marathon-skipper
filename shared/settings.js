const MS_TEXT = (key, substitutions) => chrome.i18n.getMessage(key, substitutions);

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
  none: MS_TEXT('action_none'),
  default: MS_TEXT('action_default'),
  playPause: MS_TEXT('action_play_pause'),
  skip: MS_TEXT('action_skip'),
  next: MS_TEXT('action_next'),
  undo: MS_TEXT('action_undo'),
  fwdShort: MS_TEXT('action_forward_short'),
  fwdLong: MS_TEXT('action_forward_long'),
  backShort: MS_TEXT('action_back_short'),
  backLong: MS_TEXT('action_back_long'),
  toggle: MS_TEXT('action_toggle'),
};

const MS_I18N = (() => {
  const browserLanguage = chrome.i18n.getUILanguage().toLowerCase().split(/[-_]/)[0] === 'de' ? 'de' : 'en';
  const listeners = new Set();
  let language = browserLanguage;
  let catalog = null;
  let started;
  let revision = 0;
  let pending;

  const askWorker = (language) => chrome.runtime.sendMessage({ type: 'msGetInterfaceCatalog', language });

  function start(readCatalog = askWorker) {
    if (started) return started;
    const apply = (preference) => {
      const requested = preference === 'de' || preference === 'en' ? preference : browserLanguage;
      const request = ++revision;
      pending = (requested === browserLanguage ? Promise.resolve(null) : readCatalog(requested).catch(() => null))
        .then((messages) => {
          if (request !== revision) return;
          const effective = messages ? requested : browserLanguage;
          catalog = messages;
          if (language === effective) return;
          language = effective;
          for (const listener of listeners) listener();
        });
      return pending;
    };

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.language) apply(changes.language.newValue);
    });
    started = chrome.storage.local.get({ language: 'auto' })
      .then(({ language }) => revision === 0 ? apply(language) : pending, () => pending);
    return started;
  }

  function text(key, substitutions) {
    const entry = catalog?.[key];
    if (!entry) return chrome.i18n.getMessage(key, substitutions);
    const values = Array.isArray(substitutions) ? substitutions : [substitutions];
    const insert = (_, position) => values[Number(position) - 1] ?? '';
    return entry.message.replace(/\$\$|\$([a-z0-9_]+)\$|\$([1-9])/gi, (token, name, position) => {
      if (token === '$$') return '$';
      if (position) return insert(token, position);
      return (entry.placeholders?.[name.toLowerCase()]?.content || '').replace(/\$([1-9])/g, insert);
    });
  }

  return { start, text, onChange: (listener) => listeners.add(listener), get language() { return language; } };
})();

const MS_TEXT = MS_I18N.text;

// Gemeinsame Standardwerte für Popup, Content Scripts und Service Worker.
const MS_DEFAULTS = {
  language: 'auto',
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
  none: 'action_none',
  default: 'action_default',
  playPause: 'action_play_pause',
  skip: 'action_skip',
  next: 'action_next',
  undo: 'action_undo',
  fwdShort: 'action_forward_short',
  fwdLong: 'action_forward_long',
  backShort: 'action_back_short',
  backLong: 'action_back_long',
  toggle: 'action_toggle',
};

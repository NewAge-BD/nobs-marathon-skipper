// Läuft im Seitenkontext (world: MAIN) ab document_start.
// Übernimmt die Media-Session-Aktionen, die Windows bei den Tastatur-Medientasten an den
// spielenden Tab schickt – auch wenn gerade ein Spiel oder eine andere App im Vordergrund ist.
// Die eigentliche Belegung entscheidet content/core.js (isolierter Kontext); lehnt es ab
// (Event nicht abgebrochen), läuft das normale Verhalten der Seite.
(() => {
  if (!('mediaSession' in navigator) || typeof MediaSession === 'undefined') return;

  const OWN = { previoustrack: 'prev', play: 'play', pause: 'play', nexttrack: 'next' };
  const originalSet = MediaSession.prototype.setActionHandler;
  const siteHandlers = new Map();

  const runDefault = (action, selected) => {
    const handler = siteHandlers.get(action);
    if (handler) {
      handler({ action });
      return;
    }
    if (action === 'play' || action === 'pause') {
      const visible = selected ? [] : [...document.querySelectorAll('video')].filter((video) =>
        video.readyState > 0 && video.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
        video.getBoundingClientRect().width > 0);
      const video = selected || (visible.length === 1 ? visible[0] : null);
      if (!video) return;
      if (action === 'play') video.play().catch(() => {});
      else video.pause();
    }
  };

  const forward = (action) => {
    const event = new CustomEvent('marathon-skipper:mediakey', {
      detail: `${OWN[action]}|${action}`,
      cancelable: true,
    });
    // core.js ruft preventDefault(), wenn es die Taste selbst behandelt.
    if (window.dispatchEvent(event)) runDefault(action);
  };

  // Handler der Seite merken statt setzen, damit unsere aktiv bleiben.
  MediaSession.prototype.setActionHandler = function (action, handler) {
    if (action in OWN) {
      if (handler) siteHandlers.set(action, handler);
      else siteHandlers.delete(action);
      return;
    }
    return originalSet.call(this, action, handler);
  };

  for (const action of Object.keys(OWN)) {
    try {
      originalSet.call(navigator.mediaSession, action, () => forward(action));
    } catch {
      // Aktion wird vom Browser nicht unterstützt.
    }
  }

  // core.js fordert das Standardverhalten an (z. B. Belegung "Play/Pause" oder "Standard").
  window.addEventListener('marathon-skipper:media-default', (event) => {
    const action = String(event.detail);
    const video = event.composedPath()[0];
    if (Object.hasOwn(OWN, action) && video instanceof HTMLVideoElement) runDefault(action, video);
  });
})();

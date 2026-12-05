(() => {
  const MS = globalThis.MarathonSkipper;

  const isPlayer = () => location.pathname.startsWith('/watch');
  const NEXT_BUTTONS = ['[data-uia^="next-episode-seamless-button"]', '[data-uia="control-next"]'];
  const playerRoot = (node) => node.closest('[data-uia="player"]') || node.closest('.watch-video');

  const markerRequest = (video, request) => {
    const target = video || document.querySelector('[data-uia="player"] video, .watch-video video');
    if (!target) return null;
    const replyType = 'marathon-skipper:netflix-markers-result';
    let result = null;
    const reply = (event) => {
      try { result = JSON.parse(event.detail); } catch { /* Ungültige Antwort ignorieren. */ }
    };
    target.addEventListener(replyType, reply, { once: true });
    target.dispatchEvent(new CustomEvent('marathon-skipper:netflix-markers', {
      detail: JSON.stringify(request), bubbles: true, composed: true,
    }));
    target.removeEventListener(replyType, reply);
    return result;
  };

  const markerPlayback = (video) => markerRequest(video, { type: 'playback' });
  const markerIdentity = (video) => markerRequest(video, { type: 'identity' });

  const nativeIntroScope = (control) => {
    const key = location.pathname.match(/^\/watch\/(\d{1,12})(?:\/|$)/)?.[1];
    const root = playerRoot(control);
    if (!key || !root) return null;
    const videos = [...root.querySelectorAll('video')].filter(MS.playerGeometry.rect);
    if (videos.length !== 1 || markerPlayback(videos[0])?.markersUnavailable) return null;
    return { key, video: videos[0] };
  };

  const matchesNextEpisode = (target, node, expected) => {
    const ids = [target, node].map((control) => control.getAttribute('data-next-episode-id')).filter(Boolean);
    if (ids.some((id) => id !== expected)) return false;
    const link = target.closest('a[href]') || node.closest('a[href]');
    if (!link) return true;
    const destination = link.getAttribute('target')?.trim().toLowerCase();
    if ((destination && destination !== '_self') || link.hasAttribute('download')) return false;
    if (link.getAttribute('href') === '#') return true;
    try {
      const url = new URL(link.getAttribute('href'), location.origin);
      return url.origin === location.origin && url.pathname.match(/^\/watch\/(\d{1,12})(?:\/|$)/)?.[1] === expected;
    } catch {
      return false;
    }
  };

  const nextMarkedEpisode = (identity, video, stillCurrent = () => true, onRequest) => {
    const root = playerRoot(video);
    const current = markerIdentity(video);
    if (!root || !current || current.episodeId !== identity.episodeId || current.seriesId !== identity.seriesId ||
        !/^\d{1,12}$/.test(current.nextEpisodeId || '') || current.nextEpisodeId === current.episodeId ||
        (identity.nextEpisodeId && identity.nextEpisodeId !== current.nextEpisodeId) ||
        !stillCurrent()) return false;
    return MS.clickNativeNext(video, {
      selectors: NEXT_BUTTONS,
      root,
      stillCurrent: () => {
        const playback = markerPlayback(video);
        return !!playback && !playback.ad && playback.episodeId === current.episodeId && stillCurrent();
      },
      accept: (target, node) => matchesNextEpisode(target, node, current.nextEpisodeId),
      beforeClick: () => onRequest?.(current.nextEpisodeId),
    });
  };

  MS.watchButtons('netflix', () => {
    if (!isPlayer()) return [];
    const out = [];
    MS.collect(out, '[data-uia="player-skip-intro"]', 'intro');
    MS.collect(out, '[data-uia="player-skip-recap"], [data-uia="player-skip-preplay"]', 'recap');
    // Erscheint während des Abspanns einer Serienfolge ("Nächste Folge", auch die Countdown-Variante).
    MS.collect(out, '[data-uia^="next-episode-seamless-button"]', 'credits');
    // "Schaust du noch?"-Unterbrechung
    MS.collect(out, '[data-uia="interrupt-autoplay-continue"]', 'stillWatching');

    // Fallback, falls Netflix die data-uia-Werte ändert: generischer Skip-Button, Typ per Text.
    document.querySelectorAll('.watch-video--skip-content-button').forEach((el) => {
      if (!out.some((c) => c.el === el || c.el.contains(el) || el.contains(c.el))) {
        out.push({ el, type: MS.classify(el.textContent) || 'intro' });
      }
    });
    return out;
  });

  // Netflix lehnt Änderungen an video.currentTime ab (Fehler M7375). Gespult wird deshalb über
  // die interne Player-API, die nur im Seitenkontext erreichbar ist (content/netflix-main.js).
  MS.registerService({
    service: 'netflix',
    markers: {
      timeline: '[data-uia="timeline-bar"]',
      identify: markerIdentity,
      episodeToken: (video) => markerPlayback(video)?.episodeId ?? null,
      clock: markerPlayback,
      ownsSkipControl: (video, control) => MS.playerGeometry.contains(playerRoot(video), control),
      nativeIntroScope,
      knownSegments: (video) => markerRequest(video, { type: 'segments' }) || [],
      seek: (video, time) => markerRequest(video, { type: 'seek', time }) === true,
      next: nextMarkedEpisode,
    },
    playerControls: {
      isPlayer,
      playPause: '[data-uia^="control-play-pause"]',
      toolbar: '[data-uia="controls-standard"], .watch-video--bottom-controls-container',
    },
    nextButtons: NEXT_BUTTONS,
    manualNextScope: (video) => ({ root: playerRoot(video) }),
    seek: (video, time) => markerRequest(video, { type: 'manual-seek', time }) === true,
  });
})();

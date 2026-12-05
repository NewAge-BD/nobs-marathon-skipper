(() => {
  const MS = globalThis.MarathonSkipper;

  const watchId = () => location.pathname.match(/^\/watch\/(\d{1,12})(?:\/|$)/)?.[1];
  const isPlayer = () => !!watchId();
  const ROOT = '[data-uia="player"], .watch-video';
  const TIMELINE = '[data-uia="timeline-bar"]';
  const NEXT_BUTTONS = ['[data-uia^="next-episode-seamless-button"]', '[data-uia="control-next"]'];
  const NEXT_RESULT = 'marathon-skipper:netflix-next-result';
  const playerRoot = (node) => node.closest('[data-uia="player"]') || node.closest('.watch-video');
  let nextRequestId = 0;

  const markerRequest = (video, request) => {
    if (!video) return null;
    const replyType = 'marathon-skipper:netflix-markers-result';
    let result = null;
    const reply = (event) => {
      try { result = JSON.parse(event.detail); } catch { /* Ungültige Antwort ignorieren. */ }
    };
    video.addEventListener(replyType, reply, { once: true });
    video.dispatchEvent(new CustomEvent('marathon-skipper:netflix-markers', {
      detail: JSON.stringify(request), bubbles: true, composed: true,
    }));
    video.removeEventListener(replyType, reply);
    return result;
  };

  const markerPlayback = (video) => markerRequest(video, { type: 'playback' });
  const markerIdentity = (video) => markerRequest(video, { type: 'identity' });
  const markerSegments = (video) => markerRequest(video, { type: 'segments' }) || [];

  const nativeContext = () => {
    if (!isPlayer()) return null;
    const { contains, hit, rect } = MS.playerGeometry;
    const fullscreen = document.fullscreenElement;
    const candidates = [...document.querySelectorAll('[data-uia="player"] video, .watch-video video')]
      .filter((video) => video.readyState && (!fullscreen || contains(fullscreen, video)))
      .map((video) => ({ video, box: rect(video), root: playerRoot(video) }))
      .filter(({ box }) => box)
      .map((candidate) => ({ ...candidate, playback: markerPlayback(candidate.video) }))
      .filter(({ playback }) => playback && !playback.ad);
    if (candidates.length === 1) return candidates[0];
    const foreground = candidates.filter(({ root, box }) => {
      const x = (Math.max(0, box.left) + Math.min(innerWidth, box.right)) / 2;
      const y = (Math.max(0, box.top) + Math.min(innerHeight, box.bottom)) / 2;
      return playerRoot(hit(x, y) || document.body) === root;
    });
    return foreground.length === 1 ? foreground[0] : null;
  };

  const nativeIntroScope = (control) => {
    const active = nativeContext();
    if (!active || active.playback.markersUnavailable || playerRoot(control) !== active.root) return null;
    return { key: active.playback.episodeId, video: active.video };
  };

  const matchesNextEpisode = (target, node, expected) => {
    const ids = [target, node].map((control) => control.getAttribute('data-next-episode-id')).filter(Boolean);
    if (ids.some((id) => id !== expected)) return false;
    const link = target.closest('a[href]') || node.closest('a[href]');
    if (!link) return true;
    const destination = link.getAttribute('target')?.trim().toLowerCase();
    if ((destination && destination !== '_self') || link.hasAttribute('download')) return false;
    if (link.getAttribute('href') === '#') return true;
    if (!expected) return false;
    try {
      const url = new URL(link.getAttribute('href'), location.origin);
      return url.origin === location.origin && url.pathname.match(/^\/watch\/(\d{1,12})(?:\/|$)/)?.[1] === expected;
    } catch {
      return false;
    }
  };

  const playNextInSession = (video, { episodeId, nextEpisodeId }) => new Promise((resolve) => {
    const requestId = ++nextRequestId;
    const listener = new AbortController();
    const complete = (started) => {
      clearTimeout(timeout);
      listener.abort();
      resolve(started === true);
    };
    const timeout = setTimeout(() => complete(false), 4000);
    video.addEventListener(NEXT_RESULT, ({ detail }) => {
      try {
        const reply = JSON.parse(detail);
        if (reply?.requestId === requestId) complete(reply.started);
      } catch { /* Ungültige Antwort ignorieren. */ }
    }, { signal: listener.signal });
    if (markerRequest(video, { type: 'next', requestId, episodeId, nextEpisodeId }) !== true) complete(false);
  });

  const nextMarkedEpisode = async (identity, video, stillCurrent = () => true, onRequest) => {
    const root = playerRoot(video);
    const current = markerIdentity(video);
    if (!root || !current || current.episodeId !== identity.episodeId || current.seriesId !== identity.seriesId ||
        current.seasonId !== identity.seasonId ||
        !/^\d{1,12}$/.test(current.nextEpisodeId || '') || current.nextEpisodeId === current.episodeId ||
        (identity.nextEpisodeId && identity.nextEpisodeId !== current.nextEpisodeId) ||
        !stillCurrent()) return false;
    const active = () => {
      const playback = markerPlayback(video);
      return !!playback && !playback.ad && playback.episodeId === current.episodeId &&
        playerRoot(video) === root && stillCurrent();
    };
    const noteRequest = () => onRequest?.(current.nextEpisodeId);
    if (await MS.clickNativeNext(video, {
      selectors: NEXT_BUTTONS,
      root,
      stillCurrent: active,
      accept: (target, node) => matchesNextEpisode(target, node, current.nextEpisodeId),
      beforeClick: noteRequest,
    })) return true;

    // Bei ausgeblendeter Steuerung hängt Netflix den Next-Button ganz aus.
    if (!active() || root.querySelector(NEXT_BUTTONS.join(', '))) return false;
    noteRequest();
    return playNextInSession(video, current);
  };

  MS.watchButtons('netflix', () => {
    const active = nativeContext();
    if (!active) return [];
    const { root, video, playback } = active;
    const out = [];
    const collect = (selector, type) => root.querySelectorAll(selector).forEach((el) => out.push({ el, type, video }));
    collect('[data-uia="player-skip-intro"]', 'intro');
    collect('[data-uia="player-skip-recap"], [data-uia="player-skip-preplay"]', 'recap');
    if (!playback.markersUnavailable) collect('[data-uia^="next-episode-seamless-button"]', 'credits');
    // "Schaust du noch?"-Unterbrechung
    document.querySelectorAll('[data-uia="interrupt-autoplay-continue"]').forEach((el) => {
      if (!playerRoot(el) || playerRoot(el) === root) out.push({ el, type: 'stillWatching', video });
    });

    // Fallback, falls Netflix die data-uia-Werte ändert: generischer Skip-Button, Typ per Text.
    root.querySelectorAll('.watch-video--skip-content-button').forEach((el) => {
      if (out.some((c) => c.el === el || c.el.contains(el) || el.contains(c.el))) return;
      const type = MS.classify(el.getAttribute('aria-label')) || MS.classify(el.textContent);
      if (type === 'intro' || type === 'recap') out.push({ el, type, video });
    });
    const next = out.some(({ type }) => type === 'credits') ? markerIdentity(video)?.nextEpisodeId : null;
    return out.filter(({ el, type }) => {
      if (playerRoot(el) !== root && type !== 'stillWatching') return false;
      const target = el.matches('button, a, [role="button"]') ? el : el.querySelector('button, a, [role="button"]') || el;
      if (!MS.playerGeometry.rect(target) || target.closest(':disabled, [disabled], [aria-disabled="true" i], [inert]')) return false;
      return type !== 'credits' || matchesNextEpisode(target, el, next);
    });
  });

  // Netflix lehnt Änderungen an video.currentTime ab (Fehler M7375). Gespult wird deshalb über
  // die interne Player-API, die nur im Seitenkontext erreichbar ist (content/netflix-main.js).
  MS.registerService({
    service: 'netflix',
    markers: {
      timeline: TIMELINE,
      identify: markerIdentity,
      episodeToken: (video) => markerPlayback(video)?.episodeId ?? null,
      clock: markerPlayback,
      ownsSkipControl: (video, control) => MS.playerGeometry.contains(playerRoot(video), control),
      nativeIntroScope,
      knownSegments: markerSegments,
      seek: (video, time) => markerRequest(video, { type: 'seek', time }) === true,
      next: nextMarkedEpisode,
    },
    playerControls: {
      isPlayer,
      root: ROOT,
      playPause: '[data-uia^="control-play-pause"]',
      toolbar: `[data-uia="controls-standard"], .watch-video--bottom-controls-container, ${TIMELINE}`,
      acceptVideo: (video) => !!markerPlayback(video),
    },
    nextButtons: NEXT_BUTTONS,
    manualNextScope: (video) => {
      const playback = markerPlayback(video);
      if (!playback || playback.ad) return null;
      const expected = markerIdentity(video)?.nextEpisodeId;
      return {
        root: playerRoot(video),
        accept: (target, node) => matchesNextEpisode(target, node, expected),
      };
    },
    seek: (video, time) => markerRequest(video, { type: 'manual-seek', time }) === true,
    segmentAt: (time, video) => markerSegments(video).find(({ start, end }) => time >= start && time < end),
  });
})();

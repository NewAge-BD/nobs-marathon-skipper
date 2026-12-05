(() => {
  const MS = globalThis.MarathonSkipper;
  // Disney+ rendert die Player-Steuerung teilweise in Shadow-DOMs, daher `deep`.
  const DEEP = true;
  const isPlayer = () => /\/(play|video)\//.test(location.pathname);
  const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  const PLAY_PATH = /^(\/(?:(?<locale>[a-z]{2}-[a-z]{2})\/)?(?:play|video)\/)(?<id>[a-f0-9-]+)(?:\/|$)/i;
  const HUD_NEXT = ['button.play-next.control',
    ':is(button, [role="button"]):is([aria-label="Nächste Folge abspielen" i], [aria-label="Play Next Episode" i])'];
  const NATIVE_NEXT = [...HUD_NEXT, '[data-testid="next-episode-button"]', '[data-testid="up-next-play-button"]'];
  const SKIP_TYPES_BY_ID = new Map([
    ['skip-intro-button', 'intro'], ['skip-recap-button', 'recap'],
    ['skip-credits-button', 'credits'], ['up-next-play-button', 'credits'],
  ]);
  const SKIP_CONTROL = 'button, [role="button"]';
  const SKIP_CANDIDATES = [SKIP_CONTROL, 'up-next-play-button',
    ...[...SKIP_TYPES_BY_ID.keys()].map((id) => `[data-testid="${id}"]`)].join(', ');
  const BLOCKED_CONTROL = ':disabled, [disabled], [aria-disabled="true" i], [aria-hidden="true" i], [hidden], [inert]';
  const UP_NEXT_LABEL = /^(als n[äa]chstes|up next|à suivre)$/i;
  const UP_NEXT_ACTION = /^(weiter|fortsetzen|n[äa]chste folge(?: abspielen)?|(?:play )?next episode|watch next|continue)$/i;
  const NATIVE_COUNTDOWN = '.end-card-header__countdown-text';
  const PORTAL_TIMELINE = '.progress-bar__seekable-range[role="slider"]';
  const getPlay = () => {
    const match = location.pathname.match(PLAY_PATH);
    return match && UUID.test(match.groups.id) ? match : null;
  };
  const mediaBindings = new WeakMap();
  let catalogLookup = null;

  const markerAction = (video, action) => {
    let result;
    const replyType = 'marathon-skipper:disney-marker-result';
    const reply = (event) => {
      try { result = JSON.parse(event.detail); } catch { /* keine gültige Player-Antwort */ }
    };
    video.addEventListener(replyType, reply, { once: true });
    video.dispatchEvent(new CustomEvent('marathon-skipper:disney-marker', { detail: action, bubbles: true, composed: true }));
    video.removeEventListener(replyType, reply);
    return result;
  };

  const playbackClock = (video) => markerAction(video, 'clock') ?? null;

  const episodeToken = (video) => {
    const id = getPlay()?.groups.id.toLowerCase();
    if (!id || !video?.isConnected || !video.readyState) return null;
    const clock = playbackClock(video);
    if (!clock) return null;
    let media = mediaBindings.get(video);
    if (!media) {
      media = { revision: 0 };
      mediaBindings.set(video, media);
      for (const event of ['emptied', 'loadedmetadata']) video.addEventListener(event, () => { media.revision++; });
    }
    const { currentSrc, srcObject } = video;
    const previous = media.episode;
    const unchanged = previous?.currentSrc === currentSrc && previous?.srcObject === srcObject && previous?.revision === media.revision;
    // Bei einer SPA-Navigation kann das alte Video bis zum nächsten Medienwechsel sichtbar bleiben.
    if (unchanged && previous.id !== id) return null;
    if (clock.ad) return unchanged ? previous.id : null;
    media.episode = { id, currentSrc, srcObject, revision: media.revision };
    return id;
  };

  const identify = async () => {
    const play = getPlay();
    if (!play) return null;
    const id = play.groups.id.toLowerCase();
    const locale = ([play.groups.locale, document.documentElement.lang, navigator.language]
      .find((candidate) => /^[a-z]{2}-[a-z]{2}$/i.test(candidate)) || 'en-us').toLowerCase();
    const key = `${locale}:${id}`;
    if (catalogLookup?.key !== key || catalogLookup.retryAt < Date.now()) {
      const lookup = { key, retryAt: Date.now() + 15000 };
      lookup.promise = chrome.runtime.sendMessage({ type: 'disneyEpisodeIdentity', playId: id, locale })
        .then((identity) => {
          if (identity?.episodeId !== id) return null;
          lookup.retryAt = Infinity;
          return identity;
        }, () => null);
      catalogLookup = lookup;
    }
    const identity = await catalogLookup.promise;
    return getPlay()?.groups.id.toLowerCase() === id ? identity : null;
  };

  const matchesNext = (control, candidate, episodeId) => {
    const annotatedIds = [control, candidate].flatMap((element) => ['data-next-episode-id', 'data-episode-id']
      .map((attribute) => element.getAttribute(attribute)).filter((id) => id !== null));
    if (annotatedIds.some((id) => id.toLowerCase() !== episodeId)) return false;
    const link = control.closest('a[href]') || candidate.closest('a[href]');
    if (link) {
      const url = new URL(link.href, location.href);
      return url.origin === location.origin && url.pathname.match(PLAY_PATH)?.groups.id.toLowerCase() === episodeId &&
        (!link.target || link.target === '_self') && !link.hasAttribute('download');
    }
    if (annotatedIds.length) return true;
    // Disneys dauerhafter Folgen-Button ist von der Empfehlungskachel im Abspann getrennt.
    return HUD_NEXT.some((selector) => control.matches(selector)) &&
      [...MS.playerGeometry.ancestors(control)].some((node) => node.matches('main-app-controls-overlay'));
  };

  const nextScope = (video) => {
    const { ancestors, contains, rect, hit } = MS.playerGeometry;
    const chain = [...ancestors(video)];
    const mountIndex = chain.findIndex((node) => node.matches('dwp-player-everywhere'));
    if (mountIndex === -1) {
      const root = chain.find((node) => node.matches('.btm-media-player, [data-testid="disney-web-player-wrapper"]')) ||
        chain.find((node) => node.matches('disney-web-player'));
      return root ? { root } : null;
    }

    // Beim Portal-Player sind Video und Bedienoberfläche Geschwister im selben Player-Mount.
    const root = chain.slice(mountIndex + 1).find((node) => !node.matches('slot'));
    const videoBox = rect(video);
    if (!root || root === document.body || root === document.documentElement || !videoBox) return null;
    const owners = MS.queryAll('disney-web-player-ui', DEEP).filter((node) => contains(root, node));
    if (owners.length !== 1) return null;

    const [ui] = owners;
    const x = (Math.max(0, videoBox.left) + Math.min(innerWidth, videoBox.right)) / 2;
    const y = (Math.max(0, videoBox.top) + Math.min(innerHeight, videoBox.bottom)) / 2;
    const target = hit(x, y, DEEP);
    if (target && contains(ui, target)) return { root, ui };
    const uiBox = rect(ui);
    return uiBox && uiBox.left <= x && uiBox.right >= x && uiBox.top <= y && uiBox.bottom >= y ? { root, ui } : null;
  };

  const nextCue = {
    selector: NATIVE_COUNTDOWN,
    matches(video, cue) {
      if (!cue.matches(NATIVE_COUNTDOWN) || !/\p{Decimal_Number}/u.test(cue.textContent || '') || !MS.playerGeometry.rect(cue)) return false;
      const { ancestors, contains } = MS.playerGeometry;
      const chain = [...ancestors(cue)];
      if (!chain.some((node) => node.matches('.end-card-overlay__container.vod-episode')) ||
          !chain.some((node) => node.matches('end-card-overlay'))) return false;
      const scope = nextScope(video);
      return !!scope && contains(scope.ui || scope.root, cue);
    },
  };

  const next = ({ episodeId, nextEpisodeId }, video, stillCurrent = () => true, onRequest) => {
    const current = () => episodeToken(video) === episodeId && stillCurrent();
    if (!UUID.test(nextEpisodeId) || nextEpisodeId === episodeId || !current()) return false;
    const scope = nextScope(video);
    if (!scope) return false;
    return MS.clickNativeNext(video, {
      selectors: NATIVE_NEXT,
      root: scope.root,
      deep: DEEP,
      stillCurrent: current,
      accept: (control, candidate) => (!scope.ui || MS.playerGeometry.contains(scope.ui, control)) &&
        matchesNext(control, candidate, nextEpisodeId),
      beforeClick: () => onRequest?.(nextEpisodeId),
    });
  };

  const forward = (video, apply) => {
    if (!episodeToken(video)) return false;
    const clock = playbackClock(video);
    if (!clock || clock.ad) return false;
    const target = Math.min(clock.time + 90, clock.duration - 1);
    return target > clock.time && (!apply || seekMarkedTime(video, target));
  };

  const seekMarkedTime = (video, time) => !!episodeToken(video) && markerAction(video, `seek:${time}`) === true;

  const skipType = (control, chain) => {
    for (const node of chain) {
      const known = SKIP_TYPES_BY_ID.get(node.getAttribute('data-testid'));
      if (known || node.matches('up-next-play-button')) return known || 'credits';
    }
    const upNext = chain.some((node) => node.matches('up-next, up-next-overlay, [data-testid="up-next"]') ||
      (node.matches('[role="dialog"]') && UP_NEXT_LABEL.test(node.getAttribute('aria-label')?.trim() || '')));
    const labels = [control.getAttribute('aria-label'), control.textContent, control.title];
    if (upNext && control.matches(SKIP_CONTROL) && labels.some((label) => UP_NEXT_ACTION.test(label?.trim() || ''))) return 'credits';
    const namedLabel = control.querySelector('[data-qa="skip-button.label"]');
    if (!namedLabel && !control.matches('button.skip__button') && !chain.some((node) => node.matches('skip-overlay'))) return null;
    for (const label of [namedLabel?.textContent, ...labels]) {
      if (/générique d['’]ouverture/i.test(label || '')) return 'intro';
      const type = MS.classify(label);
      if (type === 'intro' || type === 'recap' || type === 'credits') return type;
    }
    return null;
  };

  const autoSkipControls = () => {
    if (!isPlayer()) return [];
    const { ancestors, contains, rect } = MS.playerGeometry;
    const actions = MS.queryAll(SKIP_CANDIDATES, DEEP).flatMap((el) => {
      const chain = [...ancestors(el)];
      const type = skipType(el, chain);
      return type && rect(el) && !chain.some((node) => node.matches(BLOCKED_CONTROL)) ? [{ el, type }] : [];
    });
    if (!actions.length) return [];

    let fullscreen = document.fullscreenElement;
    while (fullscreen?.shadowRoot?.fullscreenElement) fullscreen = fullscreen.shadowRoot.fullscreenElement;
    const players = MS.queryAll('video', DEEP)
      .filter((video) => video.readyState > 0 && (!fullscreen || contains(fullscreen, video)))
      .map((video) => ({ video, box: rect(video) }))
      .filter(({ box }) => box)
      .sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height);
    for (const { video } of players) {
      if (!episodeToken(video) || playbackClock(video)?.ad !== false) continue;
      const scope = nextScope(video);
      if (!scope) continue;
      const owned = actions.filter(({ el }) => contains(scope.ui || scope.root, el));
      if (owned.length) {
        // Prefer the actual button in the shadow tree over its wrapping component.
        return owned.filter(({ el }) => !owned.some(({ el: member }) => member !== el && contains(el, member) &&
          member.matches(SKIP_CONTROL))).map((action) => ({ ...action, video }));
      }
    }
    return [];
  };

  MS.watchButtons('disney', autoSkipControls, 500);

  MS.registerService({
    service: 'disney',
    markers: {
      timeline: `${PORTAL_TIMELINE}, [data-testid="progress-bar"], progress-bar, .progress-bar__track, .progress-bar__slider`,
      episodeToken,
      identify,
      clock: playbackClock,
      seek: seekMarkedTime,
      pause: (video) => !!episodeToken(video) && markerAction(video, 'pause') === true,
      ownsSkipControl: (video, control) => {
        const scope = nextScope(video);
        return !!scope && MS.playerGeometry.contains(scope.ui || scope.root, control);
      },
      nativeIntroScope: (control) => {
        const candidate = autoSkipControls().find(({ el }) => el === control);
        const key = candidate && episodeToken(candidate.video);
        return key ? { key, video: candidate.video } : null;
      },
      next,
      nextCue,
    },
    playerControls: {
      isPlayer,
      acceptVideo: (video) => !!episodeToken(video),
      forward,
      playPause: [
        '[data-testid="play-pause-button"]',
        '.play-pause__button',
        'button:is([aria-label="Play" i], [aria-label="Pause" i], [aria-label="Abspielen" i], [aria-label="Wiedergabe" i])',
      ].join(', '),
      toolbar: [
        '[data-testid="player-controls"], .controls__footer',
        '.overlay__controls:not(:has(.controls__footer, [data-testid="player-controls"]))',
        PORTAL_TIMELINE,
      ].join(', '),
    },
    nextButtons: [
      ...NATIVE_NEXT,
      'button[aria-label="Next Episode"]',
      'button[aria-label="Nächste Folge"]',
    ],
    playbackClock,
    seek: seekMarkedTime,
    manualNextScope: (video) => {
      if (!episodeToken(video)) return null;
      const scope = nextScope(video);
      if (!scope) return null;
      return {
        root: scope.root,
        accept: (control) => !scope.ui || MS.playerGeometry.contains(scope.ui, control),
        seek: seekMarkedTime,
      };
    },
    deep: DEEP,
  });
})();

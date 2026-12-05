(() => {
  const MS = globalThis.MarathonSkipper;
  const ORIGIN = 'https://www.crunchyroll.com';
  const VILOS_ORIGIN = 'https://static.crunchyroll.com';
  const VILOS_PATH = '/vilos-v2/web/vilos/player.html';
  const WATCH_PATH = /^(?:\/[a-z-]+)?\/watch\/([A-Z0-9]+)(?:\/|$)/i;
  const SERIES_PATH = /^(?:\/[a-z-]+)?\/series\/([A-Z0-9]+)(?:\/|$)/i;
  const SEASON_PATH = /^(?:\/[a-z-]+)?\/season\/([A-Z0-9]+)(?:\/|$)/i;
  const ID = /^[A-Z0-9]+$/i;
  const LOCAL_SEASON_ID = /^number:[1-9]\d*$/;
  const NEXT_LINK = '[data-t="next-episode"] a[href], a[data-t="next-episode"][href], ' +
    'a[data-testid="next-episode-button"][href], [data-testid="next-episode"] a[href], link[rel="next"][href]';
  const NATIVE_NEXT = ['[data-testid="next-episode-button"]', 'button.next-episode-button',
    'button:is([aria-label="Nächste Folge" i], [aria-label="Next Episode" i])'];
  const VILOS_NEXT = ['[data-testid="vilos-next_episode_button"]', '#nextEpisodeControl'];
  const VILOS_ROOT = '#vilos, [data-testid="rootContainer"]';
  const KATAMARI_SKIP = '[data-testid="player-controls-root"] button:has([data-testid="skip-intro-icon"])';
  const NATIVE_SKIP = `[data-testid="skipButton"], [data-testid="skip-button"], ${KATAMARI_SKIP}`;
  const NATIVE_SKIP_TYPES = new Set(['intro', 'recap', 'credits', 'preview']);
  const WATCH_LAYOUT = '.erc-watch-episode-layout';
  const NEXT_CARD = '.erc-watch-more-episodes .prev-next-episodes > [data-t="next-episode"].erc-prev-next-episode';
  const CARD_EPISODE = /\b(?:Staffel|Season)\s+(\d+)\s+(?:Episode|Folge)\s+(\d+)\b/gi;
  const SHORT_CARD_EPISODE = /^(?:(?:Fortsetzen|Abspielen|Continue|Resume|Play)\s+)?(?:(?:Episode|Folge)\s+|E)(\d+)(?=\s*[-–—:·,]|\s*$)/i;
  const FRAME = 'marathon-skipper:cr-marker';
  const MODERN_TIMELINE = '[data-testid="timeline-controls-container"] input[type="range"]';
  const VILOS_TIMELINE = '[data-testid="vilos-scrub_bar"], .vilos-scrub_bar, #scrubbar';
  const timeline = `${MODERN_TIMELINE}, ${VILOS_TIMELINE}, #bottomScrubBarContainer:not(:has(${VILOS_TIMELINE}))`;

  const watchId = () => location.pathname.match(WATCH_PATH)?.[1] || null;
  const isPlayer = () => !!watchId();
  const isVilosPlayer = () => window !== window.top && location.pathname === VILOS_PATH;

  const serviceUrl = (value) => {
    if (typeof value !== 'string' || !value) return null;
    try {
      const url = new URL(value, ORIGIN);
      return url.origin === ORIGIN && !url.username && !url.password ? url : null;
    } catch { return null; }
  };

  const episodeOf = (url) => url?.pathname.match(WATCH_PATH)?.[1];
  const seriesOf = (url) => url?.pathname.match(SERIES_PATH)?.[1];
  const sequenceNumber = (value) => {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? number : null;
  };

  const schemaLinks = (node) => {
    const links = [node?.url, node?.['@id']].filter((value) => value != null).map(serviceUrl);
    return links.every(Boolean) ? links : null;
  };

  const schemaIdentity = (item, episodeId) => {
    const episodeIds = [item.url, item['@id']].filter((value) => value != null).map(serviceUrl).map(episodeOf);
    if (!episodeIds.includes(episodeId)) return null;
    if (episodeIds.some((id) => id !== episodeId)) return { conflict: true };

    const seriesLinks = schemaLinks(item.partOfSeries);
    if (!seriesLinks) return { conflict: true };
    if (!seriesLinks.length) return null;
    const seriesId = seriesOf(seriesLinks[0]);
    if (!seriesId || seriesLinks.some((url) => seriesOf(url) !== seriesId)) return { conflict: true };

    const seasonLinks = schemaLinks(item.partOfSeason);
    if (!seasonLinks) return { conflict: true };
    const seasonIds = new Set();
    for (const url of seasonLinks) {
      const id = url.pathname.match(SEASON_PATH)?.[1];
      if (id) seasonIds.add(id);
      else if (seriesOf(url) !== seriesId) return { conflict: true };
    }
    if (seasonIds.size > 1) return { conflict: true };
    const seasonNumber = sequenceNumber(item.partOfSeason?.seasonNumber);
    const seasonId = seasonIds.values().next().value || (seasonNumber ? `number:${seasonNumber}` : null);
    const episodeNumber = sequenceNumber(item.episodeNumber);
    return seasonId ? { identity: { episodeId, seriesId, seasonId, seasonNumber, episodeNumber } } : null;
  };

  const directPlayerRoot = (video) =>
    video.closest('.video-player-wrapper') || video.closest('.player-container, .bitmovinplayer-container');

  const vilosPlayerRoot = (video) => video.closest('#vilosRoot') || video.closest(VILOS_ROOT);

  const activeVideo = (findRoot) => {
    const videos = MS.playerGeometry.visibleVideos([...document.querySelectorAll('video')], (video) => !!findRoot(video));
    return videos.length === 1 ? videos[0].video : null;
  };

  const clickVerifiedNext = (video, nextEpisodeId, stillCurrent, vilos = false, onRequest) => {
    const root = vilos ? vilosPlayerRoot(video) : directPlayerRoot(video);
    if (!root || !stillCurrent()) return false;
    return MS.clickNativeNext(video, {
      selectors: vilos ? VILOS_NEXT : NATIVE_NEXT,
      root,
      stillCurrent,
      beforeClick: () => onRequest?.(nextEpisodeId),
      accept: (control, candidate) => {
        const annotatedIds = [control, candidate].flatMap((element) => ['data-next-episode-id', 'data-episode-id']
          .map((attribute) => element.getAttribute(attribute)).filter((id) => id !== null));
        if (annotatedIds.some((id) => id !== nextEpisodeId)) return false;
        const link = control.closest('a[href]') || candidate.closest('a[href]');
        return !link || (episodeOf(serviceUrl(link.href)) === nextEpisodeId &&
          (!link.target || link.target === '_self') && !link.hasAttribute('download'));
      },
    });
  };

  const identifyDocument = (page, episodeId) => {
    const schemas = new Map();
    let conflictingReferences = false;
    for (const script of page.querySelectorAll('script[type="application/ld+json"], script[type="application/json"]')) {
      let data;
      try { data = JSON.parse(script.textContent); } catch { continue; }
      const queue = [data];
      for (let i = 0; i < queue.length && i < 2500; i++) {
        const item = queue[i];
        if (!item || typeof item !== 'object') continue;
        if (item.id === episodeId) {
          const meta = item.episode_metadata;
          if (typeof meta?.series_id === 'string' && ID.test(meta.series_id) &&
              typeof meta.season_id === 'string' && ID.test(meta.season_id)) {
            const seasonNumber = sequenceNumber(meta.season_number);
            const episodeNumber = sequenceNumber(meta.episode_number);
            return { identity: { episodeId, seriesId: meta.series_id, seasonId: meta.season_id, seasonNumber, episodeNumber }, conflict: false };
          }
        }
        if (item['@type'] === 'TVEpisode') {
          const { identity, conflict } = schemaIdentity(item, episodeId) || {};
          if (conflict) conflictingReferences = true;
          if (identity) {
            schemas.set([identity.seriesId, identity.seasonId, identity.seasonNumber, identity.episodeNumber].join('/'), identity);
          }
        }
        for (const child of Object.values(item)) if (child && typeof child === 'object') queue.push(child);
      }
    }
    const conflict = conflictingReferences || schemas.size > 1;
    return { identity: !conflict && schemas.size === 1 ? schemas.values().next().value : null, conflict };
  };

  const remoteMetadata = new Map();
  let nextHint = null;
  const readEpisode = (url, episodeId) => {
    if (remoteMetadata.has(episodeId)) return remoteMetadata.get(episodeId);
    const request = fetch(url.href, { credentials: 'same-origin', signal: AbortSignal.timeout(6000) })
      .then(async (response) => {
        if (!response.ok || episodeOf(serviceUrl(response.url)) !== episodeId) return null;
        return identifyDocument(new DOMParser().parseFromString(await response.text(), 'text/html'), episodeId).identity;
      })
      .catch(() => null);
    remoteMetadata.set(episodeId, request);
    if (remoteMetadata.size > 24) remoteMetadata.delete(remoteMetadata.keys().next().value);
    request.then((identity) => {
      if (!identity) setTimeout(() => {
        if (remoteMetadata.get(episodeId) === request) remoteMetadata.delete(episodeId);
      }, 10000);
    });
    return request;
  };

  const ownedNextEpisode = (identity, video) => {
    const layout = video?.closest(WATCH_LAYOUT);
    if (!layout?.isConnected || !video.isConnected) return null;

    const owned = (selector) => [...layout.querySelectorAll(selector)].filter((element) => element.closest(WATCH_LAYOUT) === layout);
    const cards = owned(NEXT_CARD);
    if (!cards.length) return null;
    const titles = owned('a[data-t="show-title-link"][href*="/series/"]');
    if (cards.length !== 1 || titles.length !== 1 || seriesOf(serviceUrl(titles[0].href)) !== identity.seriesId) {
      return { conflict: true };
    }

    const links = [...cards[0].querySelectorAll('a[href]')];
    const ids = new Set(links.map((link) => episodeOf(serviceUrl(link.href))));
    const nextEpisodeId = ids.values().next().value;
    if (ids.size !== 1 || !nextEpisodeId || nextEpisodeId === identity.episodeId) return { conflict: true };

    const labels = new Set(links.flatMap((link) => [link.getAttribute('aria-label'), link.textContent].filter(Boolean)));
    const numbered = [...labels].flatMap((label) => {
      const explicit = [...label.matchAll(CARD_EPISODE)];
      const short = label.trim().match(SHORT_CARD_EPISODE);
      return explicit.length ? explicit.map(([, season, episode]) => [Number(season), Number(episode)]) :
        short ? [[null, Number(short[1])]] : [];
    });
    const seasons = new Set(numbered.map(([season]) => season).filter((season) => season !== null));
    const episodes = new Set(numbered.map(([, episode]) => episode));
    if (seasons.size > 1 || episodes.size > 1) return { conflict: true };
    const seasonNumber = seasons.values().next().value;
    const episodeNumber = episodes.values().next().value;
    const sameSeasonLabel = !identity.seasonNumber || !seasonNumber || seasonNumber === identity.seasonNumber;
    const adjacentEpisodeLabel = !identity.episodeNumber || !episodeNumber || episodeNumber === identity.episodeNumber + 1;
    const opensSeason = episodeNumber === 1 &&
      (!identity.seasonNumber || !seasonNumber || seasonNumber === identity.seasonNumber + 1);
    if (!(sameSeasonLabel && adjacentEpisodeLabel) && !opensSeason) return { conflict: true };

    const link = links.find((candidate) => (!candidate.target || candidate.target.toLowerCase() === '_self') &&
      !candidate.hasAttribute('download'));
    if (!link) return { conflict: true };
    const requiresCatalogue = !identity.episodeNumber || !episodeNumber || !sameSeasonLabel || !adjacentEpisodeLabel;
    return { nextEpisodeId, link, seasonNumber, episodeNumber, requiresCatalogue };
  };

  const sameSeason = (identity, candidate) => {
    if (identity.seasonNumber && candidate.seasonNumber && identity.seasonNumber !== candidate.seasonNumber) return false;
    return !ID.test(identity.seasonId) || !ID.test(candidate.seasonId) || identity.seasonId === candidate.seasonId;
  };

  const confirmsSequence = (identity, nextEpisodeId) => {
    const { identity: local, conflict } = identifyDocument(document, nextEpisodeId);
    return !conflict && (!local || (local.seriesId === identity.seriesId && sameSeason(identity, local) &&
      (!local.episodeNumber || local.episodeNumber === identity.episodeNumber + 1)));
  };

  const manualNextLink = (video) => {
    const episodeId = watchId();
    if (!episodeId) return null;
    const { identity, conflict } = identifyDocument(document, episodeId);
    if (!identity || conflict) return null;
    const target = ownedNextEpisode(identity, video);
    return target?.link && !target.requiresCatalogue && confirmsSequence(identity, target.nextEpisodeId) ? target.link : null;
  };

  const locateNext = async (identity, video) => {
    if (identity?.episodeId !== watchId()) return null;
    const owned = ownedNextEpisode(identity, video);
    if (owned?.conflict) return null;
    if (owned && !owned.requiresCatalogue) {
      return confirmsSequence(identity, owned.nextEpisodeId) ? { nextEpisodeId: owned.nextEpisodeId } : null;
    }
    const nextLinks = owned ? [owned.link] : [...document.querySelectorAll(NEXT_LINK)];
    const links = nextLinks.flatMap((link) => {
      const url = serviceUrl(link.href);
      const id = episodeOf(url);
      return id && id !== identity.episodeId ? [[id, url]] : [];
    });
    const candidates = new Map(links);
    if (candidates.size !== 1) return null;
    const [nextEpisodeId, url] = candidates.entries().next().value;
    const { identity: local, conflict } = identifyDocument(document, nextEpisodeId);
    if (conflict) return null;
    const next = local || await readEpisode(url, nextEpisodeId);
    if (next?.seriesId !== identity.seriesId) return null;
    if ((owned?.seasonNumber && next.seasonNumber && owned.seasonNumber !== next.seasonNumber) ||
        (owned?.episodeNumber && next.episodeNumber && owned.episodeNumber !== next.episodeNumber)) return null;
    if (sameSeason(identity, next)) {
      if (identity.episodeNumber && next.episodeNumber && next.episodeNumber !== identity.episodeNumber + 1) return null;
    } else if ((identity.seasonNumber && next.seasonNumber && next.seasonNumber !== identity.seasonNumber + 1) ||
        (next.episodeNumber && next.episodeNumber !== 1)) {
      return null;
    }
    return { nextEpisodeId };
  };

  const withNextHint = (identity, video) => {
    if (!identity || identity.episodeId !== watchId()) return null;
    if (nextHint?.episodeId !== identity.episodeId || (!nextHint.target && nextHint.retryAt < Date.now())) {
      const request = { episodeId: identity.episodeId, retryAt: Date.now() + 10000, target: null };
      nextHint = request;
      locateNext(identity, video).then((target) => { request.target = target; });
    }
    const target = nextHint.target;
    return target ? { ...identity, nextEpisodeId: target.nextEpisodeId } : identity;
  };

  const identify = (video) => {
    const episodeId = watchId();
    if (!episodeId) return null;
    const { identity: local } = identifyDocument(document, episodeId);
    return local ? withNextHint(local, video) : readEpisode(new URL(location.href), episodeId).then((identity) => withNextHint(identity, video));
  };

  const adElements = '.vilos-ad_progress_bar, [data-testid="vilos-ad_progress_bar"], [data-testid="ad-countdown"], [data-testid="ad-player"]';
  const markerClock = (video) => ({
    time: video.currentTime,
    duration: video.duration,
    ad: Array.from(document.querySelectorAll(adElements)).some((el) =>
      el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? MS.isVisible(el)),
  });

  const readSegments = (id) => chrome.runtime.sendMessage({ type: 'crSkipEvents', id })
    .then((result) => Array.isArray(result) ? result.filter((range) =>
      NATIVE_SKIP_TYPES.has(range?.type) && Number.isFinite(range.start) && Number.isFinite(range.end) &&
      range.start >= 0 && range.end > range.start) : [], () => []);

  const nativeSkipControls = (video, root) => {
    if (!video || !root || markerClock(video).ad) return [];
    return [...root.querySelectorAll(NATIVE_SKIP)].flatMap((container) => {
      const clickable = 'button, [role="button"]';
      const elements = container.matches(clickable) ? [container] : [...container.querySelectorAll(clickable)];
      if (elements.length !== 1) return [];
      const [el] = elements;
      if (el.closest(':disabled, [disabled], [aria-disabled="true" i], [inert], [hidden], [aria-hidden="true" i]')) return [];
      const katamari = el.matches(KATAMARI_SKIP);
      const types = new Set([el.getAttribute('aria-label'), container.querySelector('[data-testid="skipIntroText"]')?.textContent,
        el.textContent].map((label) => MS.classify(label) || (/abertura/i.test(label || '') ? 'intro' : null))
        .filter((type) => NATIVE_SKIP_TYPES.has(type)));
      // Katamari shares the icon across skip types and keeps its control mounted while fading the HUD.
      const isAvailable = () => {
        if (MS.playerGeometry.rect(el)) return true;
        if (!katamari || video.paused || video.seeking || video.ended || !el.isConnected ||
            !el.checkVisibility({ visibilityProperty: true })) return false;
        const box = el.getBoundingClientRect();
        const player = video.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && box.left < player.right && box.right > player.left &&
          box.top < player.bottom && box.bottom > player.top;
      };
      return types.size === 1 && isAvailable() ? [{ el, type: types.values().next().value, video, isAvailable }] : [];
    });
  };

  const playerControls = {
    playPause: [
      '[data-testid="play-pause-button"], [data-testid="playPauseButton"], #playPauseControl',
      '[data-testid="jump-forward-button"], [data-testid="vilos-play_pause_button"], #vilosControlsContainer #settingsControl',
    ].join(', '),
    toolbar: '[data-testid="timeline-controls-container"], [data-testid="vilos-controls"], #vilosControlsContainer',
  };

  const pendingSeeks = new WeakMap();
  const seekChanges = ['seeking', 'seeked', 'emptied', 'loadedmetadata'];
  const seek = (video, time, exact = false, stillCurrent = () => true) => {
    pendingSeeks.get(video)?.();
    const target = Math.min(time, (video.duration || Infinity) - (exact ? 0 : 0.5));
    const start = video.currentTime;
    const distance = Math.abs(target - start);
    const tolerance = exact || distance < 2 ? 0.05 : 2;
    if (distance < 0.001) return;
    const src = video.currentSrc;
    const watch = location.pathname;
    const pressedAt = performance.now();
    // Über den Zeitleisten-Slider springen, damit der Player-Zustand konsistent bleibt …
    const scope = directPlayerRoot(video) || vilosPlayerRoot(video);
    const slider = scope?.querySelector(MODERN_TIMELINE);
    if (!slider) {
      video.currentTime = target;
      return;
    }

    slider.value = target;
    slider.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    slider.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    if (Math.abs(video.currentTime - target) <= tolerance) return;

    const cancel = () => {
      clearTimeout(timeout);
      for (const change of seekChanges) video.removeEventListener(change, cancel);
      pendingSeeks.delete(video);
    };
    // Notfalls direkt am Video spulen, solange der Player seit dem Klick nicht bereits gespult hat.
    const timeout = setTimeout(() => {
      cancel();
      if (!video.isConnected || video.currentSrc !== src || location.pathname !== watch || !stillCurrent()) return;
      const maxPlayback = (performance.now() - pressedAt) / 1000 * (video.playbackRate || 1) + 0.2;
      if (Math.abs(video.currentTime - start) <= maxPlayback && Math.abs(video.currentTime - target) > tolerance) {
        video.currentTime = target;
      }
    }, 800);
    pendingSeeks.set(video, cancel);
    for (const change of seekChanges) video.addEventListener(change, cancel);
  };
  const markerSeek = (video, time) => seek(video, time, true);
  const segmentAt = (ranges, time, duration) => ranges.find(({ start, end }) =>
    time >= start && time < end - 1 && end <= duration);

  function skipTimedSegment(video, ranges, done, stillCurrent) {
    if (!video || video.paused || video.seeking || video.ended || !Number.isFinite(video.duration) ||
        !ranges.length || !stillCurrent() || markerClock(video).ad) return;
    const time = video.currentTime;
    const delay = MS.delayMs() / 1000;
    for (const { type, start, end } of ranges) {
      const target = Math.min(end, video.duration - 0.5);
      if (done.has(type) || time < start + delay || time >= Math.min(end - 1, target) ||
          !MS.canRunNativeSkip('crunchyroll', type, video) || MS.nativeSkipPending?.(type)) continue;
      done.add(type);
      const undoable = MS.noteSkip(type, time, video);
      const confirm = MS.observeAutoSkip?.(type, { video, target });
      seek(video, target, false, stillCurrent);
      confirm?.();
      MS.record(type, { undoable });
      break;
    }
  }

  const watchFrame = () => {
    let token = null;
    let identity = null;
    let segments = [];
    let epoch = 0;
    let frameActive = false;
    let confirmedMedia = null;
    const done = new Set();
    const generation = new WeakMap();
    const requests = new Map();
    const send = (kind, fields) => window.parent.postMessage({ source: FRAME, kind, ...fields }, ORIGIN);
    const sameMedia = (video) => confirmedMedia?.video === video && confirmedMedia.src === video.currentSrc &&
      confirmedMedia.srcObject === video.srcObject &&
      confirmedMedia.generation === generation.get(video);
    const episodeToken = (video) => {
      if (!token || !frameActive || !video?.isConnected || !video.readyState || !vilosPlayerRoot(video) ||
          !MS.playerGeometry.rect(video)) return null;
      // Ein Medienwechsel allein bestätigt keine neue Folge. Die alte Zuordnung bleibt
      // als Vergleich erhalten, bis der Eltern-Tab und das neue Medium übereinstimmen.
      if (confirmedMedia?.epoch === epoch) return sameMedia(video) ? token : null;
      return sameMedia(video) || markerClock(video).ad ? null : token;
    };
    const boundToken = (video) => confirmedMedia?.epoch === epoch && sameMedia(video) ? episodeToken(video) : null;
    const currentVideo = () => {
      const video = activeVideo(vilosPlayerRoot);
      return video && boundToken(video) && !markerClock(video).ad ? video : null;
    };
    const currentProgram = (video) => {
      const media = confirmedMedia;
      return () => confirmedMedia === media && video === currentVideo();
    };

    document.addEventListener('loadedmetadata', (event) => {
      const video = event.target;
      if (video instanceof HTMLVideoElement) generation.set(video, (generation.get(video) || 0) + 1);
    }, true);

    window.addEventListener('message', ({ source, origin, data }) => {
      if (source !== window.parent || origin !== ORIGIN || data?.source !== FRAME) return;
      if (data.kind === 'media-key') {
        if (data.episodeId === token && frameActive && currentVideo()) MS.handleMediaKey(data.key, data.rawAction);
        return;
      }
      if (data.kind === 'next-result') {
        const valid = data.episodeId === token && typeof data.nextEpisodeId === 'string' && ID.test(data.nextEpisodeId);
        requests.get(data.request)?.(valid ? data.nextEpisodeId : null);
        return;
      }
      if (data.kind !== 'identity' || (data.episodeId !== null &&
          (typeof data.episodeId !== 'string' || !ID.test(data.episodeId)))) return;
      frameActive = data.active === true;
      if (token !== data.episodeId) {
        epoch++;
        token = data.episodeId;
        segments = [];
        done.clear();
        const requestEpoch = epoch;
        if (token) readSegments(token).then((result) => {
          if (epoch !== requestEpoch) return;
          segments = result;
        });
      }
      const found = data.identity;
      identity = found?.episodeId === token && typeof found.seriesId === 'string' && ID.test(found.seriesId) &&
        typeof found.seasonId === 'string' && (ID.test(found.seasonId) || LOCAL_SEASON_ID.test(found.seasonId))
        ? { episodeId: token, seriesId: found.seriesId, seasonId: found.seasonId,
          nextEpisodeId: typeof found.nextEpisodeId === 'string' && ID.test(found.nextEpisodeId) ? found.nextEpisodeId : null } : null;
    });

    const markers = {
      timeline,
      episodeToken,
      identify: (video) => {
        if (!episodeToken(video)) return null;
        if (confirmedMedia?.epoch !== epoch) {
          confirmedMedia = { video, src: video.currentSrc, srcObject: video.srcObject, generation: generation.get(video), epoch };
        }
        return identity;
      },
      clock: markerClock,
      nativeIntroScope: (control) => {
        const video = currentVideo();
        return video && vilosPlayerRoot(video).contains(control) ? { key: token, video } : null;
      },
      seek: (video, time) => {
        const currentEpoch = epoch;
        const stillCurrent = () => currentEpoch === epoch && !!boundToken(video) && !markerClock(video).ad;
        if (!stillCurrent()) return false;
        return seek(video, time, true, stillCurrent);
      },
      knownSegments: (video) => boundToken(video) ? segments : [],
      next: async (episode, video, stillCurrent = () => true, onRequest) => {
        const currentEpoch = epoch;
        const current = () => currentEpoch === epoch && episode.episodeId === boundToken(video) && stillCurrent();
        if (!current()) return false;
        const request = crypto.randomUUID();
        const nextEpisodeId = await new Promise((resolve) => {
          const timeout = setTimeout(() => done(null), 6500);
          const done = (result) => {
            clearTimeout(timeout);
            requests.delete(request);
            resolve(result);
          };
          requests.set(request, done);
          send('next-request', { request, episodeId: token });
        });
        return !!nextEpisodeId && clickVerifiedNext(video, nextEpisodeId, current, true, onRequest);
      },
    };
    MS.registerService({
      service: 'crunchyroll', markers,
      playerControls: { ...playerControls, isPlayer: isVilosPlayer,
        acceptVideo: (video) => video === activeVideo(vilosPlayerRoot) && !!episodeToken(video) },
      playbackClock: (video) => boundToken(video) ? markerClock(video) : null,
      nextButtons: VILOS_NEXT,
      manualNextScope: (video) => boundToken(video) ? { root: vilosPlayerRoot(video) } : null,
      seek: (video, time) => {
        const stillCurrent = currentProgram(video);
        return stillCurrent() && seek(video, time, false, stillCurrent);
      },
      segmentAt: (time, video) => boundToken(video) && segmentAt(segments, time, video.duration),
    });
    const readControls = () => {
      const video = currentVideo();
      return video ? nativeSkipControls(video, vilosPlayerRoot(video)).filter(({ type }) => !done.has(type)) : [];
    };
    MS.watchButtons('crunchyroll', readControls);
    MS.ready.then(() => setInterval(() => {
      const video = currentVideo();
      if (video) skipTimedSegment(video, segments.filter(({ end }) => end <= video.duration), done, currentProgram(video));
    }, 500));
    send('identity-request');
  };

  // Vilos bezieht die Folgenkennung vom eigenen Watch-Tab, da im Frame keine Watch-URL steht.
  if (location.origin === VILOS_ORIGIN) {
    if (isVilosPlayer()) watchFrame();
    return;
  }

  const ownFrames = () => Array.from(document.querySelectorAll(`iframe[src^="${VILOS_ORIGIN}${VILOS_PATH}"]`))
    .filter((frame) => new URL(frame.src).pathname === VILOS_PATH && frame.contentWindow);
  const visibleFrames = (frames = ownFrames()) => {
    const { contains, rect, fullscreenRoot } = MS.playerGeometry;
    const fullscreen = fullscreenRoot();
    return frames.filter((frame) => (!fullscreen || contains(fullscreen, frame)) && rect(frame));
  };
  const activeDirectVideo = () => isPlayer() && !visibleFrames().length ? activeVideo(directPlayerRoot) : null;
  const mediaGeneration = new WeakMap();
  let directMedia = null;
  document.addEventListener('loadedmetadata', ({ target }) => {
    if (target instanceof HTMLVideoElement) mediaGeneration.set(target, (mediaGeneration.get(target) || 0) + 1);
  }, true);
  const directEpisode = (video) => {
    const id = watchId();
    if (!id || !video || video !== activeDirectVideo()) return null;
    const { currentSrc, srcObject } = video;
    const generation = mediaGeneration.get(video);
    const sameMedia = directMedia?.video === video && directMedia.currentSrc === currentSrc &&
      directMedia.srcObject === srcObject && directMedia.generation === generation;
    if (sameMedia) return directMedia.id === id ? id : null;
    if (markerClock(video).ad) return null;
    directMedia = { video, currentSrc, srcObject, generation, id };
    return id;
  };
  let latestContext = { episodeId: undefined, identity: null };
  let readingIdentity = false;
  const postContext = (frames) => {
    const visible = visibleFrames(frames);
    for (const frame of frames) {
      const active = visible.length === 1 && visible[0] === frame;
      frame.contentWindow.postMessage({ source: FRAME, kind: 'identity', ...latestContext, active }, VILOS_ORIGIN);
    }
  };
  const updateContext = async () => {
    const frames = ownFrames();
    if (!frames.length) return;
    const episodeId = watchId();
    if (latestContext.episodeId !== episodeId) latestContext = { episodeId, identity: null };
    else if (latestContext.identity) latestContext.identity = withNextHint(latestContext.identity);
    postContext(frames);
    if (!episodeId || latestContext.identity || readingIdentity) return;
    readingIdentity = true;
    try {
      const identity = await identify();
      if (latestContext.episodeId !== episodeId || watchId() !== episodeId || !identity) return;
      latestContext = { episodeId, identity };
      postContext(ownFrames());
    } finally { readingIdentity = false; }
  };

  window.addEventListener('message', async ({ origin, source, data }) => {
    if (origin !== VILOS_ORIGIN || data?.source !== FRAME || !ownFrames().some((frame) => frame.contentWindow === source)) return;
    if (data.kind === 'identity-request') { void updateContext(); return; }
    if (typeof data.episodeId !== 'string' || data.episodeId !== watchId() || typeof data.request !== 'string') return;
    if (data.kind === 'next-request') {
      const active = () => {
        const frames = visibleFrames();
        return frames.length === 1 && frames[0].contentWindow === source;
      };
      if (!active()) return;
      const episodeId = data.episodeId;
      const identity = latestContext.episodeId === episodeId && latestContext.identity || await identify();
      const target = identity && await locateNext(identity);
      if (episodeId !== watchId() || !active()) return;
      source.postMessage({ source: FRAME, kind: 'next-result', request: data.request, episodeId,
        nextEpisodeId: target?.nextEpisodeId || null }, VILOS_ORIGIN);
    }
  });
  setInterval(updateContext, 750);

  // 1) Crunchyrolls eigener Skip-Button (wird nur bei manchen Folgen eingeblendet).
  MS.watchButtons('crunchyroll', () => {
    const video = activeDirectVideo();
    return directEpisode(video) ? nativeSkipControls(video, directPlayerRoot(video)) : [];
  });

  // 2) Zeitmarken aus Crunchyrolls skip-events-JSON – greift auch, wenn kein Button erscheint.
  let episodeId = null;
  let segments = [];
  let done = new Set();

  const tick = () => {
    const id = watchId();
    if (id !== episodeId) {
      episodeId = id;
      segments = [];
      done = new Set();
      if (id) readSegments(id).then((result) => { if (episodeId === id) segments = result; });
    }
    if (!segments.length) return;

    const video = activeDirectVideo();
    const current = () => directEpisode(video) === id;
    if (current()) skipTimedSegment(video, segments, done, current);
  };

  // Folgenwechsel ohne Adressänderung (z. B. per Autoplay): erneut überspringen erlauben.
  MS.onEpisodeChange(() => done.clear());

  MS.ready.then(() => setInterval(tick, 500));

  MS.registerService({
    service: 'crunchyroll',
    markers: {
      timeline,
      episodeToken: directEpisode,
      identify,
      clock: markerClock,
      seek: markerSeek,
      nativeIntroScope: (control) => {
        const video = activeDirectVideo();
        const key = directEpisode(video);
        return key && directPlayerRoot(video).contains(control) ? { key, video } : null;
      },
      knownSegments: () => watchId() === episodeId ? segments : [],
      next: async (identity, video, stillCurrent = () => true, onRequest) => {
        const current = () => identity.episodeId === directEpisode(video) && stillCurrent();
        if (!current()) return false;
        const target = await locateNext(identity, video);
        return !!target && clickVerifiedNext(video, target.nextEpisodeId, current, false, onRequest);
      },
    },
    playerControls: { ...playerControls, isPlayer, acceptVideo: (video) => !!directEpisode(video) },
    nextButtons: NATIVE_NEXT,
    manualNextScope: (video) => ({ root: directPlayerRoot(video), nextLink: () => manualNextLink(video) }),
    seek: (video, time) => {
      const id = directEpisode(video);
      const current = () => !!id && directEpisode(video) === id && !markerClock(video).ad;
      return current() && seek(video, time, false, current);
    },
    relayMediaKey: (key, rawAction) => {
      const episodeId = watchId();
      const frames = visibleFrames();
      if (!episodeId || frames.length !== 1) return false;
      frames[0].contentWindow.postMessage({ source: FRAME, kind: 'media-key', episodeId, key, rawAction }, VILOS_ORIGIN);
      return true;
    },
    // Für die Taste "Abschnitt überspringen": Zeitmarke des laufenden Segments.
    segmentAt: (time, video) => directEpisode(video) === episodeId && segmentAt(segments, time, video.duration),
  });
})();

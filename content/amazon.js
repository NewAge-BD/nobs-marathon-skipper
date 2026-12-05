(() => {
  const MS = globalThis.MarathonSkipper;

  const SKIP_TEXT = /überspringen|skip|passer|saltar|salta|ignorar/i;
  const AD_TEXT = /(?:^|[^\p{L}\p{N}])(?:ads?|advertisements?|werbung|anzeigen?|publicité|anuncios?|pubblicità)(?=$|[^\p{L}\p{N}])/iu;
  const SKIP_BUTTON = 'button, [role="button"], a[href="#"]';
  const NATIVE_SKIP_CONTROL = '.atvwebplayersdk-skipelement-button, [class*="skipelement"]';
  const NEXT_UP_CONTROL = '.atvwebplayersdk-nextupcard-button, [class*="nextupcard-button"]';

  const PLAYER_ROOT = '.atvwebplayersdk-player-container';
  const MODERN_PLAYER_ROOT = '#dv-web-player, .dv-player-fullscreen';
  const PLAYER_ROOTS = `${MODERN_PLAYER_ROOT}, ${PLAYER_ROOT}`;

  const TIMELINE = [
    '.atvwebplayersdk-seekbar-range',
    `:is(${MODERN_PLAYER_ROOT}) input[type="range"]:is([aria-label="Seek" i], [aria-label="Spulen" i], [aria-label="Wiedergabeposition" i])`,
    '.atvwebplayersdk-seekbar-container[role="slider"], .atvwebplayersdk-seekbar-container :is([role="slider"], input[type="range"])',
  ].join(', ');
  const EPISODE_LABEL = /\b(?:s(?:taffel|eason|aison|tagione)?|t(?:emporada)?)\s*(\d+)\s*[:.,-]?\s*(?:e(?:pisode|pisodio)?|f(?:olge)?|o(?:dcinek)?|é(?:pisode)?)\s*(\d+)/i;
  const EPISODE_LABELS = new RegExp(EPISODE_LABEL.source, 'gi');
  const NEXT_EPISODE_TEXT = /^(?:next episode|nächste folge|épisode suivant|siguiente episodio|prossimo episodio|próximo episódio)(?=$|\s*[:–-])/i;
  const NEXT_EPISODE_BUTTON = '#atvwebplayersdk-next-episode-button';
  const NEXT_BUTTONS = [
    NEXT_EPISODE_BUTTON,
    '.atvwebplayersdk-nextupcard-button',
    '[class*="nextupcard-button"]',
    '.atvwebplayersdk-nexttitle-button',
    '[class*="nexttitle-button"]',
  ];
  const AD_SELECTOR = '.atvwebplayersdk-ad-timer-countdown, .atvwebplayersdk-ad-timer-remaining-time, [data-testid="ad-countdown"]';
  const DATA_SCRIPT = '#dv-web-page-hydration-data';
  const catalogues = new Map();
  let inlineData;

  const providerId = (value) => /^(?:[A-Z0-9]{10,32}|amzn1\.dv\.gti\.[a-f0-9-]{36})$/i.test(String(value ?? ''))
    ? String(value)
    : null;
  const detailId = (pathname) => providerId(pathname.match(/\/detail\/([^/]+)(?:\/|$)/)?.[1]);
  const detailUrl = (value) => {
    if (typeof value !== 'string') return null;
    try {
      const url = new URL(value, location.origin);
      if (url.origin !== location.origin || !detailId(url.pathname)) return null;
      url.search = '';
      url.hash = '';
      return url;
    } catch {
      return null;
    }
  };

  const parseHydration = (source) => {
    try {
      const init = JSON.parse(source)?.init;
      if (!init?.preparations?.body) return null;
      return {
        body: init.preparations.body,
        routeId: typeof init.path === 'string' ? detailId(init.path) : null,
      };
    } catch {
      return null;
    }
  };

  const readCatalogue = (hydration, routeId) => {
    const above = hydration?.body?.atf?.state;
    const below = hydration?.body?.btf?.state;
    const seasonId = providerId(above?.pageTitleId);
    const season = above?.self?.[seasonId];
    const seasonNumber = Number(season?.sequenceNumber);
    if (!seasonId || season?.titleType !== 'season' || !Number.isInteger(seasonNumber) || seasonNumber < 1) return null;
    const seasons = above.seasons?.[seasonId] ?? [];
    if (!Array.isArray(seasons)) return null;
    const first = seasons.filter((row) => Number(row?.sequenceNumber) === 1 && providerId(row.seasonId));
    // Bei einer Serie mit nur einer Staffel fehlt der Staffelwähler.
    const seriesId = first.length === 1 ? first[0].seasonId :
      seasons.length === 0 && seasonNumber === 1 ? seasonId : null;
    if (!seriesId) return null;

    const rows = { ...above.self, ...below?.self };
    const episodeIds = below?.episodeList?.cardTitleIds ?? above.episodeList?.cardTitleIds;
    if (!Array.isArray(episodeIds)) return null;
    const episodeRows = [...new Set(episodeIds.filter(providerId))].map((id) => rows[id]).filter(Boolean);
    const belongsToRoute = !!routeId && (hydration.routeId === routeId || [season, ...episodeRows].some((row) =>
      [providerId(row.compactGTI), providerId(row.gti), detailId(detailUrl(row.link)?.pathname || '')].includes(routeId)));
    if (!belongsToRoute) return null;

    const episodes = episodeRows.flatMap((row) => {
      const number = Number(row.sequenceNumber);
      const episodeId = providerId(row.gti || row.compactGTI);
      if (row.titleType !== 'episode' || !episodeId || !Number.isInteger(number) || number < 1) return [];
      const linkId = detailId(detailUrl(row.link)?.pathname || '');
      const aliases = new Set([episodeId, providerId(row.compactGTI), linkId].filter(Boolean).map((id) => id.toLowerCase()));
      return [{ number, episodeId, aliases }];
    });
    const nextSeason = seasons.find((row) => Number(row?.sequenceNumber) === seasonNumber + 1);
    return { seriesId, seasonId, seasonNumber, episodes, nextSeasonUrl: detailUrl(nextSeason?.seasonLink) };
  };

  const getCatalogue = (url, includeInline = true) => {
    const id = detailId(url.pathname);
    if (includeInline) {
      const source = document.querySelector(DATA_SCRIPT)?.textContent;
      if (source !== inlineData?.source) inlineData = { source, hydration: parseHydration(source) };
      const inline = readCatalogue(inlineData?.hydration, id);
      if (inline) return inline;
    }
    const key = url.href;
    const cached = catalogues.get(key);
    if (cached) return cached;
    const request = fetch(url.href, { credentials: 'omit' })
      .then(async (response) => {
        if (!response.ok || !detailUrl(response.url)) return null;
        const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
        return readCatalogue(parseHydration(doc.querySelector(DATA_SCRIPT)?.textContent), id);
      })
      .catch(() => null);
    catalogues.set(key, request);
    request.then((result) => {
      if (!result) setTimeout(() => catalogues.delete(key), 30000);
    });
    return request;
  };

  const markerScope = (node) => node?.closest(MODERN_PLAYER_ROOT) || node?.closest(PLAYER_ROOT);
  const controlsIn = (root, selector) => [...root.querySelectorAll(selector)].filter((element) => markerScope(element) === root);
  const markerAd = (root) => controlsIn(root, AD_SELECTOR).some(MS.playerGeometry.rect);

  const activePrimeVideo = () => {
    const fullscreen = document.fullscreenElement;
    const candidates = [...document.querySelectorAll('video')].flatMap((video) => {
      const root = markerScope(video);
      if (!root || !video.readyState || (fullscreen && !fullscreen.contains(video))) return [];
      const box = MS.playerGeometry.rect(video);
      if (!box) return [];
      const left = Math.max(0, box.left);
      const right = Math.min(innerWidth, box.right);
      const top = Math.max(0, box.top);
      const bottom = Math.min(innerHeight, box.bottom);
      const hit = MS.playerGeometry.hit((left + right) / 2, (top + bottom) / 2);
      return [{ video, exposed: hit === video, foreground: root.contains(hit), area: (right - left) * (bottom - top) }];
    });
    candidates.sort((a, b) => Number(b.foreground) - Number(a.foreground) || b.area - a.area ||
      Number(b.exposed) - Number(a.exposed) || Number(a.video.paused) - Number(b.video.paused));
    const [active, other] = candidates;
    if (other && other.foreground === active.foreground && active.area === other.area && active.exposed === other.exposed &&
        active.video.paused === other.video.paused) return null;
    return active?.video ?? null;
  };

  const markerMedia = new WeakMap();
  const markerPlaybackByVideo = new WeakMap();
  const markerOwnerByRoot = new WeakMap();
  const episodeByVideo = new WeakMap();
  const nativeForwardSeeks = new WeakMap();
  let markerRevision = 0;
  for (const type of ['emptied', 'loadedmetadata']) {
    document.addEventListener(type, ({ target }) => {
      if (target.tagName === 'VIDEO') markerMedia.set(target, ++markerRevision);
    }, true);
  }

  const markerPlayback = (video) => {
    const root = markerScope(video);
    const url = detailUrl(location.href);
    if (!root || !url || !video.isConnected || !video.readyState || !video.currentSrc) return null;
    const { currentTime: time, currentSrc: source, srcObject, duration } = video;
    if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(time)) return null;

    const generation = markerMedia.get(video) || 0;
    const prior = markerPlaybackByVideo.get(video);
    const sameContext = prior?.root === root && prior.url.href === url.href && prior.source === source &&
      prior.srcObject === srcObject && prior.generation === generation;
    const sameMedia = sameContext && prior.duration === duration;
    const now = performance.now();
    const maximumStep = (now - (prior?.at ?? now)) / 1000 * Math.max(1, video.playbackRate) + 1.5;
    if (markerAd(root)) {
      nativeForwardSeeks.delete(video);
      if (!sameMedia || prior.suspended) return null;
      prior.at = now;
      return { ...prior, ad: true };
    }

    const nodes = controlsIn(root, '.atvwebplayersdk-subtitle-text, .atvwebplayersdk-episode-info')
      .filter((node) => node.textContent?.trim());
    if (!nodes.length) {
      // Prime removes the episode header with the controls. Reuse it only while the same program clock continues.
      if (!sameMedia) {
        nativeForwardSeeks.delete(video);
        if (prior) prior.suspended = true;
        return null;
      }
      if (prior.suspended || markerOwnerByRoot.get(root) !== prior.token) return null;
      const step = time - prior.time;
      if (step < -1.5 || step > maximumStep) {
        const native = nativeForwardSeeks.get(video);
        nativeForwardSeeks.delete(video);
        if (step < 0 || native?.token !== prior.token || now > native.until || time <= native.start) {
          prior.suspended = true;
          return null;
        }
      }
      prior.time = time;
      prior.at = now;
      return prior;
    }

    const labels = nodes.flatMap((node) => {
      const label = EPISODE_LABEL.exec(node.textContent);
      return label ? [{ node, season: Number(label[1]), episode: Number(label[2]) }] : [];
    });
    const { season, episode } = labels[0] || {};
    if (!(season > 0 && episode > 0) || !labels.every((label) => label.season === season && label.episode === episode)) {
      if (prior) prior.suspended = true;
      return null;
    }

    const sameEpisode = prior?.season === season && prior.episode === episode;
    if (!sameMedia || !sameEpisode || time - prior.time > maximumStep) nativeForwardSeeks.delete(video);
    if (prior && !sameContext && sameEpisode && labels.every(({ node }) => prior.nodes.includes(node))) return null;
    const token = sameMedia && sameEpisode && !prior.suspended ? prior.token : `${++markerRevision}`;
    const active = { url, root, source, srcObject, duration, generation, nodes: labels.map(({ node }) => node), season, episode, token, time, at: now };
    markerPlaybackByVideo.set(video, active);
    return active;
  };

  const uniqueEpisode = (catalogue, number) => {
    const matches = catalogue.episodes.filter((episode) => episode.number === number);
    return matches.length === 1 ? matches[0] : null;
  };

  const markedEpisode = async (video) => {
    const active = markerPlayback(video);
    if (!active || active.ad) return null;
    // Only the media selected by the marker controller can keep its identity once the header hides.
    markerOwnerByRoot.set(active.root, active.token);
    const catalogue = await getCatalogue(active.url);
    const current = markerPlayback(video);
    if (!current || current.ad || current.token !== active.token || catalogue?.seasonNumber !== active.season) return null;
    const entry = uniqueEpisode(catalogue, active.episode);
    if (!entry) return null;
    const next = uniqueEpisode(catalogue, active.episode + 1);
    const marked = {
      active, catalogue, next,
      identity: {
        seriesId: catalogue.seriesId, seasonId: catalogue.seasonId, episodeId: entry.episodeId,
        ...(next && next.episodeId !== entry.episodeId ? { nextEpisodeId: next.episodeId } : {}),
      },
    };
    episodeByVideo.set(video, marked);
    return marked;
  };

  const matchesNextEpisode = (target, node, nextEpisode, nextSeason, requireEvidence = false) => {
    const card = node.closest('.atvwebplayersdk-nextupcard-wrapper, .atvwebplayersdk-nextupcard-container');
    const candidates = [...new Set([target, node, card].filter(Boolean))];
    const ids = candidates.map((control) => control.getAttribute('data-next-episode-id')).filter(Boolean);
    const link = target.closest('a[href]') || node.closest('a[href]');
    if (link) {
      const destination = link.getAttribute('target')?.trim().toLowerCase();
      if ((destination && destination !== '_self') || link.hasAttribute('download')) return false;
      if (link.getAttribute('href') !== '#') ids.push(detailId(detailUrl(link.getAttribute('href'))?.pathname || ''));
    }
    if (ids.some((id) => !nextEpisode.aliases.has(id?.toLowerCase()))) return false;

    const descriptions = candidates.flatMap((control) => [control.getAttribute('aria-label'), control.textContent])
      .filter(Boolean).map((label) => label.trim());
    const coordinates = descriptions.flatMap((label) => [...label.matchAll(EPISODE_LABELS)]);
    if (coordinates.some((label) => Number(label[1]) !== nextSeason || Number(label[2]) !== nextEpisode.number)) return false;
    // A Next Up card can also promote another title. Check its destination or episode before clicking it.
    const dedicated = target.matches(NEXT_EPISODE_BUTTON) || node.matches(NEXT_EPISODE_BUTTON);
    const named = !target.closest(NEXT_UP_CONTROL) && descriptions.some((label) => NEXT_EPISODE_TEXT.test(label));
    return !!(ids.length || coordinates.length || (!requireEvidence && (dedicated || named)));
  };

  // The modern player can attach its toolbar in response to Tab on its own container.
  const wakeModernControls = (_video, root) => {
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', keyCode: 9 }));
  };

  const nextMarkedEpisode = async (identity, video, stillCurrent = () => true, onRequest) => {
    const marked = await markedEpisode(video);
    if (!marked || marked.identity.seriesId !== identity.seriesId || marked.identity.episodeId !== identity.episodeId) return false;
    const { active, catalogue } = marked;
    let next = marked.next;
    let nextSeason = catalogue.seasonNumber;
    if (!next && catalogue.nextSeasonUrl && catalogue.episodes.every((episode) => episode.number <= active.episode)) {
      const following = await getCatalogue(catalogue.nextSeasonUrl, false);
      if (following?.seriesId === catalogue.seriesId && following.seasonNumber === nextSeason + 1) {
        next = uniqueEpisode(following, 1);
        nextSeason = following.seasonNumber;
      }
    }
    if (!next || next.episodeId === identity.episodeId ||
        (identity.nextEpisodeId && identity.nextEpisodeId !== next.episodeId)) return false;
    return MS.clickNativeNext(video, {
      selectors: NEXT_BUTTONS,
      root: active.root,
      wake: active.root.matches(MODERN_PLAYER_ROOT) ? wakeModernControls : undefined,
      beforeClick: () => onRequest?.(next.episodeId),
      stillCurrent: () => {
        const current = markerPlayback(video);
        return !!current && !current.ad && current.token === active.token && stillCurrent();
      },
      accept: (target, node) => matchesNextEpisode(target, node, next, nextSeason),
    });
  };

  const ownsSkipControl = (video, control) => {
    const root = markerScope(video);
    return !!root && !!control?.isConnected && markerScope(control) === root && video === activePrimeVideo();
  };
  const noteNativeSkip = (video, type, clock, control) => {
    if (!ownsSkipControl(video, control) || (type === 'credits' && !control.closest(NATIVE_SKIP_CONTROL))) return;
    const active = markerPlayback(video);
    if (!active || active.ad || !Number.isFinite(clock?.time)) return;
    // Let an observed native seek advance the same program while its HUD is absent.
    nativeForwardSeeks.set(video, { token: active.token, start: clock.time, until: performance.now() + 1800 });
  };

  const seekPrime = (video, time) => {
    const root = markerScope(video);
    if (!root || video !== activePrimeVideo() || markerAd(root) || !Number.isFinite(video.duration) ||
        !Number.isFinite(time) || time < 0 || time >= video.duration) return false;
    const active = markerPlayback(video);
    MS.seekVideo(video, time);
    if (active) {
      active.time = video.currentTime;
      active.at = performance.now();
    }
    return true;
  };

  const forward = (video, apply) => {
    const root = markerScope(video);
    if (!root || video !== activePrimeVideo() || markerAd(root) || !Number.isFinite(video.duration)) return false;
    const target = Math.min(video.currentTime + 90, video.duration - 1);
    return target > video.currentTime && (!apply || seekPrime(video, target));
  };

  MS.watchButtons('prime', () => {
    const video = activePrimeVideo();
    const root = markerScope(video);
    if (!root || markerAd(root)) return [];
    const visibleControl = (el) => MS.playerGeometry.rect(el) && !el.closest(':disabled, [disabled], [aria-disabled="true" i], [inert]');
    const skips = controlsIn(root, `${NATIVE_SKIP_CONTROL}, ${SKIP_BUTTON}`).flatMap((node) => {
      const el = node.matches(SKIP_BUTTON) ? node : node.querySelector(SKIP_BUTTON) || node;
      if (!visibleControl(el) || el.closest(NEXT_UP_CONTROL)) return [];
      const labels = [el.getAttribute('aria-label'), node.getAttribute('aria-label'), el.textContent, node.textContent]
        .map((label) => label?.trim()).filter(Boolean);
      if (labels.some((label) => AD_TEXT.test(label))) return [];
      const types = new Set(labels.filter((label) => node.matches(NATIVE_SKIP_CONTROL) ||
        (label.length <= 80 && SKIP_TEXT.test(label))).map(MS.classify).filter(Boolean));
      return types.size === 1 ? [{ el, video, type: [...types][0] }] : [];
    });
    const episode = episodeByVideo.get(video);
    if (episode?.next && episode.active.token === markerPlayback(video)?.token) {
      for (const node of controlsIn(root, NEXT_UP_CONTROL)) {
        const el = node.matches(SKIP_BUTTON) ? node : node.querySelector(SKIP_BUTTON) || node;
        if (visibleControl(el) && matchesNextEpisode(el, node, episode.next, episode.catalogue.seasonNumber, true)) {
          skips.push({ el, video, type: 'credits' });
        }
      }
    }
    return skips;
  });

  MS.registerService({
    service: 'prime',
    seek: seekPrime,
    markers: {
      timeline: TIMELINE,
      identify: async (video) => (await markedEpisode(video))?.identity ?? null,
      episodeToken: (video) => video && video === activePrimeVideo() ? markerPlayback(video)?.token ?? null : null,
      nativeIntroScope: (control) => {
        const video = activePrimeVideo();
        const playback = video && markerPlayback(video);
        return playback && !playback.ad && ownsSkipControl(video, control)
          ? { key: playback.token, video }
          : null;
      },
      ownsSkipControl,
      noteNativeSkip,
      clock: (video) => {
        const scope = markerScope(video);
        if (!scope) return null;
        return { time: video.currentTime, duration: video.duration, ad: markerAd(scope) };
      },
      seek: (video, time) => !!markerPlayback(video) && seekPrime(video, time),
      next: nextMarkedEpisode,
    },
    playerControls: {
      isPlayer: () => !!activePrimeVideo(),
      acceptVideo: (video) => video === activePrimeVideo(),
      root: PLAYER_ROOTS,
      forward,
      playPause: [
        '.atvwebplayersdk-playpause-button',
        `:is(${PLAYER_ROOTS}) button:is([aria-label="Play" i], [aria-label="Pause" i], [aria-label="Abspielen" i], [aria-label="Wiedergabe" i])`,
      ].join(', '),
      toolbar: [
        '.atvwebplayersdk-bottompanel-container, .atvwebplayersdk-player-controls, .atvwebplayersdk-seekbar-container',
        TIMELINE,
      ].join(', '),
    },
    nextButtons: NEXT_BUTTONS,
    manualNextScope: (video) => {
      const root = markerScope(video);
      if (!root || video !== activePrimeVideo() || markerAd(root)) return null;
      return {
        root,
        wake: root.matches(MODERN_PLAYER_ROOT) ? wakeModernControls : undefined,
        accept: (target, node) => {
          if (!ownsSkipControl(video, target)) return false;
          const episode = episodeByVideo.get(video);
          if (episode?.next && episode.active.token === markerPlayback(video)?.token) {
            return matchesNextEpisode(target, node, episode.next, episode.catalogue.seasonNumber);
          }
          return node.matches(NEXT_EPISODE_BUTTON) || target.matches(NEXT_EPISODE_BUTTON);
        },
      };
    },
  });
})();

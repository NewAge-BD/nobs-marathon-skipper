// Die Netflix-Sitzung wird dem Video zugeordnet, das die Playeraktion angefordert hat.
(() => {
  const requestType = 'marathon-skipper:netflix-markers';
  const replyType = 'marathon-skipper:netflix-markers-result';
  const nextResultType = 'marathon-skipper:netflix-next-result';
  const adSelector = '[data-uia="ads-info-text"], [data-uia="ad-countdown"], [data-uia="pause-ad"], .ad-countdown';
  const cache = new Map();
  const idOf = (value) => /^\d{1,12}$/.test(String(value ?? '')) ? String(value) : null;
  const sequenceOf = (value) => {
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? number : null;
  };
  const playerRoot = (node) => node.closest('[data-uia="player"]') || node.closest('.watch-video');

  const isSoleVisibleVideo = (video, container, root) => {
    const candidates = [...container.querySelectorAll('video')].filter((candidate) =>
      playerRoot(candidate) === root && candidate.readyState > 0 &&
      candidate.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      candidate.getClientRects().length);
    return candidates.length === 1 && candidates[0] === video;
  };

  const readPlayback = (video) => {
    const root = playerRoot(video);
    const routeEpisodeId = location.pathname.match(/^\/watch\/(\d{1,12})(?:\/|$)/)?.[1];
    if (!video.isConnected || !root || !routeEpisodeId) return null;

    const api = window.netflix?.appContext?.state?.playerApp?.getAPI?.()?.videoPlayer;
    const sessions = (api?.getAllPlayerSessionIds?.() || []).slice(0, 16)
      .map((id) => api.getVideoPlayerBySessionId(id))
      .filter((session) => idOf(session?.getMovieId?.()) && session.isReady?.() !== false)
      .map((session) => ({ session, element: session.getElement?.() }));
    let bound = sessions.filter(({ element }) => element === video);
    if (!bound.length) bound = sessions.filter(({ element }) => element instanceof Element &&
      element.contains(video) && isSoleVisibleVideo(video, element, root));
    if (!bound.length && sessions.length === 1 && !sessions[0].element && isSoleVisibleVideo(video, root, root) &&
        idOf(sessions[0].session.getMovieId()) === routeEpisodeId) {
      bound = sessions;
    }
    if (bound.length !== 1) return null;

    const { session } = bound[0];
    const episodeId = idOf(session.getMovieId());
    const timeMs = session.getCurrentTime?.();
    const durationMs = session.getDuration?.();
    const time = Number.isFinite(timeMs) ? timeMs / 1000 : video.currentTime;
    const duration = Number.isFinite(durationMs) && durationMs > 0 ? durationMs / 1000 : video.duration;
    const ad = [...root.querySelectorAll(adSelector)].some((node) =>
      node.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
    if (!Number.isFinite(time) || time < 0 || !Number.isFinite(duration) || duration <= 0) return null;
    return { session, episodeId, time, duration, ad };
  };

  const parseIdentity = (data, episodeId) => {
    const show = data?.video;
    const seriesId = idOf(show?.id);
    if (show?.type !== 'show' || !seriesId || seriesId === episodeId ||
        idOf(show.currentEpisode) !== episodeId || !Array.isArray(show.seasons)) return null;

    const episodes = [...show.seasons].sort((a, b) => a.seq - b.seq).flatMap((season) => {
      const seasonId = idOf(season.id ?? season.seq);
      if (!seasonId || !Array.isArray(season.episodes)) return [];
      const seasonSequence = sequenceOf(season.seq);
      return [...season.episodes].sort((a, b) => a.seq - b.seq)
        .map((episode) => ({ seasonId, seasonSequence, episodeId: idOf(episode.id), sequence: sequenceOf(episode.seq) }))
        .filter((episode) => episode.episodeId && episode.episodeId !== seriesId);
    });
    const index = episodes.findIndex((episode) => episode.episodeId === episodeId);
    if (index < 0 || episodes.findLastIndex((episode) => episode.episodeId === episodeId) !== index) return null;
    const current = episodes[index];
    const next = episodes[index + 1];
    const nextEpisodeId = next?.episodeId;
    const uniqueNext = nextEpisodeId && episodes.findIndex((episode) => episode.episodeId === nextEpisodeId) === index + 1 &&
      episodes.findLastIndex((episode) => episode.episodeId === nextEpisodeId) === index + 1;
    const uniqueSequence = ({ seasonId, sequence }) => sequence !== null &&
      episodes.filter((episode) => episode.seasonId === seasonId && episode.sequence === sequence).length === 1;
    const adjacent = uniqueNext && uniqueSequence(current) && uniqueSequence(next) && (current.seasonId === next.seasonId
      ? next.sequence === current.sequence + 1
      : current.seasonSequence !== null && next.seasonSequence === current.seasonSequence + 1 && next.sequence === 1);
    return {
      seriesId, seasonId: current.seasonId, episodeId,
      ...(adjacent ? { nextEpisodeId } : {}),
    };
  };

  const fetchMetadata = async (episodeId) => {
    const build = window.netflix?.reactContext?.models?.serverDefs?.data?.BUILD_IDENTIFIER;
    const versions = ['/nq/website/memberapi/release'];
    if (typeof build === 'string' && /^[a-z0-9][a-z0-9_.-]{0,80}$/i.test(build)) {
      versions.push('/nq/website/memberapi/' + build, '/api/shakti/' + build);
    }
    const query = '/metadata?languages=en-US&movieid=' + episodeId;
    for (const version of new Set(versions)) {
      try {
        const response = await fetch(version + query, { credentials: 'same-origin', signal: AbortSignal.timeout(6000) });
        if (!response.ok) continue;
        const data = await response.json();
        const video = data?.video;
        if (video?.type === 'show' ? idOf(video.currentEpisode) === episodeId : idOf(video?.id) === episodeId) return data;
      } catch {
        // Wenn der CDN-Build umgestellt wurde, die nächste bekannte Route prüfen.
      }
    }
    throw new Error('Netflix-Metadaten nicht verfügbar');
  };

  const readIdentity = (episodeId) => {
    const cached = cache.get(episodeId);
    if (cached?.settled) return cached.identity;
    if (cached && (cached.pending || cached.retryAt > Date.now())) return null;
    const entry = { pending: true };
    cache.set(episodeId, entry);
    fetchMetadata(episodeId)
      .then((data) => {
        entry.identity = parseIdentity(data, episodeId);
        const nonSeries = ['movie', 'supplemental'].includes(data?.video?.type) && idOf(data.video.id) === episodeId;
        entry.settled = !!entry.identity || nonSeries;
        if (!entry.settled) entry.retryAt = Date.now() + 30000;
      })
      .catch(() => { entry.retryAt = Date.now() + 30000; })
      .finally(() => { entry.pending = false; });
    return null;
  };

  const readSegments = (session, duration) => {
    const codes = session.getTimeCodes?.();
    if (!Array.isArray(codes)) return [];
    // Netflix bezeichnet den überspringbaren Vorspann intern als "skip_credits".
    return codes.slice(0, 40).flatMap((code) => {
      if (code?.type !== 'skip_credits' || !Number.isFinite(code.startOffsetMs) ||
          !Number.isFinite(code.endOffsetMs)) return [];
      const start = code.startOffsetMs / 1000;
      const end = code.endOffsetMs / 1000;
      return start >= 0 && end > start && end <= duration ? [{ type: 'intro', start, end }] : [];
    });
  };

  window.addEventListener(requestType, (event) => {
    const video = event.composedPath()[0];
    if (!(video instanceof HTMLVideoElement)) return;
    let result = null;
    try {
      const request = JSON.parse(event.detail);
      const playback = readPlayback(video);
      if (playback) {
        const { session, episodeId, time, duration, ad } = playback;
        if (request.type === 'playback') {
          const metadata = cache.get(episodeId);
          result = { episodeId, time, duration, ad, markersUnavailable: !!metadata?.settled && !metadata.identity };
        } else if (request.type === 'identity' && !ad) {
          result = readIdentity(episodeId);
        } else if (request.type === 'segments' && !ad) {
          result = readSegments(session, duration);
        } else if (request.type === 'next' && !ad && request.episodeId === episodeId &&
            Number.isSafeInteger(request.requestId) && typeof session.playNextEpisode === 'function') {
          const nextEpisodeId = cache.get(episodeId)?.identity?.nextEpisodeId;
          if (nextEpisodeId && nextEpisodeId !== episodeId && nextEpisodeId === request.nextEpisodeId) {
            const finish = (started) => video.dispatchEvent(new CustomEvent(nextResultType, {
              detail: JSON.stringify({ requestId: request.requestId, started }),
            }));
            Promise.resolve(session.playNextEpisode()).then((accepted) => finish(accepted !== false), () => finish(false));
            result = true;
          }
        } else if (!ad && Number.isFinite(request.time) && request.time >= 0 && request.time < duration &&
            typeof session.seek === 'function' &&
            (request.type === 'manual-seek' || (request.type === 'seek' && readIdentity(episodeId)))) {
          session.seek(Math.round(request.time * 1000))?.catch?.(() => {});
          result = true;
        }
      }
    } catch {
      // Bei einem frühen oder wechselnden Player erst nach sicheren Angaben reagieren.
    }
    video.dispatchEvent(new CustomEvent(replyType, { detail: JSON.stringify(result) }));
  });
})();

// Öffentliche Disney+-Titelseiten ordnen Playback-IDs zu Serien und Staffeln zu.
(() => {
  const ORIGIN = 'https://www.disneyplus.com';
  const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  const BROWSE_PATH = /^\/[a-z]{2}-[a-z]{2}\/browse\/entity-([^/]+)\/?$/i;
  const catalogs = new Map();

  const episodeOf = (item) => item?._type === 'ImageCard' && UUID.test(item._id) ? item._id.toLowerCase() : null;
  const episodesOf = (list) => Array.isArray(list) ? list.map(episodeOf) : [];

  const parseCatalog = (html, seriesId) => {
    const data = html.match(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
    if (!data) return new Map();
    const pages = JSON.parse(data[1])?.props?.pageProps?.stitchDocument?.mainContent;
    const section = Array.isArray(pages) && pages.find((item) => item?._type === 'Episodes');
    if (!Array.isArray(section?.seasons)) return new Map();

    const bySeason = new Map();
    if (Array.isArray(section.seoSeasons)) {
      for (const season of section.seoSeasons) {
        if (UUID.test(season?.seasonId)) bySeason.set(season.seasonId, episodesOf(season.episodes));
      }
    }
    if (UUID.test(section.selectedSeasonId) && Array.isArray(section.episodes) && section.episodes.length) {
      bySeason.set(section.selectedSeasonId, episodesOf(section.episodes));
    }

    const result = new Map();
    for (const [seasonIndex, season] of section.seasons.entries()) {
      const current = bySeason.get(season?.id) || [];
      const nextSeason = bySeason.get(section.seasons[seasonIndex + 1]?.id);
      for (const [episodeIndex, episodeId] of current.entries()) {
        if (!episodeId) continue;
        const next = episodeIndex + 1 < current.length ? current[episodeIndex + 1] : nextSeason?.[0];
        const entry = { seriesId, seasonId: season.id, episodeId };
        if (next && next !== episodeId) entry.nextEpisodeId = next;
        result.set(episodeId, entry);
      }
    }
    return result;
  };

  const fetchEpisode = async (locale, playId) => {
    const cacheKey = `${locale}:${playId}`;
    if (catalogs.has(cacheKey)) return catalogs.get(cacheKey);
    const response = await fetch(`${ORIGIN}/${locale}/browse/entity-${playId}`, {
      credentials: 'omit', signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const target = new URL(response.url);
    const seriesId = target.pathname.match(BROWSE_PATH)?.[1];
    if (target.origin !== ORIGIN || !UUID.test(seriesId) || seriesId === playId) return null;
    const episodes = parseCatalog(await response.text(), seriesId);
    for (const [episodeId, identity] of episodes) catalogs.set(`${locale}:${episodeId}`, identity);
    // Ein paar typische Serien bleiben im Speicher. Keine Login-Daten und keine dauerhafte Ablage.
    while (catalogs.size > 2000) catalogs.delete(catalogs.keys().next().value);
    return episodes.get(playId) || null;
  };

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== 'disneyEpisodeIdentity') return false;
    const allowed = /^https:\/\/(?:www|apps)\.disneyplus\.com$/i.test(sender.origin || '');
    const { locale, playId } = message;
    if (!allowed || typeof locale !== 'string' || !/^[a-z]{2}-[a-z]{2}$/i.test(locale) ||
        typeof playId !== 'string' || !UUID.test(playId)) {
      sendResponse(null);
      return false;
    }
    hasPlayerDataConsent()
      .then((granted) => granted ? fetchEpisode(locale, playId) : null)
      .then(sendResponse, () => sendResponse(null));
    return true;
  });
})();

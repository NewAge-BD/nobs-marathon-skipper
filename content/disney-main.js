// Hives Inhaltszeit kann von der Zeit des HTML-Videos abweichen. MAIN hat Zugriff auf den Player.
(() => {
  const getPlayer = (event, video) => {
    const host = event.composedPath().find((node) => node?.localName === 'disney-web-player') ||
      document.querySelector('disney-web-player');
    if (host?.mediaElement && host.mediaElement !== video) return { player: null, hive: true };
    const players = [host?.mediaPlayer, document.querySelector('disney-web-player-ui')?.mediaPlayerApi];
    const player = players.find((candidate) => typeof candidate?.seek === 'function' && candidate.timeline?.info);
    return { player, hive: !!host || players.some(Boolean) || video.classList.contains('hive-video') };
  };

  const run = (action) => {
    try {
      action()?.catch?.(() => {});
      return true;
    } catch (error) {
      console.debug('[Marathon Skipper] Disney+ Playeraktion fehlgeschlagen:', error);
      return false;
    }
  };

  const contentClock = (player) => {
    const timeline = player?.timeline?.info;
    if (!Number.isFinite(timeline?.playheadPositionMs) || !Number.isFinite(timeline?.programDurationMs)) return null;
    const ad = timeline.isAd === true || player.interstitials?.isPlaying === true ||
      player.state?.interstitials?.isPlaying === true ||
      !!document.querySelector('[data-testid="ad-countdown"], .btm-media-player-ads-playing');
    return { time: timeline.playheadPositionMs / 1000, duration: timeline.programDurationMs / 1000, ad };
  };

  window.addEventListener('marathon-skipper:disney-forward', (event) => {
    const video = event.composedPath()[0];
    if (!(video instanceof HTMLVideoElement)) return;
    const { player } = getPlayer(event, video);
    const clock = contentClock(player);
    if (!clock) return;
    const target = Math.min(Math.round((clock.time + 90) * 1000), Math.floor(clock.duration * 1000 - 1000));
    const available = !clock.ad && target > clock.time * 1000;
    video.dispatchEvent(new CustomEvent('marathon-skipper:disney-forward-result', { detail: available }));
    if (available && event.detail === true) run(() => player.seek(target));
  });

  window.addEventListener('marathon-skipper:disney-marker', (event) => {
    const video = event.composedPath()[0];
    if (!(video instanceof HTMLVideoElement) || typeof event.detail !== 'string') return;
    const { player, hive } = getPlayer(event, video);
    if (!hive) return;
    const clock = contentClock(player);
    let result = null;
    if (event.detail === 'clock') result = clock;
    else if (event.detail === 'pause' && typeof player?.pause === 'function') result = run(() => player.pause());
    else if (clock && !clock.ad && event.detail.startsWith('seek:')) {
      const time = Number(event.detail.slice(5));
      if (Number.isFinite(time) && time >= 0 && time <= clock.duration) result = run(() => player.seek(Math.round(time * 1000)));
    }
    video.dispatchEvent(new CustomEvent('marathon-skipper:disney-marker-result', { detail: JSON.stringify(result) }));
  });
})();

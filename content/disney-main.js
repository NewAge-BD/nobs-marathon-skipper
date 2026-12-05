// Hives Inhaltszeit kann von der Zeit des HTML-Videos abweichen. MAIN hat Zugriff auf den Player.
(() => {
  const AD_SELECTOR = '[data-testid="ad-countdown"], .btm-media-player-ads-playing';
  const HOST = 'disney-web-player';
  const HUD = 'disney-web-player-ui';
  const LEGACY_ROOT = '.btm-media-player, [data-testid="disney-web-player-wrapper"]';

  function* scopedElements(root, selector) {
    if (root.matches?.(selector)) yield root;
    yield* root.querySelectorAll(selector);
    if (root.shadowRoot) yield* scopedElements(root.shadowRoot, selector);
    for (const element of root.querySelectorAll('*')) {
      if (element.shadowRoot) yield* scopedElements(element.shadowRoot, selector);
    }
  }

  const visible = (element) => element.checkVisibility({ opacityProperty: true, visibilityProperty: true });

  const ownedHudPlayer = (scope, video) => {
    const huds = [...scopedElements(scope, HUD)];
    if (huds.length !== 1) return null;
    const [hud] = huds;
    const { mediaPlayerApi } = hud;
    const media = hud.mediaElement || mediaPlayerApi?.mediaElement;
    return media instanceof HTMLMediaElement && media !== video ? null : mediaPlayerApi;
  };

  const playerState = (path, video) => {
    const host = path.find((node) => node.matches?.(HOST));
    const shellIndex = path.findIndex((node) => node.matches?.('dwp-player-everywhere'));
    const scope = shellIndex === -1
      ? path.find((node) => node.matches?.(LEGACY_ROOT)) || host
      : path.slice(shellIndex + 1).find((node) => node instanceof Element && node.localName !== 'slot');
    if (!(scope instanceof Element) || scope === document.body || scope === document.documentElement ||
        (host?.mediaElement && host.mediaElement !== video)) return null;

    if (host?.mediaElement !== video) {
      const shell = shellIndex === -1 ? scope : path[shellIndex];
      const media = [...scopedElements(host || shell, 'video')].filter((node) => node.readyState > 0 && visible(node));
      if (media.length !== 1 || media[0] !== video) return null;
    }

    const hostPlayer = host?.mediaPlayer;
    const player = hostPlayer?.timeline?.info && typeof hostPlayer.seek === 'function'
      ? hostPlayer
      : ownedHudPlayer(scope, video) || hostPlayer;
    const hive = !!player || shellIndex !== -1 || video.classList.contains('hive-video');
    const timeline = player?.timeline?.info;
    const ad = timeline?.isAd === true || player?.interstitials?.isPlaying === true ||
      player?.state?.interstitials?.isPlaying === true || [...scopedElements(scope, AD_SELECTOR)].some(visible);
    const time = hive ? timeline?.playheadPositionMs / 1000 : video.currentTime;
    const duration = hive ? timeline?.programDurationMs / 1000 : video.duration;
    const hasClock = Number.isFinite(time) && time >= 0 && Number.isFinite(duration) && duration > 0 && time <= duration + 1;
    const clock = hasClock ? { time, duration, ad } : ad ? { ad: true } : null;
    return { clock, player, hive };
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

  window.addEventListener('marathon-skipper:disney-marker', (event) => {
    const path = event.composedPath();
    const [video] = path;
    if (!(video instanceof HTMLVideoElement) || typeof event.detail !== 'string') return;
    const state = playerState(path, video);
    const { clock, player, hive } = state || {};
    let result = null;
    if (event.detail === 'clock') result = clock ?? null;
    else if (clock && !clock.ad) {
      if (event.detail === 'pause') result = run(() => typeof player?.pause === 'function' ? player.pause() : video.pause());
      else if (event.detail.startsWith('seek:')) {
        const time = Number(event.detail.slice(5));
        if (Number.isFinite(time) && time >= 0 && time <= clock.duration) {
          if (hive) result = typeof player?.seek === 'function' && run(() => player.seek(Math.round(time * 1000)));
          else result = run(() => { video.currentTime = time; });
        }
      }
    }
    video.dispatchEvent(new CustomEvent('marathon-skipper:disney-marker-result', { detail: JSON.stringify(result) }));
  });
})();

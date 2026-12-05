// Gemeinsame Logik für alle Dienste: Einstellungen, Button-Erkennung, Klicken, Hinweis-Einblendung,
// Kurzbefehl "Nächste Folge".
(() => {
  const MS = (globalThis.MarathonSkipper = {});

  let settings = { ...MS_DEFAULTS };
  const loadSettings = chrome.storage.local.get(MS_DEFAULTS).then((stored) => {
    settings = stored;
  });
  MS.ready = Promise.all([loadSettings, MS_I18N.start()]);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [key, { newValue }] of Object.entries(changes)) {
      if (key in MS_DEFAULTS) settings[key] = newValue ?? MS_DEFAULTS[key];
    }
  });

  const CR_ORIGIN = 'https://www.crunchyroll.com';
  const VILOS_ORIGIN = 'https://static.crunchyroll.com';
  const VILOS_PATH = '/vilos-v2/web/vilos/player.html';
  const DIAGNOSTIC_PROBE = 'msMarkerDiagnosticProbe';
  const diagnosticProbes = new Map();
  const isTop = window === window.top;
  const validProbeId = (requestId) => typeof requestId === 'string' && /^[a-f0-9-]{36}$/i.test(requestId);
  const crunchyEpisode = () => location.origin === CR_ORIGIN &&
    location.pathname.match(/^(?:\/[a-z-]+)?\/watch\/([a-z0-9]+)(?:\/|$)/i)?.[1];

  const visibleVilosFrame = () => Array.from(document.querySelectorAll(`iframe[src^="${VILOS_ORIGIN}${VILOS_PATH}"]`))
    .filter((frame) => new URL(frame.src).pathname === VILOS_PATH && frame.contentWindow &&
      (frame.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? MS.isVisible(frame)))
    .map((frame) => ({ frame, box: frame.getBoundingClientRect() }))
    .filter(({ box }) => box.right > 0 && box.bottom > 0 && box.left < innerWidth && box.top < innerHeight)
    .sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height)[0]?.frame;

  const reportDiagnostic = (requestId, { targetFrame, episodeId } = {}) => {
    const snapshot = MS.getMarkerDiagnostic?.();
    if (!snapshot) return;
    const probe = { url: location.href, context: MS.getMarkerDiagnosticContext?.(), targetFrame, episodeId };
    diagnosticProbes.set(requestId, probe);
    setTimeout(() => { if (diagnosticProbes.get(requestId) === probe) diagnosticProbes.delete(requestId); }, 1600);
    const { service, status, reason, lastAction } = snapshot;
    chrome.runtime.sendMessage({ type: 'msMarkerDiagnosticReport', requestId,
      diagnostic: { service, status, reason, lastAction },
      expectsVilos: !!targetFrame, vilosOwned: !isTop && !!episodeId,
    }).catch(() => {});
  };

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id || sender.tab || !validProbeId(message?.requestId)) return false;
    const { type, requestId } = message;
    if (type === DIAGNOSTIC_PROBE && isTop) {
      if (message.expectedUrl !== location.href) return false;
      const episodeId = crunchyEpisode();
      const frame = episodeId ? visibleVilosFrame() : null;
      const targetFrame = frame?.contentWindow;
      reportDiagnostic(requestId, { targetFrame });
      // Die Folgen-ID dient nur dem Abgleich zwischen seiteneigenen Player-Frames.
      targetFrame?.postMessage({ type: DIAGNOSTIC_PROBE, requestId, episodeId }, VILOS_ORIGIN);
      sendResponse(true);
    } else if (type === 'msMarkerDiagnosticConfirm') {
      const probe = diagnosticProbes.get(requestId);
      diagnosticProbes.delete(requestId);
      const current = probe?.url === location.href && probe.context === MS.getMarkerDiagnosticContext?.() && (isTop
        ? !probe.targetFrame || visibleVilosFrame()?.contentWindow === probe.targetFrame
        : MS.isVilosMarkerBound?.(probe.episodeId) === true);
      sendResponse(current);
    }
    return false;
  });

  if (!isTop && location.origin === VILOS_ORIGIN && location.pathname === VILOS_PATH) {
    window.addEventListener('message', ({ source, origin, data }) => {
      if (source !== window.parent || origin !== CR_ORIGIN || data?.type !== DIAGNOSTIC_PROBE ||
          !validProbeId(data.requestId) || typeof data.episodeId !== 'string' ||
          !/^[a-z0-9]{1,64}$/i.test(data.episodeId) || !MS.isVilosMarkerBound?.(data.episodeId)) return;
      reportDiagnostic(data.requestId, { episodeId: data.episodeId });
    });
  }

  // Debug-Protokoll: im Popup einschalten, Ausgabe in der Konsole des Streaming-Tabs (F12).
  MS.log = (...args) => {
    if (settings.debug) console.log('[Marathon Skipper]', ...args);
  };

  const describe = (el) =>
    `<${el.tagName.toLowerCase()} class="${el.className?.toString?.().slice(0, 60)}" ` +
    `testid="${el.getAttribute('data-testid') || ''}" uia="${el.getAttribute('data-uia') || ''}"> ` +
    `"${(el.textContent || '').trim().slice(0, 40)}"`;

  // Für die laufende Folge abgeschaltete Skip-Arten (über "Rückgängig"). Gilt nur bis zum
  // Folgenwechsel und wird nirgends gespeichert.
  const episodeOff = new Set();
  let episodeKey = null;
  let deepMode = false;
  let playback;
  const nativeClock = (video) => video && { time: video.currentTime, duration: video.duration };
  const programClock = (video) => video && (playback ? playback.clock(video) : nativeClock(video));
  const usableClock = (clock) => clock && !clock.ad && Number.isFinite(clock.time) &&
    Number.isFinite(clock.duration) && clock.duration > 0;

  // Folgenkennung: Adresse plus Laufzeit, damit auch ein Wechsel ohne Adressänderung auffällt.
  const currentEpisodeKey = (video = MS.findVideo(deepMode)) => {
    const token = video && playback?.episodeToken?.(video);
    const duration = programClock(video)?.duration;
    return `${location.pathname}|${token || (Number.isFinite(duration) ? Math.round(duration) : '?')}`;
  };

  const episodeListeners = [];
  // Die Dienste hängen sich hier ein, um ihren eigenen Folgen-Zustand zurückzusetzen.
  MS.onEpisodeChange = (callback) => episodeListeners.push(callback);

  const checkEpisodeChange = () => {
    const key = currentEpisodeKey();
    if (key === episodeKey) return;
    const first = episodeKey === null;
    episodeKey = key;
    episodeOff.clear();
    if (!first) {
      if (!lastSkip?.undo) lastSkip = null;
      MS.log('neue Folge erkannt:', key);
      episodeListeners.forEach((callback) => callback());
    }
  };

  MS.isOn = (service, type) =>
    settings.enabled && settings[`${service}_${type}`] !== false && !episodeOff.has(type);
  MS.canRunNativeSkip = (service, type, control) => MS.isOn(service, type) && !MS.markerBlocksNative?.(type, control);
  MS.delayMs = () => Math.max(0, Number(settings.delay) || 0) * 1000;

  const TOAST_MESSAGES = {
    intro: 'player_toast_intro',
    recap: 'player_toast_recap',
    credits: 'player_toast_credits',
    preview: 'player_toast_preview',
    stillWatching: 'player_toast_still_watching',
    next: 'player_toast_next',
    skip: 'player_toast_section',
    fwdShort: 'player_toast_forward',
    fwdLong: 'player_toast_forward',
    backShort: 'player_toast_back',
    backLong: 'player_toast_back',
    autoOn: 'player_toast_auto_on',
    autoOff: 'player_toast_auto_off',
    undo: 'player_toast_undone',
    undoNone: 'player_toast_undo_none',
    markerIn: 'player_toast_marker_in',
  };

  const SKIP_TYPE_MESSAGES = {
    intro: 'player_type_intro',
    recap: 'player_type_recap',
    credits: 'player_type_credits',
    preview: 'player_type_preview',
    stillWatching: 'player_type_still_watching',
  };

  // Ordnet einen Button-Text einem Typ zu (Deutsch/Englisch plus ein paar weitere Sprachen).
  const PATTERNS = [
    ['recap', /recap|rückblick|zusammenfassung|previously|bisher bei|résumé|resumen|riepilogo/i],
    ['preview', /preview|vorschau|aperçu|avance|anteprima/i],
    ['credits', /credits|abspann|outro|ending|générique|créditos|titoli di coda/i],
    ['intro', /intro|opening|vorspann|générique d'ouverture/i],
  ];
  MS.classify = (text) => {
    const normalized = (text || '').normalize('NFC');
    for (const [type, regex] of PATTERNS) if (regex.test(normalized)) return type;
    return null;
  };

  MS.isVisible = (el) => {
    if (!el?.isConnected) return false;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0.05;
  };

  // querySelectorAll, das bei `deep` auch in offene Shadow-DOMs schaut (Disney+ Player).
  MS.queryAll = (selector, deep = false) => {
    const found = [...document.querySelectorAll(selector)];
    if (!deep) return found;
    const visit = (root) => {
      for (const el of root.querySelectorAll('*')) {
        if (el.shadowRoot) {
          found.push(...el.shadowRoot.querySelectorAll(selector));
          visit(el.shadowRoot);
        }
      }
    };
    visit(document);
    return found;
  };

  MS.findVideo = (deep = false) => playback ? playback.selectVideo() :
    visibleVideos(MS.queryAll('video', deep), (video) => Number.isFinite(video.duration))[0]?.video || null;

  const clickTarget = (el) =>
    el.matches('button, a, [role="button"]') ? el : el.querySelector('button, a, [role="button"]') || el;

  let activeToast;
  MS_I18N.onChange(() => activeToast?.translate());

  MS.toast = (type, { undoable = false, message = TOAST_MESSAGES[type] || 'player_toast_skipped', skippedType } = {}) => {
    if (!settings.showToast) return;
    let host = document.fullscreenElement || document.body;
    if (!host || host.tagName === 'VIDEO') host = document.body;
    activeToast?.node.remove();
    const toast = document.createElement('div');
    toast.id = 'marathon-skipper-toast';
    const text = document.createTextNode('');
    toast.append(text);
    Object.assign(toast.style, {
      position: 'fixed',
      top: '24px',
      right: '24px',
      zIndex: '2147483647',
      padding: '10px 16px',
      borderRadius: '8px',
      background: 'rgba(17, 17, 17, 0.85)',
      color: '#fff',
      font: '600 15px/1.2 system-ui, sans-serif',
      boxShadow: '0 4px 16px rgba(0,0,0,0.4)',
      display: 'flex',
      alignItems: 'center',
      gap: '12px',
      pointerEvents: undoable ? 'auto' : 'none',
      transition: 'opacity 0.4s',
      opacity: '1',
    });

    let button;
    if (undoable) {
      button = document.createElement('button');
      Object.assign(button.style, {
        cursor: 'pointer',
        border: '1px solid rgba(255,255,255,0.45)',
        borderRadius: '6px',
        background: 'transparent',
        color: '#fff',
        font: '600 14px/1 system-ui, sans-serif',
        padding: '6px 10px',
      });
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        MS.undo();
      });
      toast.appendChild(button);
    }

    const currentToast = {
      node: toast,
      translate() {
        const skipMessage = SKIP_TYPE_MESSAGES[skippedType];
        const substitutions = skippedType ? [skipMessage ? MS_TEXT(skipMessage) : skippedType] : undefined;
        toast.lang = MS_I18N.language;
        text.data = `${type.startsWith('back') ? '⏪' : '⏭'} ${MS_TEXT(message, substitutions)}`;
        if (button) {
          button.textContent = MS_TEXT('player_undo');
          button.title = MS_TEXT(type === 'markerIn' ? 'player_undo_marker_title' : 'player_undo_title');
        }
      },
    };
    currentToast.translate();
    activeToast = currentToast;
    host.appendChild(toast);
    const visibleMs = undoable ? 7000 : 1800;
    setTimeout(() => (toast.style.opacity = '0'), visibleMs);
    setTimeout(() => {
      toast.remove();
      if (activeToast === currentToast) activeToast = null;
    }, visibleMs + 500);
  };

  // Letzter rückgängig machbarer Sprung.
  let lastSkip = null;
  // Wird von registerService durch die Spulfunktion des Dienstes ersetzt.
  let serviceSeek = (video, time) => {
    video.currentTime = time;
  };

  // Merkt sich die Position vor einem automatischen Sprung.
  MS.noteSkip = (type, timeBefore, video = MS.findVideo(deepMode)) => {
    const clock = programClock(video);
    if (!usableClock(clock) || !Number.isFinite(timeBefore)) return false;
    lastSkip = { type, time: timeBefore, at: Date.now(), episode: currentEpisodeKey(video), video,
      src: video.currentSrc, srcObject: video.srcObject };
    return true;
  };

  MS.noteMarkerSkip = (undo) => { lastSkip = { undo, at: Date.now() }; };

  // Springt an die Stelle vor dem letzten Skip zurück und schaltet diese Art für die Folge ab.
  MS.undo = () => {
    if (!lastSkip || Date.now() - lastSkip.at > 120000) {
      MS.log('kein Skip zum Rückgängigmachen');
      MS.toast('undoNone');
      return;
    }
    const { type, time, episode, undo, video, src, srcObject } = lastSkip;
    lastSkip = null;
    if (undo) {
      MS.toast(undo() ? 'undo' : 'undoNone');
      return;
    }
    const stillCurrent = () => video && video === MS.findVideo(deepMode) && src === video.currentSrc &&
      srcObject === video.srcObject && episode === currentEpisodeKey(video) && usableClock(programClock(video));
    if (stillCurrent()) {
      episodeOff.add(type);
      const target = Math.max(0, time);
      serviceSeek(video, target);
      MS.log('rückgängig: zurück auf', target, '– abgeschaltet für diese Folge:', type);
      MS.toast('undo', { message: 'player_undo_applied', skippedType: type });
      // Nachsehen, ob der Player den Sprung wirklich ausgeführt hat.
      setTimeout(() => {
        if (!stillCurrent() || Math.abs(programClock(video).time - target) <= 3) return;
        MS.log('Rücksprung hat nicht gewirkt, Position:', programClock(video).time);
        MS.toast('undo', { message: 'player_undo_failed', skippedType: type });
      }, 900);
    } else {
      MS.log('kein Rücksprung: Player oder Folge gewechselt');
      MS.toast('undo', { message: 'player_undo_unavailable', skippedType: type });
    }
  };

  MS.record = (type, { undoable = false } = {}) => {
    MS.toast(type, { undoable });
    if (!MS_STAT_KEYS.includes(type)) return;
    chrome.runtime.sendMessage({ type: 'msRecordSkipStat', skipType: type }).catch(() => {});
  };

  // Entfernt Kandidaten, die in einem anderen Kandidaten stecken (oder doppelt sind).
  const dedupe = (candidates) =>
    candidates.filter(
      (c, i) => !candidates.some((o, j) => j !== i && (o.el === c.el ? j < i : o.el.contains(c.el))),
    );

  MS.watchNativeSkipControls = (detect) => {
    window.addEventListener('click', (event) => {
      if (!event.isTrusted) return;
      const path = event.composedPath();
      if (!path.some((node) => node.matches?.('button, [role="button"], a, [data-testid], [class*="skip"]'))) return;
      let candidate;
      try {
        candidate = detect().find(({ el }) => path.includes(clickTarget(el)) && MS.isVisible(el));
      } catch {
        return;
      }
      if (candidate) {
        const { type, el, video } = candidate;
        const confirm = MS.observeAutoSkip?.(type, { control: clickTarget(el), video });
        if (confirm) setTimeout(confirm, 0);
      }
    }, true);
  };

  const clickSkip = ({ el, type, video }) => {
    const control = clickTarget(el);
    const confirm = MS.observeAutoSkip?.(type, { control, video });
    control.click();
    confirm?.();
  };

  // Ruft `detect` regelmäßig auf und klickt die gefundenen, sichtbaren Buttons.
  // `detect` liefert [{ el, type }]. Ein Button wird erst nach der eingestellten Verzögerung
  // geklickt und frühestens nach 4 s erneut, falls er dann noch sichtbar ist.
  const detectors = [];
  MS.watchButtons = (service, detect, intervalMs = 400) => {
    detectors.push(detect);
    MS.watchNativeSkipControls(detect);
    const state = new Map(); // el -> { type, firstSeen, clickedAt }
    MS.onEpisodeChange(() => state.clear());
    const tick = () => {
      checkEpisodeChange();
      if (!settings.enabled) return state.clear();
      let candidates;
      try {
        candidates = dedupe(detect());
      } catch (error) {
        MS.log('Fehler bei der Suche:', error);
        return;
      }
      if (settings.debug && candidates.length) {
        for (const { el, type } of candidates) {
          MS.log(
            `gefunden: ${type}`,
            `sichtbar=${MS.isVisible(el)}`,
            `eingeschaltet=${MS.isOn(service, type)}`,
            describe(el),
          );
        }
      }
      candidates = candidates.filter((c) => (c.isAvailable?.() ?? MS.isVisible(c.el)) &&
        MS.canRunNativeSkip(service, c.type, c.el));
      const now = Date.now();
      const current = new Set(candidates.map((c) => c.el));
      for (const el of state.keys()) if (!current.has(el)) state.delete(el);
      for (const candidate of candidates) {
        const { el, type } = candidate;
        const previous = state.get(el);
        const entry = previous?.type === type ? previous : { type, firstSeen: now, clickedAt: 0 };
        state.set(el, entry);
        if (entry.clickedAt && now - entry.clickedAt < 4000) continue;
        if (now - entry.firstSeen < MS.delayMs()) continue;
        if (type !== 'stillWatching' && MS.nativeSkipPending?.(type)) continue;
        entry.clickedAt = now;
        MS.log('klicke:', describe(clickTarget(el)));
        // Position vor dem Klick merken, damit "Rückgängig" zurückspringen kann.
        const video = candidate.video || MS.findVideo(deepMode);
        const undoable = type !== 'stillWatching' &&
          (candidate.noteSkip?.() ?? MS.noteSkip(type, programClock(video)?.time, video));
        clickSkip(candidate);
        MS.record(type, { undoable });
      }
    };
    MS.ready.then(() => {
      MS.log(`aktiv für ${service}:`, location.href);
      setInterval(tick, intervalMs);
    });
  };

  // Hilfsfunktion für Detect-Funktionen.
  MS.collect = (out, selector, type, deep = false) => {
    MS.queryAll(selector, deep).forEach((el) => out.push({ el, type }));
  };

  MS.seekVideo = (video, time) => {
    video.currentTime = time;
  };

  // Player und Steuerung können auf beiden Seiten einer Shadow-DOM-Grenze liegen.
  const playerParent = (el) => el.assignedSlot || el.parentElement || el.getRootNode().host || null;

  function* playerAncestors(el) {
    for (let node = el; node; node = playerParent(node)) yield node;
  }

  const playerContains = (root, el) => {
    for (const node of playerAncestors(el)) if (node === root) return true;
    return false;
  };

  const visiblePlayerRect = (el) => {
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height || rect.right <= 0 || rect.bottom <= 0 ||
        rect.left >= window.innerWidth || rect.top >= window.innerHeight) return null;
    const visible = el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? MS.isVisible(el);
    return visible ? rect : null;
  };
  const fullscreenRoot = () => {
    let active = document.fullscreenElement;
    while (active?.shadowRoot?.fullscreenElement) active = active.shadowRoot.fullscreenElement;
    return active;
  };
  const visibleVideos = (nodes, acceptVideo) => {
    const fullscreen = fullscreenRoot();
    return nodes.filter((video) => video.tagName === 'VIDEO' && video.readyState > 0 &&
      (!fullscreen || playerContains(fullscreen, video)))
      .map((video) => ({ video, box: visiblePlayerRect(video) }))
      .filter(({ video, box }) => box && acceptVideo?.(video) !== false)
      .sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height ||
        Number(a.video.paused) - Number(b.video.paused));
  };
  const playerHit = (x, y, deep = false) => {
    let hit = document.elementFromPoint(x, y);
    while (deep && hit?.shadowRoot?.elementFromPoint) {
      const child = hit.shadowRoot.elementFromPoint(x, y);
      if (!child || child === hit || !playerContains(hit, child)) break;
      hit = child;
    }
    return hit;
  };
  MS.playerGeometry = { ancestors: playerAncestors, contains: playerContains, rect: visiblePlayerRect,
    hit: playerHit, fullscreenRoot, visibleVideos };

  const wakeControls = (video, root = document.documentElement, deep = false) => {
    const box = video.getBoundingClientRect();
    const clientX = (Math.max(0, box.left) + Math.min(innerWidth, box.right)) / 2;
    const clientY = (Math.max(0, box.top) + Math.min(innerHeight, box.bottom)) / 2;
    const hit = playerHit(clientX, clientY, deep);
    const target = hit && playerContains(root, hit) ? hit : video;
    const move = { bubbles: true, composed: true, clientX, clientY };
    for (const type of ['pointerover', 'pointermove']) {
      target.dispatchEvent(new PointerEvent(type, { ...move, pointerType: 'mouse', isPrimary: true }));
    }
    for (const type of ['mouseover', 'mousemove']) target.dispatchEvent(new MouseEvent(type, move));
  };

  // Ein ausgeblendeter Button kann weiterhin bedienbar sein. Bei ausgehängter Leiste
  // warten wir kurz auf deren Rückkehr und prüfen die Folgenbindung vor dem Klick erneut.
  MS.clickNativeNext = async (video, {
    selectors, root, deep = false, stillCurrent = () => true, accept = () => true, wake = wakeControls, beforeClick,
  }) => {
    const active = () => root?.isConnected && video.isConnected && playerContains(root, video) && stillCurrent();
    const click = () => {
      const selector = selectors.join(', ');
      const nodes = deep ? MS.queryAll(selector, true).filter((node) => playerContains(root, node)) : root.querySelectorAll(selector);
      for (const candidate of selectors) {
        const targets = new Set();
        for (const node of nodes) {
          if (!node.matches(candidate)) continue;
          const target = clickTarget(node);
          const blocked = [...playerAncestors(target)].some((el) => el.matches(':disabled, [disabled], [aria-disabled="true" i], [inert]'));
          if (target.isConnected && !blocked && accept(target, node)) targets.add(target);
        }
        const target = [...targets].find(visiblePlayerRect) || (targets.size === 1 ? targets.values().next().value : null);
        if (target && active()) {
          beforeClick?.();
          target.click();
          return true;
        }
      }
      return false;
    };
    if (!active()) return false;
    if (click()) return true;
    wake(video, root, deep);
    for (const delay of [80, 160, 300, 540]) {
      await new Promise((resolve) => setTimeout(resolve, delay));
      if (!active()) return false;
      if (click()) return true;
    }
    return false;
  };

  MS.watchForwardButton = ({ isPlayer, root, playPause, toolbar, forward, acceptVideo }, seek, deep = false) => {
    const selector = ['video', playPause, toolbar].filter(Boolean).join(', ');
    const forwardVideo = (video, apply) => {
      const clock = programClock(video);
      if (clock?.ad) return false;
      if (!usableClock(clock)) return undefined;
      const target = Math.min(clock.time + 90, clock.duration - 1);
      if (!(target > clock.time)) return false;
      if (apply) seek(video, target);
      return true;
    };
    const runForward = (video, apply = false) => programClock(video)?.ad ? false :
      (forward?.(video, apply) ?? forwardVideo(video, apply));
    const button = document.createElement('button');
    button.id = 'marathon-skipper-forward-90';
    button.type = 'button';
    button.textContent = '+1:30';
    const translate = () => {
      button.lang = MS_I18N.language;
      button.title = MS_TEXT('player_forward_90');
      button.setAttribute('aria-label', button.title);
    };
    translate();
    MS_I18N.onChange(translate);
    Object.assign(button.style, {
      all: 'revert', flex: '0 0 auto', alignSelf: 'center', boxSizing: 'border-box',
      minHeight: '32px', padding: '4px 8px', margin: '0 4px', borderRadius: '6px',
      border: '1px solid rgba(255,255,255,.55)', background: 'rgba(0,0,0,.7)',
      color: '#fff', font: '600 14px/1 system-ui, sans-serif', whiteSpace: 'nowrap', pointerEvents: 'auto',
    });

    const overlay = document.createElement('div');
    Object.assign(overlay.style, {
      all: 'initial', position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '2147483647',
    });

    let active = null;
    const unmount = () => {
      active = null;
      button.remove();
      overlay.remove();
    };

    button.addEventListener('click', (event) => {
      event.stopPropagation();
      if (!active || active.path !== location.pathname) return;
      const { video } = active;
      if (!video.isConnected || !visibleVideos([video], acceptVideo).length || runForward(video) !== true) return;
      MS.markerManualSeek?.();
      runForward(video, true);
    });
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'dblclick']) {
      button.addEventListener(type, (event) => event.stopPropagation());
    }
    for (const type of ['keydown', 'keyup']) {
      button.addEventListener(type, (event) => {
        if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
      });
    }

    const findRowAnchor = (control, scope) => {
      if (!control) return null;
      const start = control.closest('button, [role="button"], a[href]') || control;
      let firstRow = null;
      for (let item = start; item && item !== scope; item = item.parentElement) {
        const row = item.parentElement;
        if (!row || row === scope || row.closest('button, [role="button"], a[href]')) break;
        const style = getComputedStyle(row);
        const horizontal = (style.display.includes('flex') && style.flexDirection.startsWith('row')) ||
          (style.display.includes('grid') && style.gridAutoFlow.startsWith('column'));
        if (!horizontal) continue;
        if ([...row.children].some((child) => child !== item && child !== button)) return item;
        firstRow ||= item;
      }
      return firstRow;
    };

    const update = () => {
      if (isPlayer && !isPlayer()) return unmount();
      const fullscreen = fullscreenRoot();
      if (fullscreen?.tagName === 'VIDEO') return unmount();

      const nodes = MS.queryAll(selector, deep).filter((el) => !fullscreen || playerContains(fullscreen, el));
      const controls = nodes
        .filter((el) => el.tagName !== 'VIDEO' && el !== button)
        .map((el) => ({ el, rect: visiblePlayerRect(el) }))
        .filter(({ rect }) => rect);
      const videos = visibleVideos(nodes, acceptVideo);

      for (const { video, box: videoRect } of videos) {
        const nearbyControls = controls.filter(({ rect }) =>
          rect.left < videoRect.right && rect.right > videoRect.left &&
          rect.bottom > videoRect.top && rect.top < videoRect.bottom + 96);
        const scopes = [...playerAncestors(video)].slice(1).filter((el) => !['BODY', 'HTML'].includes(el.tagName));
        const scopesWithControls = scopes.filter((el) => nearbyControls.some(({ el: control }) => playerContains(el, control)));
        const scope = (root && scopesWithControls.find((el) => el.matches(root))) || scopesWithControls[0];
        if (!scope) continue;
        // Der dienstspezifische Player kann eine nutzbare Laufzeit haben, auch wenn sie im Videoelement fehlt.
        const available = runForward(video);
        if (available === undefined) continue;

        const localControls = nearbyControls.filter(({ el }) => playerContains(scope, el));
        const control = playPause && localControls.find(({ el }) => el.matches(playPause));
        const bars = toolbar ? localControls.filter(({ el }) => el.matches(toolbar)) : [];
        const bar = bars.sort((a, b) => b.rect.top - a.rect.top)[0];

        const anchor = control && findRowAnchor(control.el, scope);
        const rect = (anchor ? control : bar || control).rect;
        active = { video, path: location.pathname };
        const disabled = !available;
        if (button.disabled !== disabled) button.disabled = disabled;
        button.style.opacity = disabled ? '.45' : '1';
        button.style.cursor = disabled ? 'default' : 'pointer';
        button.style.display = 'inline-block';
        button.style.position = anchor ? 'static' : 'absolute';

        if (anchor) {
          if (button.slot !== anchor.slot) button.slot = anchor.slot;
          if (anchor.nextSibling !== button) anchor.after(button);
          overlay.remove();
        } else {
          if (button.slot) button.removeAttribute('slot');
          const host = fullscreen?.shadowRoot || fullscreen || document.body;
          if (overlay.parentNode !== host) host.appendChild(overlay);
          if (button.parentNode !== overlay) overlay.appendChild(button);
          const origin = overlay.getBoundingClientRect();
          const top = rect.height > videoRect.height / 3 ? Math.min(rect.bottom, videoRect.bottom) - 92 : rect.top - 40;
          button.style.left = `${Math.max(4, rect.left + 4, videoRect.left + 4, origin.left + 4) - origin.left}px`;
          button.style.top = `${Math.max(4, top, origin.top + 4) - origin.top}px`;
        }
        return;
      }
      unmount();
    };

    MS.ready.then(() => {
      update();
      setInterval(update, 250);
      document.addEventListener('fullscreenchange', update);
    });
  };

  // Registriert die dienstspezifischen Aktionen für Kurzbefehl, Medientasten und Playersteuerung.
  //   nextButtons: Selektoren für "Nächste Folge"
  //   manualNextScope: Player der Folge mit optionaler dienstspezifischer Bedienung
  //   seek(video, sekunden): Spulen, wie es der Dienst verträgt
  //   segmentAt(sekunden): aktueller Skip-Abschnitt laut Zeitmarken (optional)
  //   playerControls: Selektoren der Playersteuerung und optional Einschränkung auf Playerseiten
  MS.registerService = ({
    nextButtons, manualNextScope, seek = MS.seekVideo, segmentAt, deep = false, playerControls, service, markers,
    playbackClock = markers?.clock, playbackSeek = seek, relayMediaKey,
  }) => {
    serviceSeek = playbackSeek;
    deepMode = deep;
    const acceptVideo = playerControls?.acceptVideo || (video => !!manualNextScope?.(video)?.root);
    const selectVideo = () => playerControls?.isPlayer?.() === false ? null :
      visibleVideos(MS.queryAll('video', deep), acceptVideo)[0]?.video || null;
    playback = { clock: playbackClock || nativeClock, selectVideo, episodeToken: markers?.episodeToken };
    if (playerControls) MS.watchForwardButton({ ...playerControls, acceptVideo }, playbackSeek, deep);
    if (service && markers) MS.watchMarkers(service, { isPlayer: playerControls?.isPlayer, acceptVideo, ...markers }, seek, deep);
    const seekBy = (video, delta) => {
      const clock = programClock(video);
      if (!usableClock(clock)) return false;
      const target = Math.min(Math.max(0, clock.time + delta), Math.max(0, clock.duration - 1));
      if (delta > 0 ? target <= clock.time : target >= clock.time) return false;
      return playbackSeek(video, target) !== false;
    };

    let nextPending = false;
    const nextEpisode = async () => {
      if (nextPending) return;
      const video = selectVideo();
      const scope = video && manualNextScope?.(video);
      if (!scope?.root) return;
      const { root, accept, wake, nextLink, seek: seekEnd = playbackSeek } = scope;
      const { currentSrc, srcObject } = video;
      const path = location.pathname;
      const token = markers?.episodeToken?.(video);
      const readClock = () => programClock(video);
      let interrupted = false;
      const interrupt = () => { interrupted = true; };
      const stillCurrent = () => !interrupted && video.isConnected && root.isConnected && playerContains(root, video) &&
        playerControls?.isPlayer?.() !== false && location.pathname === path && video.currentSrc === currentSrc &&
        video.srcObject === srcObject && (!token || markers.episodeToken(video) === token) &&
        !!visiblePlayerRect(video) && acceptVideo(video) && usableClock(readClock());
      if (!stillCurrent()) return;

      nextPending = true;
      MS.markerManualSeek?.();
      MS.toast('next');
      video.addEventListener('seeking', interrupt, { once: true });
      try {
        if (await MS.clickNativeNext(video, { selectors: nextButtons, root, deep, stillCurrent, accept, wake })) return;
        if (!stillCurrent()) return;
        const link = nextLink?.();
        if (link?.isConnected && stillCurrent()) {
          link.click();
          return;
        }
        const { time, duration } = readClock();
        if (!Number.isFinite(duration) || !Number.isFinite(time)) return;
        const credits = duration - 3;
        if (credits > time) seekEnd(video, credits);
      } catch (error) {
        MS.log('Nächste Folge konnte nicht ausgelöst werden:', error);
      } finally {
        video.removeEventListener('seeking', interrupt);
        nextPending = false;
      }
    };

    // Sichtbaren Skip-Button klicken (unabhängig von den Auto-Skip-Schaltern), sonst ans Ende des
    // Abschnitts laut Zeitmarken, sonst um die lange Spulzeit vorspulen.
    const skipSegment = () => {
      const video = selectVideo();
      const clock = programClock(video);
      if (!usableClock(clock)) return;
      const button = detectors
        .flatMap((detect) => {
          try {
            return detect();
          } catch {
            return [];
          }
        })
        .find((c) => c.type !== 'stillWatching' &&
          (!c.video || c.video === video) && MS.isVisible(c.el));
      if (button) {
        const undoable = button.noteSkip?.() ?? MS.noteSkip(button.type, clock.time, video);
        clickSkip(button);
        MS.record(button.type, { undoable });
        return;
      }
      const segment = segmentAt?.(clock.time, video);
      if (segment) {
        MS.noteSkip(segment.type, clock.time, video);
        const confirm = MS.observeAutoSkip?.(segment.type, { video, target: segment.end });
        if (playbackSeek(video, segment.end) === false) return;
        confirm?.();
        MS.toast('skip', { undoable: true });
        return;
      }
      if (seekBy(video, Number(settings.seekLong) || 85)) MS.toast('fwdLong');
    };

    const runAction = (action, rawAction) => {
      MS.log('Aktion:', action, rawAction || '');
      if (action === 'none') return;
      if (action === 'undo') return MS.undo();
      if (action === 'toggle') {
        chrome.storage.local.set({ enabled: !settings.enabled });
        MS.toast(settings.enabled ? 'autoOff' : 'autoOn');
        return;
      }
      if (action === 'next') return nextEpisode();
      if (action === 'skip') {
        MS.markerManualSeek?.();
        return skipSegment();
      }
      const video = selectVideo();
      if (!video || programClock(video)?.ad) return;
      switch (action) {
        case 'default':
          defaultAction(video, rawAction || (video.paused ? 'play' : 'pause'));
          break;
        case 'playPause':
          defaultAction(video, video.paused ? 'play' : 'pause');
          break;
        case 'fwdShort':
        case 'fwdLong':
        case 'backShort':
        case 'backLong': {
          MS.markerManualSeek?.();
          const seconds = Number(action.endsWith('Long') ? settings.seekLong : settings.seekShort) || 10;
          if (seekBy(video, action.startsWith('back') ? -seconds : seconds)) MS.toast(action);
          break;
        }
      }
    };

    // Standardverhalten übernimmt content/mediakeys-main.js im Seitenkontext.
    const defaultAction = (video, rawAction) =>
      video.dispatchEvent(new CustomEvent('marathon-skipper:media-default', { detail: rawAction, bubbles: true, composed: true }));

    // Einfach- und Doppeldruck unterscheiden. Ist kein Doppeldruck belegt, sofort auslösen.
    const pending = {};
    const handleKey = (key, rawAction) => {
      const video = selectVideo();
      if (!video || !usableClock(programClock(video))) return false;
      const single = settings[`key_${key}_single`];
      const double = settings[`key_${key}_double`];
      if (!double || double === 'none') {
        runAction(single, rawAction);
        return true;
      }
      const { currentSrc, srcObject } = video;
      const episode = currentEpisodeKey(video);
      const stillCurrent = () => video === selectVideo() && video.currentSrc === currentSrc &&
        video.srcObject === srcObject && currentEpisodeKey(video) === episode && usableClock(programClock(video));
      const previous = pending[key];
      if (previous) {
        clearTimeout(previous.timer);
        pending[key] = null;
        if (previous.stillCurrent()) {
          runAction(double, rawAction);
          return true;
        }
      }
      const timer = setTimeout(() => {
        pending[key] = null;
        if (stillCurrent()) runAction(single, rawAction);
      }, Math.max(150, Number(settings.doublePressMs) || 400));
      pending[key] = { timer, stillCurrent };
      return true;
    };

    const validMediaKey = (key, rawAction) => (key === 'prev' && rawAction === 'previoustrack') ||
      (key === 'next' && rawAction === 'nexttrack') || (key === 'play' && ['play', 'pause'].includes(rawAction));
    MS.handleMediaKey = (key, rawAction) => settings.mediaKeys && validMediaKey(key, rawAction) && handleKey(key, rawAction);

    // Medientasten über die Media Session (Weg über Windows, funktioniert auch aus Spielen heraus).
    window.addEventListener('marathon-skipper:mediakey', (event) => {
      if (!settings.mediaKeys) return; // nicht abbrechen → Seite verhält sich normal
      const [key, rawAction] = String(event.detail).split('|');
      if (!validMediaKey(key, rawAction)) return;
      if (MS.handleMediaKey(key, rawAction) || relayMediaKey?.(key, rawAction)) event.preventDefault();
    });

    // Kurzbefehle aus dem Service Worker (Alt+Shift+N und die frei belegbaren Tasten-Befehle).
    chrome.runtime.onMessage.addListener((message, sender) => {
      if (sender.id !== chrome.runtime.id || message?.type !== 'command' || !selectVideo()) return;
      if (message.command === 'next-episode') {
        void nextEpisode();
      } else if (message.command === 'undo-skip') {
        MS.undo();
      } else if (typeof message.command === 'string' && /^media-(prev|play|next)$/.test(message.command)) {
        handleKey(message.command.slice(6));
      }
    });
  };
})();

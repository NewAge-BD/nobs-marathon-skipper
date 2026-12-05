(() => {
  const MS = globalThis.MarathonSkipper;
  const { ancestors, contains, rect } = MS.playerGeometry;
  const SKIP_TYPES = {
    intro: { message: 'player_type_intro', color: '#f5bc50' },
    recap: { message: 'player_type_recap', color: '#f189c0' },
    credits: { message: 'player_type_credits', color: '#aa97ff' },
    preview: { message: 'player_type_preview', color: '#80d28f' },
    markerIn: { message: 'player_type_marker_in', color: '#6fe1da' },
    markerOut: { message: 'player_type_marker_out', color: '#f6f7fb' },
  };

  const validTime = (time) => Number.isFinite(time) && time >= 0;
  const limit = (value, min, max) => Math.min(Math.max(value, min), max);

  const markerKeys = (service, identity) => {
    const ids = ['seriesId', 'seasonId', 'episodeId'].map((field) => identity?.[field]);
    if (!ids.every((id) => (typeof id === 'string' && id.trim()) || (Number.isSafeInteger(id) && id > 0))) return null;
    const [series, season, episode] = ids.map((id) => encodeURIComponent(String(id)));
    return {
      marks: `ms-markers-v1:${service}:${series}:${season}`,
      skips: `ms-marker-skips-v1:${service}:${series}:${season}:${episode}`,
    };
  };

  const markerTimes = (marks, duration) => ({
    in: validTime(marks.in) && marks.in < duration ? marks.in : null,
    out: validTime(marks.out) && marks.out <= duration ? duration - marks.out : null,
  });

  const complete = (marks) => marks.in !== null && marks.out !== null && marks.in < marks.out;
  const canUseIn = (marks, times) => times.in !== null && (!validTime(marks.out) || complete(times));
  const canUseOut = (marks, times) => times.out !== null && (!validTime(marks.in) || complete(times));

  const formatTime = (seconds) => {
    const whole = Math.floor(seconds);
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
  };

  const translateRange = (stripe) => {
    const { msSkip, start, end } = stripe.dataset;
    const label = MS_TEXT(SKIP_TYPES[msSkip].message);
    stripe.setAttribute('aria-label', MS_TEXT('player_skip_range', [label, formatTime(Number(start)), formatTime(Number(end))]));
  };

  const element = (tag, style, text) => {
    const node = document.createElement(tag);
    Object.assign(node.style, { all: 'revert', ...style });
    if (text) node.textContent = text;
    return node;
  };

  const makeButton = (text, action) => {
    const button = element('button', {
      font: 'inherit', color: '#fff', background: '#292b30', border: '1px solid #676a70',
      borderRadius: '5px', padding: '6px 8px', cursor: 'pointer', whiteSpace: 'nowrap',
    }, text);
    button.type = 'button';
    button.addEventListener('click', action);
    return button;
  };

  const isolateControls = (node) => {
    for (const type of ['click', 'dblclick', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'keydown', 'keyup']) {
      node.addEventListener(type, (event) => event.stopPropagation());
    }
  };

  const fullscreenRoot = () => {
    let active = document.fullscreenElement;
    while (active?.shadowRoot?.fullscreenElement) active = active.shadowRoot.fullscreenElement;
    return active;
  };

  const visibleVideos = (nodes) => {
    const fullscreen = fullscreenRoot();
    return nodes.filter((video) => video.tagName === 'VIDEO' && video.readyState &&
      (!fullscreen || contains(fullscreen, video)))
      .map((video) => ({ video, box: rect(video) }))
      .filter(({ box }) => box)
      .sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height ||
        Number(a.video.paused) - Number(b.video.paused));
  };

  const findTimeline = (tracks, video, videoBox) => {
    const fullscreen = fullscreenRoot();
    if (fullscreen?.tagName === 'VIDEO') return null;
    const nearby = tracks.filter(({ track, box }) => box.left < videoBox.right && box.right > videoBox.left &&
      box.bottom > videoBox.top && box.top < videoBox.bottom + 96 && (!fullscreen || contains(fullscreen, track)));
    let depth = 0;
    for (const root of ancestors(video)) {
      if (root === document.body || root === document.documentElement) break;
      const track = nearby.find((candidate) => contains(root, candidate.track));
      if (track) return { ...track, depth };
      depth++;
    }
    return null;
  };

  const visibleSegments = (known, recorded, duration) => {
    const byType = new Map();
    for (const segment of [...(Array.isArray(known) ? known : []), ...Object.values(recorded || {})]) {
      const { type, start, end } = segment || {};
      if (!Object.hasOwn(SKIP_TYPES, type) || !validTime(start) || !validTime(end) || start >= duration || end <= start) continue;
      if (!byType.has(type)) byType.set(type, []);
      byType.get(type).push({ type, start, end: Math.min(end, duration) });
    }

    const ranges = [];
    for (const segments of byType.values()) {
      let previous;
      for (const range of segments.sort((a, b) => a.start - b.start)) {
        if (previous && range.start <= previous.end) {
          previous.end = Math.max(previous.end, range.end);
        } else {
          ranges.push(range);
          previous = range;
        }
      }
    }
    return ranges.sort((a, b) => a.start - b.start || a.end - b.end || a.type.localeCompare(b.type));
  };

  MS.watchMarkers = (service, config, defaultSeek, deep = false) => {
    const seek = config.seek || defaultSeek;
    const selector = ['video', '#marathon-skipper-forward-90', config.timeline, config.nextCue?.selector].filter(Boolean).join(', ');
    let binding = null;
    let episode = null;
    let knownTimeline = null;
    let open = false;
    let menuAnchor = null;
    let armed = null;
    let timelinePress = null;
    let screen = null;
    let writing = false;
    let manualRevision = 0;
    let observation = null;
    let conflictingSkip = null;
    const confirmedSkips = [];
    let nativeIntroWait = null;
    let lastPainting = '';
    let unboundVideoPath = null;

    MS.getMarkerDiagnostic = () => {
      const current = currentBinding(binding);
      const activeEpisode = current && binding.identity ? episode : null;
      const lastAction = activeEpisode?.lastAction ?? null;
      const reply = (status, reason) => ({ service, status, reason, lastAction });
      if (!binding?.video.isConnected || binding.path !== location.pathname) {
        return reply('waiting', unboundVideoPath === location.pathname ? 'no-timeline' : 'no-player');
      }

      const { clock, reason } = inspectClock();
      if (reason === 'ad') return reply('waiting', reason);
      if (binding.token == null) return reply('unavailable', 'identity-unknown');
      if (activeEpisode?.storageUnavailable) return reply('unavailable', 'storage-unavailable');
      if (!current || !binding.resolved || (binding.identity && !activeEpisode?.ready)) {
        return reply('waiting', 'identity-pending');
      }
      if (!activeEpisode) return reply('unavailable', 'identity-unknown');
      if (!clock) return reply('unavailable', 'clock-unavailable');
      const { marks } = activeEpisode;
      const times = markerTimes(marks, clock.duration);
      const hasIn = validTime(marks.in);
      const hasOut = validTime(marks.out);
      const inOnly = hasIn && !hasOut;
      const outOnly = hasOut && !hasIn;
      const autoIn = MS.isOn(service, 'intro');
      const autoOut = MS.isOn(service, 'credits');
      if (!autoIn && !autoOut) return reply('disabled', 'auto-disabled');
      if (!autoIn && !outOnly) return reply('disabled', 'auto-intro-disabled');
      if (!autoOut && !inOnly) return reply('disabled', 'auto-out-disabled');
      if (activeEpisode.outDiagnostic) return reply('ready', activeEpisode.outDiagnostic);
      if ((hasIn && !canUseIn(marks, times)) || (hasOut && !canUseOut(marks, times))) {
        return reply('unavailable', 'markers-invalid');
      }
      if (!knownTimeline?.isConnected || !rect(knownTimeline)) return reply('waiting', 'no-timeline');
      if (inOnly) return reply('ready', 'in-only');
      if (outOnly) return reply('ready', 'out-only');
      return reply('ready', hasIn && hasOut ? 'ready' : 'markers-incomplete');
    };

    MS.getMarkerDiagnosticContext = () => currentBinding(binding) ? binding : null;

    MS.isVilosMarkerBound = (expectedEpisodeId) => service === 'crunchyroll' && window !== window.top &&
      !!currentBinding(binding) && (expectedEpisodeId == null || binding.token === expectedEpisodeId);

    const overlay = element('div', {
      position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '2147483646',
      font: '600 13px/1.35 system-ui, sans-serif', color: '#fff',
    });
    const drawing = element('div', { position: 'absolute', pointerEvents: 'none' });
    const toggle = makeButton('', () => {
      if (open) return dismiss();
      open = true;
      setStatus();
      updateMenu();
      setIn.focus({ preventScroll: true });
    });
    toggle.id = 'marathon-skipper-markers';
    toggle.setAttribute('aria-controls', 'marathon-skipper-marker-menu');
    toggle.setAttribute('aria-expanded', 'false');
    Object.assign(toggle.style, {
      position: 'absolute', pointerEvents: 'auto', minHeight: '32px', flex: '0 0 auto', alignSelf: 'center',
      margin: '0 4px', font: '600 13px/1.2 system-ui, sans-serif', background: 'rgba(0,0,0,.8)',
    });
    isolateControls(toggle);

    const menu = element('div', {
      position: 'absolute', display: 'none', pointerEvents: 'auto', width: 'min(265px, calc(100vw - 16px))',
      maxHeight: 'calc(100vh - 16px)', overflow: 'auto', boxSizing: 'border-box', padding: '10px',
      border: '1px solid #676a70', borderRadius: '7px', background: '#18191e', color: '#fff',
      font: '600 13px/1.35 system-ui, sans-serif', boxShadow: '0 6px 24px #0009',
    });
    menu.id = 'marathon-skipper-marker-menu';
    menu.setAttribute('role', 'group');
    isolateControls(menu);
    const header = element('div', { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' });
    const details = element('div', { color: '#ddd' });
    const closeMenu = makeButton('×', () => dismiss());
    header.append(details, closeMenu);
    const rows = element('div', { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px' });
    const status = element('div', { marginTop: '6px', color: '#f4dba3' });
    status.setAttribute('role', 'status');
    let statusMessage;
    const translateStatus = () => {
      status.textContent = statusMessage ? MS_TEXT(statusMessage.key, statusMessage.substitutions) : '';
    };
    const setStatus = (key, substitutions) => {
      statusMessage = key ? { key, substitutions } : null;
      translateStatus();
    };
    const legend = element('div', { color: '#ddd', marginTop: '6px', display: 'flex', flexWrap: 'wrap', gap: '4px 8px' });
    const arm = (mark) => {
      armed = mark;
      timelinePress = null;
      if (episode) episode.previous = null;
      setStatus('player_choose_marker_position', [mark.toUpperCase()]);
      updateMenu();
    };
    const setIn = makeButton('', () => arm('in'));
    const setOut = makeButton('', () => arm('out'));
    const removeIn = makeButton('', () => save('in', null));
    const removeOut = makeButton('', () => save('out', null));
    const fromVideo = makeButton('', () => {
      const clock = readClock();
      if (armed && clock) save(armed, clock.time);
    });
    Object.assign(fromVideo.style, { gridColumn: '1 / -1' });
    rows.append(setIn, setOut, removeIn, removeOut, fromVideo);
    menu.append(header, rows, status, legend);
    overlay.append(drawing, toggle, menu);

    const close = () => {
      open = false;
      menuAnchor = null;
      armed = null;
      timelinePress = null;
      setStatus();
      updateMenu();
    };

    const dismiss = () => {
      close();
      if (rect(toggle)) toggle.focus();
      else detach();
    };

    function updateMenu() {
      toggle.setAttribute('aria-expanded', String(open));
      menu.style.display = open ? 'block' : 'none';
      fromVideo.style.display = armed ? 'block' : 'none';
      setIn.setAttribute('aria-pressed', String(armed === 'in'));
      setOut.setAttribute('aria-pressed', String(armed === 'out'));
      const times = screen?.times || { in: null, out: null };
      const timeLabel = (time) => time === null ? '—' : formatTime(time);
      details.textContent = `IN ${timeLabel(times.in)} · OUT ${timeLabel(times.out)}`;
      for (const button of [setIn, setOut, fromVideo]) button.disabled = writing;
      removeIn.disabled = writing || !validTime(episode?.marks.in);
      removeOut.disabled = writing || !validTime(episode?.marks.out);
      if (!open || !overlay.isConnected) return;
      const origin = overlay.getBoundingClientRect();
      const trackBox = knownTimeline?.isConnected ? rect(knownTimeline) : null;
      const toggleBox = trackBox ? rect(toggle) : null;
      if (trackBox && toggleBox) {
        menuAnchor = {
          right: toggleBox.right - origin.left,
          above: Math.min(toggleBox.top, trackBox.top) - origin.top - 5,
          below: Math.max(toggleBox.bottom, trackBox.bottom) - origin.top + 5,
        };
      }
      if (!menuAnchor) return;
      const panelWidth = Math.min(265, origin.width - 16);
      const above = limit(menuAnchor.above, 8, Math.max(8, origin.height - 8));
      const below = limit(menuAnchor.below, 8, Math.max(8, origin.height - 8));
      const aboveSpace = above - 8;
      const belowSpace = Math.max(0, origin.height - below - 8);
      const placeAbove = menu.scrollHeight <= aboveSpace || aboveSpace >= belowSpace;
      menu.style.maxHeight = `${placeAbove ? aboveSpace : belowSpace}px`;
      const top = placeAbove ? Math.max(8, above - menu.offsetHeight) : below;
      menu.style.left = `${limit(menuAnchor.right - panelWidth, 8, Math.max(8, origin.width - panelWidth - 8))}px`;
      menu.style.top = `${top}px`;
    }

    const translate = () => {
      overlay.lang = MS_I18N.language;
      toggle.lang = MS_I18N.language;
      toggle.textContent = MS_TEXT('player_markers');
      menu.setAttribute('aria-label', MS_TEXT('player_season_markers'));
      closeMenu.setAttribute('aria-label', MS_TEXT('player_close_markers'));
      setIn.textContent = MS_TEXT('player_set_in');
      setOut.textContent = MS_TEXT('player_set_out');
      removeIn.textContent = MS_TEXT('player_clear_in');
      removeOut.textContent = MS_TEXT('player_clear_out');
      fromVideo.textContent = MS_TEXT('player_use_current_position');
      for (const stripe of drawing.querySelectorAll('[data-ms-skip]')) translateRange(stripe);
      for (const label of legend.children) label.textContent = MS_TEXT(SKIP_TYPES[label.dataset.msLegendType].message);
      translateStatus();
      updateMenu();
    };
    translate();
    MS_I18N.onChange(translate);

    function detach() {
      knownTimeline = null;
      screen = null;
      if (open) close();
      toggle.remove();
      overlay.remove();
    }

    function draw(clock, times, ranges) {
      const signature = JSON.stringify([clock.duration, times, ranges]);
      if (signature === lastPainting) return;
      lastPainting = signature;
      drawing.replaceChildren();
      legend.replaceChildren();
      const percent = (time) => `${100 * time / clock.duration}%`;
      const laneEnds = [];
      for (const { type, start, end } of ranges) {
        const { color } = SKIP_TYPES[type];
        const freeLane = laneEnds.findIndex((lastEnd) => lastEnd <= start);
        const lane = freeLane === -1 ? laneEnds.length : freeLane;
        laneEnds[lane] = end;
        const stripe = element('span', {
          position: 'absolute', left: `min(${percent(start)}, calc(100% - 2px))`,
          width: `max(2px, ${percent(end - start)})`, top: `${1 + lane * 5}px`,
          height: '4px', background: color, borderRadius: '2px', boxShadow: '0 0 0 1px #0008',
        });
        stripe.dataset.msSkip = type;
        stripe.dataset.start = String(start);
        stripe.dataset.end = String(end);
        stripe.setAttribute('role', 'img');
        translateRange(stripe);
        drawing.append(stripe);
      }
      for (const type of new Set(ranges.map((range) => range.type))) {
        const { message, color } = SKIP_TYPES[type];
        const label = element('span', { color }, MS_TEXT(message));
        label.dataset.msLegendType = type;
        legend.append(label);
      }
      for (const mark of ['in', 'out']) {
        const time = times[mark];
        if (time === null) continue;
        const flag = element('span', {
          position: 'absolute', left: percent(time), bottom: '4px', transform: 'translateX(-50%)',
          font: '700 10px/1.1 system-ui, sans-serif', color: '#11131a', whiteSpace: 'nowrap',
          background: mark === 'in' ? '#6fe1da' : '#f6f7fb', borderRadius: '3px', padding: '2px 3px',
          boxShadow: '0 1px 3px #000c',
        }, mark.toUpperCase());
        flag.dataset.msMarker = mark;
        flag.dataset.time = String(time);
        flag.setAttribute('role', 'img');
        flag.setAttribute('aria-label', `${mark.toUpperCase()} ${formatTime(time)}`);
        drawing.append(flag);
      }
    }

    function render(clock, nodes, timeline) {
      const fullscreen = fullscreenRoot();
      const host = fullscreen?.shadowRoot || fullscreen || document.body;
      if (open && overlay.parentNode !== host) close();
      const current = binding.resolved && binding.identity ? episode : null;
      const times = markerTimes(current?.marks || {}, clock.duration);
      screen = { clock, times };
      if (!timeline) {
        if (!open || !current?.ready || !overlay.isConnected || !currentBinding(binding)) return detach();
        knownTimeline = null;
        timelinePress = null;
        drawing.style.display = 'none';
        toggle.remove();
        updateMenu();
        return;
      }

      knownTimeline = timeline.track;
      drawing.style.display = '';
      if (overlay.parentNode !== host) host.append(overlay);
      const origin = overlay.getBoundingClientRect();
      const left = timeline.box.left - origin.left;
      const top = timeline.box.top + timeline.box.height / 2 - origin.top;
      Object.assign(drawing.style, { left: `${left}px`, top: `${top}px`, width: `${timeline.box.width}px` });

      const native = nodes.find((button) => button.id === 'marathon-skipper-forward-90' && button.parentElement &&
        rect(button) && (!fullscreen || contains(fullscreen, button)));
      const inline = native && native.style.position === 'static';
      toggle.style.position = inline ? 'static' : 'absolute';
      if (inline) {
        if (toggle.slot !== native.slot) toggle.slot = native.slot;
        if (native.nextSibling !== toggle) native.after(toggle);
      } else {
        if (toggle.slot) toggle.removeAttribute('slot');
        if (toggle.parentNode !== overlay) overlay.append(toggle);
        toggle.style.left = `${limit(left + timeline.box.width - 64, 4, Math.max(4, origin.width - 65))}px`;
        toggle.style.top = `${Math.max(4, top - 45)}px`;
      }

      const ranges = visibleSegments(config.knownSegments?.(binding.video) || [], current?.skips || {}, clock.duration);
      draw(clock, times, ranges);
      toggle.style.display = current?.ready ? 'inline-block' : 'none';
      if (!current?.ready && open) close();
      if (open) updateMenu();
    }

    async function save(mark, time) {
      const current = episode;
      const clock = readClock();
      if (writing || !current?.ready || !clock || !binding?.identity || !currentBinding(binding) ||
          (time !== null && !validTime(time))) return;
      const offset = mark === 'in' ? time : clock.duration - time;
      const value = time === null ? null : limit(Math.round(1000 * offset) / 1000, 0, clock.duration);
      const pending = { ...current.marks };
      if (value === null) delete pending[mark];
      else pending[mark] = value;
      if (value !== null && validTime(pending.in) && validTime(pending.out) && !complete(markerTimes(pending, clock.duration))) {
        setStatus('player_invalid_marker_order');
        current.lastAction = 'save-failed';
        return;
      }
      writing = true;
      updateMenu();
      const markRevision = current.markRevision;
      try {
        const result = await chrome.runtime.sendMessage({ type: 'msUpdateMarker', key: current.keys.marks, mark,
          value: value === null ? null : pending[mark], duration: clock.duration });
        if (result?.range) {
          if (episode === current) {
            setStatus('player_invalid_marker_order');
            current.lastAction = 'save-failed';
          }
          return;
        }
        if (!result?.ok) throw new Error('Speichern fehlgeschlagen');
        if (episode === current) {
          if (current.markRevision === markRevision) applyMarks(current, result.value);
          current.lastAction = `${value === null ? 'remove' : 'set'}-${mark}`;
          armed = null;
          setStatus();
        }
      } catch (error) {
        if (episode === current) {
          setStatus('player_marker_save_failed');
          current.lastAction = 'save-failed';
        }
        MS.log(error);
      } finally {
        writing = false;
        update();
      }
    }

    function tokenFor(video) {
      try {
        return config.episodeToken ? config.episodeToken(video) : location.pathname;
      } catch (error) {
        MS.log(error);
        return null;
      }
    }

    function currentBinding(candidate) {
      return candidate && binding === candidate && candidate.video.isConnected &&
        candidate.path === location.pathname && candidate.source === candidate.video.currentSrc &&
        candidate.token != null && candidate.token === tokenFor(candidate.video);
    }

    function inspectClock() {
      if (!binding?.video?.isConnected) return { reason: 'clock-unavailable' };
      const { video } = binding;
      try {
        const clock = config.clock ? config.clock(video) : { time: video.currentTime, duration: video.duration };
        if (clock?.ad) return { reason: 'ad' };
        if (!clock || !validTime(clock.time) || !validTime(clock.duration) || clock.duration <= 0 ||
            clock.time > clock.duration + 1) return { reason: 'clock-unavailable' };
        const expected = binding.resolved && binding.identity ? episode?.identity.duration : null;
        if (validTime(expected) && expected > 0 && Math.abs(clock.duration - expected) > Math.max(12, expected * 0.05)) {
          return { reason: 'clock-unavailable' };
        }
        return { clock };
      } catch (error) {
        MS.log(error);
        return { reason: 'clock-unavailable' };
      }
    }

    function readClock() {
      return inspectClock().clock ?? null;
    }

    function onMediaSeeking() {
      if (!binding) return;
      if (episode) episode.previous = null;
      if (observation?.candidate === binding) {
        observation.sawSeek = true;
        return;
      }
      if (binding.ownSeekUntil > performance.now()) return;
      manualSeek();
    }

    function seekTo(time) {
      binding.ownSeekUntil = performance.now() + 1500;
      if (episode) episode.previous = null;
      try {
        return seek(binding.video, time);
      } catch (error) {
        MS.log(error);
        return false;
      }
    }

    function attach(video, token) {
      if (binding) {
        binding.video.removeEventListener('seeking', onMediaSeeking);
        binding.video.removeEventListener('ended', onMediaEnded);
      }
      if (episode) episode.previous = null;
      binding = video ? {
        video, token, source: video.currentSrc, path: location.pathname,
        introEligible: true, ownSeekUntil: 0, identifyAfter: 0, identifying: false,
      } : null;
      close();
      detach();
      if (binding) {
        video.addEventListener('seeking', onMediaSeeking);
        video.addEventListener('ended', onMediaEnded);
      }
    }

    function acceptIdentity(identity) {
      const keys = markerKeys(service, identity);
      if (!keys) return;
      if (episode?.keys.skips === keys.skips) {
        episode.identity = identity;
        if (episode.introSuppressed) binding.introEligible = false;
        loadEpisodeMarks(episode);
        return;
      }

      const next = {
        identity, keys, marks: {}, skips: {}, ready: false,
        markRevision: 0, skipRevision: 0, introDone: false, introSuppressed: false, outroDone: false, previous: null,
        storageLoading: false, storageDirty: true, storageUnavailable: false, storageRetryAt: 0, storageKeys: null,
        lastAction: null, outDiagnostic: null,
      };
      episode = next;
      close();
      loadEpisodeMarks(next);
    }

    function loadEpisodeMarks(current) {
      if (!current.storageDirty || current.storageLoading || performance.now() < current.storageRetryAt) return;
      current.storageLoading = true;
      current.storageDirty = false;
      const { markRevision, skipRevision } = current;
      chrome.runtime.sendMessage({ type: 'msGetEpisodeMarkers', ...current.keys }).then((result) => {
        if (current !== episode) return;
        if (!result?.ok) throw new Error('Marken konnten nicht geladen werden');
        const { marks, skips } = result;
        current.storageKeys = { marks: marks.storageKey, skips: skips.storageKey };
        const marksCurrent = current.markRevision === markRevision;
        const skipsCurrent = current.skipRevision === skipRevision;
        if (marksCurrent) applyMarks(current, marks.value);
        if (skipsCurrent) current.skips = skips.value || {};
        current.storageUnavailable = false;
        if (current.ready || (marksCurrent && skipsCurrent)) {
          current.ready = true;
          update();
        }
      }).catch((error) => {
        current.storageUnavailable = true;
        current.storageDirty = true;
        current.storageRetryAt = performance.now() + 1500;
        MS.log(error);
      }).finally(() => {
        current.storageLoading = false;
        if (current === episode) loadEpisodeMarks(current);
      });
    }

    function resolveIdentity(candidate) {
      if (candidate.identifying || candidate.token == null || performance.now() < candidate.identifyAfter) return;
      candidate.identifying = true;
      candidate.identifyAfter = performance.now() + 850;
      const accept = (identity) => {
        if (!currentBinding(candidate)) return;
        candidate.identity = markerKeys(service, identity) ? identity : null;
        acceptIdentity(candidate.identity);
        candidate.resolved = true;
      };
      const failed = (error) => {
        accept(null);
        MS.log(error);
      };
      try {
        const result = config.identify(candidate.video);
        if (typeof result?.then === 'function') {
          Promise.resolve(result).then(accept, failed).finally(() => { candidate.identifying = false; });
        } else {
          accept(result);
          candidate.identifying = false;
        }
      } catch (error) {
        candidate.identifying = false;
        failed(error);
      }
    }

    function pauseAtOut(current, candidate, time) {
      if (!currentBinding(candidate) || episode !== current || !readClock()) return;
      if (!config.pause || config.pause(candidate.video) === false) candidate.video.pause();
      seekTo(time);
      current.lastAction = 'out-paused';
    }

    function nextAtOut(current, candidate, time) {
      current.outroDone = true;
      current.outDiagnostic = null;
      const revision = manualRevision;
      const marks = current.marks;
      let settled = false;
      let requestedSkip = null;
      const stillCurrent = () => !settled && currentBinding(candidate) && episode === current && manualRevision === revision &&
        current.marks === marks && !armed && MS.isOn(service, 'credits') && !!readClock();
      const noNextReason = current.identity.nextEpisodeId ? 'out-next-failed' : 'out-no-next';
      const fallback = (reason = 'out-next-failed') => {
        const valid = stillCurrent();
        settled = true;
        clearTimeout(deadline);
        if (!valid) return;
        if (observation && observation === requestedSkip) discardObservation();
        pauseAtOut(current, candidate, time);
        current.outDiagnostic = reason;
      };
      const deadline = setTimeout(fallback, 4000);
      const finish = (started) => {
        if (settled) return;
        if (started !== true) return fallback(noNextReason);
        if (stillCurrent()) current.lastAction = 'out-next-requested';
      };
      const failed = (error) => {
        MS.log(error);
        if (!settled) fallback();
      };
      try {
        const action = config.next?.(current.identity, candidate.video, stillCurrent, (nextEpisodeId) => {
          requestedSkip = startObservation('markerOut', { video: candidate.video, nextEpisodeId, transitionOnly: true });
        });
        if (action?.then) Promise.resolve(action).then(finish, failed);
        else finish(action);
      } catch (error) {
        failed(error);
      }
    }

    function advance(clock, ended = false) {
      const current = episode;
      const candidate = binding;
      if (!current?.ready || !candidate?.identity || !currentBinding(candidate)) return;
      const { video } = candidate;
      const previous = current.previous;
      current.previous = null;
      if (!clock || armed || video.seeking || (video.paused && !ended)) return;
      const times = markerTimes(current.marks, clock.duration);
      const useIn = canUseIn(current.marks, times);
      const useOut = canUseOut(current.marks, times);
      if (!useIn && !useOut) return;
      const now = performance.now();
      const delta = previous ? clock.time - previous.time : null;
      const natural = delta !== null && delta >= 0 &&
        delta <= (now - previous.at) / 1000 * (video.playbackRate || 1) + 0.55;
      if (previous && !natural && Math.abs(delta) > 0.55 && candidate.ownSeekUntil <= now &&
          observation?.candidate !== candidate) manualSeek();
      if (useIn && clock.time >= times.in) candidate.introEligible = false;
      current.previous = { time: clock.time, at: now };
      if (useIn && !ended && clock.time < times.in && candidate.introEligible && !current.introDone &&
          MS.isOn(service, 'intro') && !MS.nativeSkipPending()) {
        current.introDone = true;
        candidate.introEligible = false;
        const start = clock.time;
        const observed = startObservation('markerIn', { video, target: times.in });
        if (seekTo(times.in) !== false) {
          current.lastAction = 'in-skipped';
          MS.noteMarkerSkip(() => {
            if (!currentBinding(binding) || !binding.identity || episode !== current || !readClock()) return false;
            if (seekTo(start) === false) return false;
            current.lastAction = 'in-undone';
            return true;
          });
          MS.toast('markerIn', { undoable: true });
          if (observation === observed) checkObservation(readClock());
        } else if (observation === observed) {
          discardObservation();
        }
      } else if (useOut && natural && previous.time < times.out && clock.time >= times.out && !current.outroDone && MS.isOn(service, 'credits')) {
        nextAtOut(current, candidate, times.out);
      }
    }

    const roundTime = (time) => Math.round(time * 1000) / 1000;
    const skipRange = (pending, end) => ({ type: pending.type, start: roundTime(pending.start), end: roundTime(end) });
    const record = (pending, end) => {
      const keys = markerKeys(service, pending.identity);
      if (!keys || !validTime(end) || end <= pending.start) return;
      chrome.runtime.sendMessage({ type: 'msRecordMarkerSkip', key: keys.skips, segment: skipRange(pending, end) })
        .then((result) => { if (!result?.ok) MS.log('Skip-Bereich konnte nicht gespeichert werden:', pending.type); }, MS.log);
    };

    function stageEpisodeSkip(pending, refresh = false) {
      const { identity, type, nextEpisodeId, duration, start } = pending;
      if ((pending.ticket && !refresh) || !identity || (type !== 'credits' && type !== 'markerOut') || duration - start < 0.15) return;
      const next = nextEpisodeId ?? identity?.nextEpisodeId;
      const keys = markerKeys(service, identity);
      if (!keys || !next) return;
      pending.ticket ||= crypto.randomUUID();
      pending.key = keys.skips;
      const requestedAt = Date.now();
      chrome.runtime.sendMessage({ type: 'msStageEpisodeSkip', key: pending.key,
        next: encodeURIComponent(String(next)), ticket: pending.ticket, segment: skipRange(pending, duration),
        requestedAt, naturalEndAt: requestedAt + (duration - start) / pending.rate * 1000 }).catch(MS.log);
    }

    function discardObservation() {
      if (observation?.ticket) {
        chrome.runtime.sendMessage({ type: 'msCancelEpisodeSkip', key: observation.key, ticket: observation.ticket }).catch(MS.log);
      }
      observation = null;
    }

    function sameProgram(pending, current) {
      if (!current || current.token !== pending.candidate.token || current.path !== pending.candidate.path) return false;
      const previousIdentity = pending.identity || pending.candidate.identity;
      return (current === pending.candidate && (!previousIdentity || !current.identity)) || (previousIdentity && current.identity &&
        String(previousIdentity.episodeId) === String(current.identity.episodeId) &&
        String(previousIdentity.seriesId) === String(current.identity.seriesId) &&
        String(previousIdentity.seasonId) === String(current.identity.seasonId));
    }

    function flushConfirmedSkips() {
      const now = performance.now();
      for (let index = confirmedSkips.length - 1; index >= 0; index--) {
        const completed = confirmedSkips[index];
        completed.identity ||= completed.candidate.identity || (sameProgram(completed, binding) ? binding.identity : null);
        if (completed.identity) record(completed, completed.end);
        else if (now < completed.until) continue;
        confirmedSkips.splice(index, 1);
      }
    }

    function confirmObservation(pending, end) {
      discardObservation();
      const identity = pending.identity || pending.candidate.identity;
      if (identity) record({ ...pending, identity }, end);
      else {
        if (confirmedSkips.length >= 16) confirmedSkips.shift();
        confirmedSkips.push({ ...pending, end, until: performance.now() + 30000 });
      }
    }

    function checkObservation(clock) {
      if (confirmedSkips.length) flushConfirmedSkips();
      const pending = observation;
      if (!pending) return;
      const now = performance.now();
      if (now > pending.expires || manualRevision !== pending.revision) {
        discardObservation();
        return;
      }
      if (!clock || !currentBinding(binding)) return;
      const elapsed = (now - pending.at) / 1000;
      const currentProgram = sameProgram(pending, binding);
      if (currentProgram) pending.rate = Math.max(pending.rate, binding.video.playbackRate || 1);
      const natural = elapsed * pending.rate;
      if (currentProgram) {
        pending.identity ||= binding.identity;
        stageEpisodeSkip(pending);
        if (pending.transitionOnly || Math.abs(clock.duration - pending.duration) > 2) return;
        if (pending.target != null && clock.time < pending.target - 0.10) return;
        if (clock.time - pending.start <= natural + (pending.sawSeek ? 0.08 : 0.35)) return;
        if (episode) episode.previous = null;
        const reachedTarget = pending.target != null && clock.time <= pending.target + natural + 0.35;
        confirmObservation(pending, Math.min(reachedTarget ? pending.target : clock.time, pending.duration));
        return;
      }
      if (pending.type !== 'credits' && pending.type !== 'markerOut') return;
      const previous = pending.identity || pending.candidate.identity;
      const following = binding.identity;
      if (!previous || !following || String(following.episodeId) === String(previous.episodeId)) return;
      if (String(previous.seriesId) !== String(following.seriesId)) {
        discardObservation();
        return;
      }
      const expected = pending.nextEpisodeId ?? previous.nextEpisodeId;
      if (expected != null && String(following.episodeId) !== String(expected)) {
        discardObservation();
        return;
      }
      if ((expected != null || (!pending.transitionOnly && clock.time < 8)) &&
          pending.duration - pending.start > natural + 0.15) confirmObservation(pending, pending.duration);
    }

    function startObservation(type, { video, control, target = null, nextEpisodeId = null, transitionOnly = false, nextCue = false } = {}) {
      if (!Object.hasOwn(SKIP_TYPES, type) || armed || config.isPlayer?.() === false) return null;
      if (!currentBinding(binding) || (video && binding.video !== video)) selectBinding(MS.queryAll(selector, deep));
      if (!currentBinding(binding) || (video && binding.video !== video) ||
          (control && config.ownsSkipControl && !config.ownsSkipControl(binding.video, control))) return null;
      const clock = readClock();
      if (!clock || (target !== null && (!validTime(target) || target <= clock.time))) return null;
      if (conflictingSkip?.candidate === binding && performance.now() < conflictingSkip.until) return null;
      checkObservation(clock);
      const now = performance.now();
      if (observation?.nextCue && sameProgram(observation, binding)) {
        if (type === 'markerOut') discardObservation();
        else if (type === 'credits' && control) {
          Object.assign(observation, { nextCue: false, transitionOnly: false, start: clock.time, at: now, expires: now + 15000 });
          stageEpisodeSkip(observation, true);
          return observation;
        }
      }
      if (observation) {
        // Two unresolved native actions have no reliable attribution to a single clock jump.
        conflictingSkip = { candidate: binding, until: Math.min(observation.expires, performance.now() + 2200) };
        discardObservation();
        return null;
      }
      if (episode) episode.previous = null;
      if (control) config.noteNativeSkip?.(binding.video, type, clock, control);
      observation = {
        type, candidate: binding, identity: binding.identity, start: clock.time, duration: clock.duration,
        target, nextEpisodeId, transitionOnly, rate: Math.max(1, binding.video.playbackRate || 1),
        at: now, expires: now + (type === 'credits' || transitionOnly ? 15000 : 2200),
        revision: manualRevision, sawSeek: false, nextCue, cueSeenAt: now,
      };
      stageEpisodeSkip(observation);
      return observation;
    }

    function trackNextCue(clock, nodes) {
      const nextEpisodeId = binding.identity?.nextEpisodeId;
      if (!config.nextCue || !clock || !nextEpisodeId || armed) return;
      const pending = observation;
      if (pending && (!pending.nextCue || !sameProgram(pending, binding))) return;
      const now = performance.now();
      if (!nodes.some((node) => config.nextCue.matches(binding.video, node))) {
        if (pending && now - pending.cueSeenAt > 600) discardObservation();
        return;
      }
      if (!pending) {
        if (clock.duration - clock.time > 0.15) {
          startObservation('credits', { video: binding.video, nextEpisodeId, transitionOnly: true, nextCue: true });
        }
        return;
      }
      pending.cueSeenAt = now;
      if (clock.time < pending.start + 0.5 || Math.abs(clock.duration - pending.duration) > 2) return;
      pending.start = clock.time;
      pending.at = now;
      stageEpisodeSkip(pending, true);
    }

    MS.observeAutoSkip = (type, options) => {
      const started = startObservation(type, options);
      return started ? () => { if (observation === started) checkObservation(readClock()); } : undefined;
    };
    MS.nativeSkipPending = (type) => {
      if (observation) checkObservation(readClock());
      return (!!observation && !(type === 'credits' && observation.nextCue)) ||
        (conflictingSkip?.candidate === binding && performance.now() < conflictingSkip.until);
    };

    const waitForNativeIntro = (scope) => {
      if (!scope) return false;
      const now = performance.now();
      if (nativeIntroWait?.key !== scope.key) nativeIntroWait = { key: scope.key, until: now + 3000 };
      return now < nativeIntroWait.until;
    };

    MS.markerBlocksNative = (type, control) => {
      // Some players show the intro button before the new episode and its saved IN are bound.
      const scope = type === 'intro' && control ? config.nativeIntroScope?.(control) : null;
      if (!currentBinding(binding) || (scope && scope.video !== binding.video)) return waitForNativeIntro(scope);
      if (armed) return true;
      const clock = readClock();
      if (!binding.identity || !episode?.ready || !clock) return waitForNativeIntro(scope);
      const times = markerTimes(episode.marks, clock.duration);
      if (type === 'credits') return canUseOut(episode.marks, times);
      return type === 'intro' && canUseIn(episode.marks, times);
    };

    function applyMarks(current, value) {
      const marks = value || {};
      if (current.marks.in === marks.in && current.marks.out === marks.out) return;
      current.marks = marks;
      current.previous = null;
      current.outroDone = false;
      current.outDiagnostic = null;
    }

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !episode) return;
      const keys = episode.storageKeys;
      const pending = !keys && Object.keys(changes).some((key) => key.startsWith(MS_PRIVATE_STORAGE_PREFIX));
      const marks = pending || (keys && Object.hasOwn(changes, keys.marks));
      const skips = pending || (keys && Object.hasOwn(changes, keys.skips));
      if (!marks && !skips) return;
      if (marks) episode.markRevision++;
      if (skips) episode.skipRevision++;
      episode.storageDirty = true;
      loadEpisodeMarks(episode);
    });

    function onMediaEnded() {
      advance(readClock(), true);
    }

    function timelineAt(event) {
      if (!knownTimeline?.isConnected) return null;
      const box = rect(knownTimeline);
      if (!box || event.clientX < box.left || event.clientX > box.right) return null;
      if (!event.composedPath().some((node) => node === knownTimeline) &&
          (event.clientY < box.top - 8 || event.clientY > box.bottom + 8 ||
           event.composedPath().some((node) => node === menu || node === toggle))) return null;
      return box;
    }

    const manualSeek = () => {
      manualRevision++;
      discardObservation();
      if (binding) binding.introEligible = false;
      if (episode) {
        if (binding?.identity) episode.introSuppressed = true;
        episode.previous = null;
      }
    };
    const beforeManualSeek = () => {
      if (observation) checkObservation(readClock());
      manualSeek();
    };
    MS.markerManualSeek = beforeManualSeek;

    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click']) {
      window.addEventListener(type, (event) => {
        const box = timelineAt(event);
        if (type === 'pointerdown') {
          timelinePress = armed && box && event.button === 0 ? { mark: armed, id: event.pointerId } : null;
          if (!armed && box) beforeManualSeek();
        }
        if (!box) {
          if (type === 'pointerup' || type === 'click') timelinePress = null;
          return;
        }
        const press = timelinePress;
        if (!press) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (type === 'click') timelinePress = null;
        if (type === 'pointerup' && event.pointerId === press.id && armed === press.mark && currentBinding(binding)) {
          const clock = readClock();
          if (clock) save(press.mark, clock.duration * limit((event.clientX - box.left) / box.width, 0, 1));
        }
      }, true);
    }
    window.addEventListener('pointercancel', () => { timelinePress = null; }, true);
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && open) {
        event.preventDefault();
        event.stopImmediatePropagation();
        dismiss();
      } else if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'j', 'J', 'l', 'L'].includes(event.key) &&
          (event.composedPath().includes(knownTimeline) || (observation &&
            !event.composedPath().some((node) => node.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(node.tagName))))) {
        beforeManualSeek();
      }
    }, true);

    function selectBinding(nodes) {
      const tracks = nodes.filter((track) => track.matches(config.timeline))
        .map((track) => ({ track, box: rect(track) })).filter(({ box }) => box);
      const candidates = visibleVideos(nodes).map(({ video, box }) => ({
        video, token: tokenFor(video), timeline: findTimeline(tracks, video, box),
      }));
      const identified = candidates.filter(({ token }) => token != null);
      const withTrack = identified.filter(({ timeline }) => timeline)
        .sort((a, b) => a.timeline.depth - b.timeline.depth);
      const selected = withTrack[0] || identified.find(({ video }) => video === binding?.video) ||
        identified[0] || candidates.find(({ timeline }) => timeline);
      unboundVideoPath = !selected && candidates.length > 0 ? location.pathname : null;
      if (!selected) {
        if (binding) attach(null);
        return null;
      }
      const { video, token, timeline } = selected;
      if (!binding || binding.video !== video || binding.token !== token || binding.path !== location.pathname ||
          binding.source !== video.currentSrc) {
        attach(video, token);
      }
      resolveIdentity(binding);
      return selected;
    }

    function update() {
      const nodes = !config.isPlayer || config.isPlayer() ? MS.queryAll(selector, deep) : [];
      const selected = selectBinding(nodes);
      if (!selected) {
        checkObservation(null);
        return;
      }
      const clock = readClock();
      checkObservation(clock);
      if (clock && binding.identity) {
        const key = episode?.keys.skips;
        if (key && binding.confirmedEpisodeSkipKey !== key) {
          binding.confirmedEpisodeSkipKey = key;
          chrome.runtime.sendMessage({ type: 'msConfirmEpisodeSkip', key, documentStartedAt: performance.timeOrigin }).catch(MS.log);
        }
      }
      if (clock) render(clock, nodes, selected.timeline);
      else detach();
      advance(clock);
      trackNextCue(clock, nodes);
    }

    MS.ready.then(() => {
      update();
      setInterval(update, 160);
      document.addEventListener('fullscreenchange', update);
    });
  };
})();

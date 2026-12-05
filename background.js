importScripts('shared/settings.js', 'shared/private-storage.js', 'disney-catalog.js');
importScripts('shared/player-scripts.js');

const PLAYER_DATA_CONSENT = 'playerDataConsent';
const PLAYER_DATA_CONSENT_VERSION = 1;
const popupUrl = chrome.runtime.getURL('popup/popup.html');
const interfaceCatalogs = new Map();

function readInterfaceCatalog(language) {
  if (!interfaceCatalogs.has(language)) {
    const loading = fetch(chrome.runtime.getURL(`_locales/${language}/messages.json`))
      .then((response) => response.ok ? response.json() : null)
      .catch(() => null)
      .then((catalog) => {
        if (!catalog) interfaceCatalogs.delete(language);
        return catalog;
      });
    interfaceCatalogs.set(language, loading);
  }
  return interfaceCatalogs.get(language);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || message?.type !== 'msGetInterfaceCatalog' ||
      (message.language !== 'de' && message.language !== 'en')) return false;
  readInterfaceCatalog(message.language).then(sendResponse);
  return true;
});

const interfaceReady = MS_I18N.start(readInterfaceCatalog);
MS_I18N.onChange(() => updateBadge().catch(() => {}));

async function hasPlayerDataConsent() {
  const stored = await chrome.storage.local.get(PLAYER_DATA_CONSENT);
  return stored[PLAYER_DATA_CONSENT] === PLAYER_DATA_CONSENT_VERSION;
}

async function initializePlayerSettings() {
  const current = await chrome.storage.local.get(Object.keys(MS_DEFAULTS));
  const missing = {};
  for (const [key, value] of Object.entries(MS_DEFAULTS)) {
    if (!(key in current)) missing[key] = value;
  }
  if (Object.keys(missing).length) await chrome.storage.local.set(missing);
}

function samePlayerScript(current, expected) {
  const { world = 'ISOLATED', allFrames = false, runAt = 'document_idle', persistAcrossSessions = true } = current;
  return world === expected.world && allFrames === expected.allFrames && runAt === expected.runAt &&
    persistAcrossSessions === expected.persistAcrossSessions &&
    current.js?.length === expected.js.length && current.js.every((script, index) => script === expected.js[index]) &&
    current.matches?.length === expected.matches.length && current.matches.every((match) => expected.matches.includes(match));
}

let scriptSync = Promise.resolve();
function syncPlayerScripts({ grant = false, refresh = false } = {}) {
  const request = scriptSync.then(async () => {
    if (grant) await chrome.storage.local.set({ [PLAYER_DATA_CONSENT]: PLAYER_DATA_CONSENT_VERSION });
    const granted = await hasPlayerDataConsent();
    const registered = await chrome.scripting.getRegisteredContentScripts();
    const knownIds = new Set(MS_PLAYER_SCRIPTS.map(({ id }) => id));
    const obsoleteIds = registered.filter(({ id }) => !granted || !knownIds.has(id)).map(({ id }) => id);
    if (obsoleteIds.length) await chrome.scripting.unregisterContentScripts({ ids: obsoleteIds });
    if (!granted) return 'required';

    if (grant || refresh) await initializePlayerSettings();
    await preparePlaybackStorage();
    const registeredById = new Map(registered.map((script) => [script.id, script]));
    const missing = MS_PLAYER_SCRIPTS.filter(({ id }) => !registeredById.has(id));
    const changed = MS_PLAYER_SCRIPTS.filter((script) => {
      const current = registeredById.get(script.id);
      return current && !samePlayerScript(current, script);
    });
    if (changed.length) await chrome.scripting.updateContentScripts(changed);
    if (missing.length) await chrome.scripting.registerContentScripts(missing);
    return 'ready';
  });
  scriptSync = request.catch(() => {});
  return request;
}

function restorePlayerScripts() {
  syncPlayerScripts({ refresh: true }).then(updateBadge, updateBadge).catch(() => {});
}

chrome.runtime.onInstalled.addListener(restorePlayerScripts);
chrome.runtime.onStartup.addListener(restorePlayerScripts);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  const consent = changes[PLAYER_DATA_CONSENT];
  if (consent && consent.newValue !== PLAYER_DATA_CONSENT_VERSION) {
    syncPlayerScripts().then(updateBadge, updateBadge).catch(() => {});
  } else if (consent || 'enabled' in changes) {
    updateBadge().catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || sender.url !== popupUrl) return false;
  const grant = message?.type === 'msGrantPlayerConsent';
  if (!grant && message?.type !== 'msGetPlayerConsent') return false;
  syncPlayerScripts({ grant }).then((status) => sendResponse({ status }), () => sendResponse({ status: 'error' }));
  return true;
});

const SERVICE_URLS = chrome.runtime
  .getManifest()
  .host_permissions.filter((pattern) => !pattern.includes('static.crunchyroll.com'));

// Ziel für Kurzbefehle: Bei globalen Kurzbefehlen (z. B. aus einem Spiel heraus) ist der aktive
// Tab oft ein anderer, deshalb bevorzugt der Streaming-Tab, der gerade Ton abspielt.
async function findStreamingTab(commandTab) {
  const tabs = await chrome.tabs.query({ url: SERVICE_URLS });
  return (
    tabs.find((t) => t.audible) ||
    tabs.find((t) => t.id === commandTab?.id) ||
    tabs.find((t) => t.active) ||
    tabs[0]
  );
}

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (!await hasPlayerDataConsent().catch(() => false)) return;
  if (command === 'toggle-enabled') {
    const { enabled } = await chrome.storage.local.get({ enabled: MS_DEFAULTS.enabled });
    await chrome.storage.local.set({ enabled: !enabled });
    return;
  }
  const target = await findStreamingTab(tab);
  if (target?.id) chrome.tabs.sendMessage(target.id, { type: 'command', command }).catch(() => {});
});

async function updateBadge() {
  await interfaceReady;
  let enabled = false;
  if (await hasPlayerDataConsent()) ({ enabled } = await chrome.storage.local.get({ enabled: MS_DEFAULTS.enabled }));
  await chrome.action.setBadgeText({ text: enabled ? '' : MS_TEXT('badge_off') });
  await chrome.action.setBadgeBackgroundColor({ color: '#6b7280' });
}

// Crunchyroll stellt die Zeitmarken für Intro/Rückblick/Abspann/Vorschau als JSON bereit.
// Der Abruf läuft hier, weil static.crunchyroll.com aus dem Content Script heraus CORS-blockiert ist.
async function readCrunchySkipEvents(value) {
  if (!await hasPlayerDataConsent()) return [];
  const id = String(value || '');
  if (!/^[A-Z0-9]+$/i.test(id)) return [];
  const response = await fetch(`https://static.crunchyroll.com/skip-events/production/${id}.json`);
  const data = response.ok ? await response.json() : {};
  const segments = [];
  for (const [type, value] of Object.entries(data || {})) {
    if (!['intro', 'recap', 'credits', 'preview'].includes(type)) continue;
    const start = Number(value?.start);
    const end = Number(value?.end);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
      segments.push({ type, start, end });
    }
  }
  return segments.sort((a, b) => a.start - b.start);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== 'crSkipEvents' || sender.id !== chrome.runtime.id) return false;
  readCrunchySkipEvents(message.id).then(sendResponse, () => sendResponse([]));
  return true;
});

const diagnosticReasons = {
  waiting: ['no-player', 'no-timeline', 'identity-pending', 'ad'],
  unavailable: ['identity-unknown', 'clock-unavailable', 'markers-invalid', 'storage-unavailable'],
  disabled: ['auto-disabled', 'auto-intro-disabled', 'auto-out-disabled'],
  ready: ['ready', 'in-only', 'out-only', 'markers-incomplete', 'out-no-next', 'out-next-failed'],
};
const diagnosticActions = [null, 'set-in', 'set-out', 'remove-in', 'remove-out', 'save-failed',
  'in-skipped', 'in-undone', 'out-next-requested', 'out-paused'];
const diagnosticRequests = new Map();
const addonVersion = chrome.runtime.getManifest().version;

const diagnosticService = (value) => {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (!SERVICE_URLS.includes(`${url.origin}/*`)) return null;
  if (url.hostname === 'www.netflix.com') return 'netflix';
  if (url.hostname === 'www.crunchyroll.com') return 'crunchyroll';
  if (url.hostname.endsWith('.disneyplus.com')) return 'disney';
  return 'prime';
};

const diagnosticFallback = (reason, service = null) => ({
  service, status: 'unavailable', reason, lastAction: null, addonVersion, frame: 'none',
});

const activeDiagnosticTab = async (id) => {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab?.id === id && !tab.pendingUrl ? tab : null;
};

const acceptDiagnosticReport = ({ requestId, diagnostic, expectsVilos, vilosOwned }, sender) => {
  const request = diagnosticRequests.get(requestId);
  if (!request || sender.tab?.id !== request.tab.id ||
      (sender.documentLifecycle && sender.documentLifecycle !== 'active')) return;
  let url;
  try { url = new URL(sender.url); } catch { return; }
  if (sender.origin && url.origin !== sender.origin) return;
  const { service, status, reason, lastAction } = diagnostic || {};
  if (service !== request.service || typeof status !== 'string' || !Object.hasOwn(diagnosticReasons, status) ||
      !diagnosticReasons[status].includes(reason) || !diagnosticActions.includes(lastAction)) return;

  const record = {
    frameId: sender.frameId, documentId: sender.documentId,
    diagnostic: { service, status, reason, lastAction },
  };
  if (sender.frameId === 0 && url.origin === request.origin) {
    request.top ||= { ...record, expectsVilos: service === 'crunchyroll' && expectsVilos === true };
  } else if (service === 'crunchyroll' && Number.isInteger(sender.frameId) && sender.frameId > 0 &&
      vilosOwned === true && sender.origin === 'https://static.crunchyroll.com' &&
      url.pathname === '/vilos-v2/web/vilos/player.html') {
    request.vilos ||= record;
  }
  if (request.top && (!request.top.expectsVilos || request.vilos)) request.finish();
};

const confirmDiagnostic = (tabId, requestId, { documentId, frameId }) => new Promise((resolve) => {
  const timeout = setTimeout(() => resolve(false), 350);
  const finish = (confirmed) => {
    clearTimeout(timeout);
    resolve(confirmed === true);
  };
  chrome.tabs.sendMessage(tabId, { type: 'msMarkerDiagnosticConfirm', requestId }, documentId ? { documentId } : { frameId })
    .then(finish, () => finish(false));
});

async function getMarkerDiagnostic(tabId) {
  if (!await hasPlayerDataConsent()) return diagnosticFallback('consent-required');
  const tab = await activeDiagnosticTab(tabId);
  if (!tab) return diagnosticFallback('stale-tab');
  const service = diagnosticService(tab.url);
  if (!service) return diagnosticFallback('unsupported-tab');

  const requestId = crypto.randomUUID();
  let request;
  let timeout;
  try {
    await new Promise((finish) => {
      request = { tab, origin: new URL(tab.url).origin, service, finish };
      diagnosticRequests.set(requestId, request);
      timeout = setTimeout(finish, 380);
      chrome.tabs.sendMessage(tabId, { type: 'msMarkerDiagnosticProbe', requestId, expectedUrl: tab.url }, { frameId: 0 })
        .then((accepted) => { if (accepted !== true) finish(); }, finish);
    });
  } finally {
    clearTimeout(timeout);
    diagnosticRequests.delete(requestId);
  }

  const { top, vilos } = request;
  const useVilos = top?.expectsVilos && vilos && ['no-player', 'no-timeline', 'clock-unavailable'].includes(top.diagnostic.reason);
  const confirmations = top ? [confirmDiagnostic(tabId, requestId, top)] : [];
  if (useVilos) confirmations.push(confirmDiagnostic(tabId, requestId, vilos));
  const confirmed = await Promise.all(confirmations);
  const current = await activeDiagnosticTab(tabId);
  if (!current || current.url !== tab.url || confirmed.some((value) => !value)) return diagnosticFallback('stale-tab', service);
  if (!top) return diagnosticFallback('no-response', service);
  const chosen = useVilos ? vilos : top;
  return { ...chosen.diagnostic, addonVersion, frame: useVilos ? 'vilos' : 'top' };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  if (message?.type === 'msMarkerDiagnosticReport') {
    acceptDiagnosticReport(message, sender);
  } else if (message?.type === 'msGetMarkerDiagnostic' && sender.url === popupUrl) {
    if (!Number.isSafeInteger(message.tabId) || message.tabId < 1) sendResponse(diagnosticFallback('unsupported-tab'));
    else getMarkerDiagnostic(message.tabId).then(sendResponse, () => sendResponse(diagnosticFallback('no-response')));
    return true;
  }
  return false;
});

const playbackWrites = new Map();
const validMarkerKey = (key, kind) => {
  if (typeof key !== 'string') return false;
  const [namespace, service, ...ids] = key.split(':');
  return namespace === kind && ['netflix', 'prime', 'disney', 'crunchyroll'].includes(service) &&
    ids.length === (kind === 'ms-markers-v1' ? 2 : 3) && ids.every((id) => /^[\w.%!~*'()-]{1,250}$/.test(id));
};

let playbackStorageReady;
function preparePlaybackStorage() {
  playbackStorageReady ??= MS_PRIVATE_STORAGE.migrate((key) => key === 'stats' ||
    validMarkerKey(key, 'ms-markers-v1') || validMarkerKey(key, 'ms-marker-skips-v1')).catch((error) => {
    playbackStorageReady = undefined;
    throw error;
  });
  return playbackStorageReady;
}

const withPlaybackStorage = async (operation) => {
  if (!await hasPlayerDataConsent()) throw new Error('Zustimmung fehlt');
  await preparePlaybackStorage();
  return operation();
};

const updatePlaybackRecord = (key, update) => {
  const pending = (playbackWrites.get(key) || Promise.resolve()).catch(() => {}).then(() => withPlaybackStorage(async () => {
    const stored = await MS_PRIVATE_STORAGE.read(key);
    const value = update(stored.value);
    if (value !== stored.value) await MS_PRIVATE_STORAGE.write(key, value);
    return value;
  }));
  playbackWrites.set(key, pending);
  const release = () => { if (playbackWrites.get(key) === pending) playbackWrites.delete(key); };
  pending.then(release, release);
  return pending;
};

const MAX_SKIP_RANGES_PER_TYPE = 16;
const SKIP_RANGE_TOLERANCE = 1;
const pendingEpisodeSkips = new Map();

const validSkipRange = (range) => ['intro', 'recap', 'credits', 'preview', 'markerIn', 'markerOut'].includes(range?.type) &&
  Number.isFinite(range.start) && range.start >= 0 && Number.isFinite(range.end) && range.end > range.start;

function saveSkipRange(stored, segment) {
  // Frühere Versionen haben einen Bereich pro Typ als Objekt gespeichert.
  const ranges = Object.values(stored || {}).filter(validSkipRange);
  const index = ranges.findIndex((range) => range.type === segment.type &&
    Math.abs(range.end - segment.end) <= SKIP_RANGE_TOLERANCE &&
    range.start < segment.end && segment.start < range.end);
  if (index >= 0) {
    const previous = ranges[index];
    if (segment.start >= previous.start - SKIP_RANGE_TOLERANCE) return stored;
    ranges[index] = { ...previous, start: segment.start };
    return ranges;
  }

  const sameType = ranges.filter((range) => range.type === segment.type);
  if (sameType.length >= MAX_SKIP_RANGES_PER_TYPE) ranges.splice(ranges.indexOf(sameType[0]), 1);
  ranges.push({ type: segment.type, start: segment.start, end: segment.end });
  return ranges;
}

function episodeSkipScope(sender, service) {
  if (!Number.isInteger(sender.tab?.id) || !sender.documentId ||
      (sender.documentLifecycle && sender.documentLifecycle !== 'active')) return null;
  if (sender.frameId === 0 && diagnosticService(sender.url) === service) return `${sender.tab.id}:${service}:top`;
  if (service === 'crunchyroll' && sender.frameId > 0 && sender.origin === 'https://static.crunchyroll.com' &&
      diagnosticService(sender.tab.url) === service &&
      /^https:\/\/static\.crunchyroll\.com\/vilos-v2\/web\/vilos\/player\.html(?:[?#]|$)/.test(sender.url)) {
    return `${sender.tab.id}:${service}:vilos`;
  }
  return null;
}

function trackEpisodeSkip(message, sender) {
  const { type, key, next, ticket, segment, requestedAt, naturalEndAt } = message;
  if (!validMarkerKey(key, 'ms-marker-skips-v1')) return;
  const [, service, seriesId, , episodeId] = key.split(':');
  const scope = episodeSkipScope(sender, service);
  if (!scope) return;
  const pending = pendingEpisodeSkips.get(scope);
  const now = Date.now();
  if (type === 'msStageEpisodeSkip') {
    if (!/^[\w-]{36}$/.test(ticket) || typeof next !== 'string' ||
        !validMarkerKey(`ms-marker-skips-v1:${service}:${seriesId}:next:${next}`, 'ms-marker-skips-v1') ||
        next === episodeId || !validSkipRange(segment) || !['credits', 'markerOut'].includes(segment.type) ||
        !Number.isFinite(requestedAt) || Math.abs(requestedAt - now) > 2000 ||
        !Number.isFinite(naturalEndAt) || naturalEndAt <= requestedAt) return;
    const staged = { ticket, key, seriesId, next, segment, document: sender.documentId, requestedAt, naturalEndAt };
    pendingEpisodeSkips.set(scope, staged);
    setTimeout(() => {
      if (pendingEpisodeSkips.get(scope) === staged) pendingEpisodeSkips.delete(scope);
    }, 15000);
  } else if (pending && type === 'msCancelEpisodeSkip') {
    if (pending.ticket === ticket && pending.document === sender.documentId) pendingEpisodeSkips.delete(scope);
  } else if (pending && pending.document !== sender.documentId &&
      Number.isFinite(message.documentStartedAt) && message.documentStartedAt >= pending.requestedAt &&
      message.documentStartedAt <= now && now - pending.requestedAt < 15000) {
    pendingEpisodeSkips.delete(scope);
    if (seriesId === pending.seriesId && episodeId === pending.next && message.documentStartedAt < pending.naturalEndAt) {
      return updatePlaybackRecord(pending.key, (stored) => saveSkipRange(stored, pending.segment));
    }
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  if (['msStageEpisodeSkip', 'msCancelEpisodeSkip', 'msConfirmEpisodeSkip'].includes(message?.type)) {
    const write = trackEpisodeSkip(message, sender);
    if (!write) return false;
    write.then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
    return true;
  }
  if (message?.type === 'msGetEpisodeMarkers') {
    const { marks, skips } = message;
    if (!validMarkerKey(marks, 'ms-markers-v1') || !validMarkerKey(skips, 'ms-marker-skips-v1') ||
        !skips.startsWith(`ms-marker-skips-v1${marks.slice('ms-markers-v1'.length)}:`)) return false;
    withPlaybackStorage(async () => {
      const [storedMarks, storedSkips] = await Promise.all([MS_PRIVATE_STORAGE.read(marks), MS_PRIVATE_STORAGE.read(skips)]);
      return { ok: true, marks: storedMarks, skips: storedSkips };
    }).then(sendResponse, () => sendResponse({ ok: false }));
    return true;
  }
  if (message?.type === 'msGetSkipStats') {
    withPlaybackStorage(() => MS_PRIVATE_STORAGE.read('stats'))
      .then((stats) => sendResponse({ ok: true, ...stats }), () => sendResponse({ ok: false }));
    return true;
  }
  let write;
  if (message?.type === 'msUpdateMarker' && validMarkerKey(message.key, 'ms-markers-v1')) {
    const { mark, value, duration } = message;
    if (!['in', 'out'].includes(mark) || (value !== null && (!Number.isFinite(value) || value < 0 ||
        !Number.isFinite(duration) || duration <= 0 || value > duration))) return false;
    write = updatePlaybackRecord(message.key, (stored) => {
      const updated = { ...stored };
      if (value === null) delete updated[mark];
      else updated[mark] = value;
      if (value !== null && Number.isFinite(updated.in) && Number.isFinite(updated.out) &&
          updated.in + updated.out >= duration) throw new RangeError('Ungültiger Markerbereich');
      return Object.keys(updated).length ? updated : null;
    });
  } else if (message?.type === 'msRecordMarkerSkip' && validMarkerKey(message.key, 'ms-marker-skips-v1')) {
    const { segment } = message;
    if (!validSkipRange(segment)) return false;
    write = updatePlaybackRecord(message.key, (stored) => saveSkipRange(stored, segment));
  } else if (message?.type === 'msRecordSkipStat' && MS_STAT_KEYS.includes(message.skipType)) {
    const { skipType } = message;
    write = updatePlaybackRecord('stats', (stored) => ({ ...stored, [skipType]: (stored?.[skipType] || 0) + 1 }));
  } else if (message?.type === 'msResetSkipStats') {
    write = updatePlaybackRecord('stats', () => null);
  } else {
    return false;
  }
  write.then((value) => sendResponse({ ok: true, value }), (error) =>
    sendResponse({ ok: false, range: error instanceof RangeError }));
  return true;
});

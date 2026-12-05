for (const select of document.querySelectorAll('select[data-actions]')) {
  for (const [value, label] of Object.entries(MS_KEY_ACTIONS)) {
    const option = new Option('', value);
    option.dataset.i18n = label;
    select.add(option);
  }
}

const NUMBER_LIMITS = { delay: [0, 10], seekShort: [1, 600], seekLong: [1, 600], doublePressMs: [150, 1000] };

const inputs = [...document.querySelectorAll('[data-key]:not([data-key="language"])')];
const options = document.getElementById('options');
const statsEl = document.getElementById('stats');
const languageSelect = document.getElementById('interface-language');
const languageFeedback = document.getElementById('language-feedback');
let storedLanguage = 'auto';
let languageRevision = 0;
let languageRequest = 0;
let latestStats;

function setMessage(node, key) {
  node.dataset.i18n = key;
  node.textContent = MS_TEXT(key);
}

function renderLanguage() {
  document.documentElement.lang = MS_I18N.language;
  for (const node of document.querySelectorAll('[data-i18n]')) {
    node.textContent = MS_TEXT(node.dataset.i18n);
  }
  for (const node of document.querySelectorAll('[data-i18n-title]')) {
    node.title = MS_TEXT(node.dataset.i18nTitle);
  }
  for (const node of document.querySelectorAll('[data-i18n-label]')) {
    node.setAttribute('aria-label', MS_TEXT(node.dataset.i18nLabel));
  }
  if (latestStats !== undefined) renderStats();
  if (currentDiagnostic) renderDiagnosticText(currentDiagnostic);
}

function showLanguagePreference(preference) {
  languageSelect.value = preference;
  languageSelect.value ||= 'auto';
  storedLanguage = languageSelect.value;
}

function watchLanguagePreference() {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.language) return;
    languageRevision++;
    showLanguagePreference(changes.language.newValue);
  });
  const initialRevision = languageRevision;
  return chrome.storage.local.get({ language: 'auto' }).then(({ language }) => {
    if (languageRevision === initialRevision) showLanguagePreference(language);
  }).catch(() => {});
}

languageSelect.addEventListener('change', async () => {
  const { value } = languageSelect;
  if (!['auto', 'de', 'en'].includes(value)) return;
  const request = ++languageRequest;
  languageFeedback.hidden = true;
  try {
    await chrome.storage.local.set({ language: value });
  } catch {
    if (request !== languageRequest) return;
    languageSelect.value = storedLanguage;
    setMessage(languageFeedback, 'popup_language_save_failed');
    languageFeedback.hidden = false;
  }
});

function renderStats() {
  if (latestStats === null) {
    statsEl.textContent = MS_TEXT('popup_stats_unavailable');
    return;
  }
  const parts = MS_STAT_KEYS.filter((key) => latestStats[key]).map((key) => {
    const count = latestStats[key];
    const label = MS_TEXT(`popup_stat_${key.toLowerCase()}${count === 1 ? '_one' : ''}`);
    return `${count} ${label}`;
  });
  statsEl.textContent = parts.length ? MS_TEXT('popup_stats_summary', parts.join(', ')) : MS_TEXT('popup_stats_empty');
}

function updateSettings() {
  chrome.storage.local.get(MS_DEFAULTS).then((stored) => {
    for (const input of inputs) {
      const value = stored[input.dataset.key];
      if (input.type === 'checkbox') input.checked = Boolean(value);
      else input.value = value;
    }
    options.classList.toggle('off', !stored.enabled);
  });
}

for (const input of inputs) {
  input.addEventListener('change', () => {
    const key = input.dataset.key;
    let value;
    if (input.type === 'checkbox') value = input.checked;
    else if (input.tagName === 'SELECT') value = input.value;
    else {
      const [min, max] = NUMBER_LIMITS[key];
      value = Math.min(max, Math.max(min, Math.round(Number(input.value) || MS_DEFAULTS[key])));
      input.value = value;
    }
    chrome.storage.local.set({ [key]: value });
    if (key === 'enabled') options.classList.toggle('off', !value);
  });
}

let statsStorageKey;
let statsRequest = 0;
async function updateStats() {
  const request = ++statsRequest;
  const result = await chrome.runtime.sendMessage({ type: 'msGetSkipStats' }).catch(() => null);
  if (request !== statsRequest) return;
  if (result?.ok) statsStorageKey = result.storageKey;
  latestStats = result?.ok ? result.value || {} : null;
  renderStats();
}

document.getElementById('reset').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'msResetSkipStats' }).catch(() => {});
  await updateStats();
});

function watchStats() {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const changed = statsStorageKey ? Object.hasOwn(changes, statsStorageKey) :
      Object.keys(changes).some((key) => key.startsWith(MS_PRIVATE_STORAGE_PREFIX));
    if (changed) updateStats();
  });
  updateStats();
}

const PROVIDER_NAMES = {
  netflix: 'Netflix', prime: 'Prime Video', disney: 'Disney+', crunchyroll: 'Crunchyroll',
};

const MARKER_REASONS = new Set([
  'ready', 'unsupported-tab', 'no-response', 'stale-tab', 'no-player', 'no-timeline', 'identity-pending', 'identity-unknown',
  'ad', 'in-only', 'out-only', 'markers-incomplete', 'markers-invalid', 'auto-disabled', 'auto-intro-disabled',
  'auto-out-disabled', 'out-no-next', 'out-next-failed', 'clock-unavailable', 'storage-unavailable',
]);

const MARKER_ACTIONS = new Set([
  'set-in', 'set-out', 'remove-in', 'remove-out', 'save-failed',
  'in-skipped', 'in-undone', 'out-next-requested', 'out-paused',
]);
const MARKER_STATES = new Set(['waiting', 'unavailable', 'ready', 'disabled']);
const markerStatus = document.getElementById('player-status');
const markerTitle = document.getElementById('player-status-title');
const markerHint = document.getElementById('player-status-hint');
const copyDiagnostic = document.getElementById('copy-diagnostic');
const copyFeedback = document.getElementById('copy-diagnostic-feedback');
let activeTabId = null;
let diagnosticRequest = 0;
let currentDiagnostic = null;

function renderDiagnosticText({ service, reason }) {
  const messagePrefix = `popup_status_${reason.replaceAll('-', '_')}`;
  const title = MS_TEXT(`${messagePrefix}_title`);
  markerTitle.textContent = service ? `${PROVIDER_NAMES[service]} · ${title}` : title;
  markerHint.textContent = MS_TEXT(`${messagePrefix}_hint`);
}

function renderMarkerDiagnostic(result) {
  const provider = Object.hasOwn(PROVIDER_NAMES, result?.service) ? result.service : null;
  const reason = MARKER_REASONS.has(result?.reason) ? result.reason : 'no-response';
  const status = MARKER_STATES.has(result?.status) ? result.status : 'unavailable';
  markerStatus.dataset.service = provider || '';
  markerStatus.dataset.status = status;
  markerStatus.dataset.reason = reason;
  markerStatus.dataset.frame = ['top', 'vilos'].includes(result?.frame) ? result.frame : 'none';
  const nextDiagnostic = {
    addonVersion: chrome.runtime.getManifest().version,
    service: provider,
    status,
    reason,
    lastAction: MARKER_ACTIONS.has(result?.lastAction) ? result.lastAction : null,
  };
  if (!currentDiagnostic || Object.keys(nextDiagnostic).some((key) => currentDiagnostic[key] !== nextDiagnostic[key])) {
    currentDiagnostic = nextDiagnostic;
    copyFeedback.hidden = true;
  }
  renderDiagnosticText(currentDiagnostic);
  copyDiagnostic.disabled = false;
}

function clearMarkerDiagnostic() {
  currentDiagnostic = null;
  copyDiagnostic.disabled = true;
  copyFeedback.hidden = true;
  markerStatus.dataset.status = 'waiting';
  delete markerStatus.dataset.service;
  delete markerStatus.dataset.reason;
  delete markerStatus.dataset.frame;
  markerTitle.textContent = MS_TEXT('popup_checking_player');
  markerHint.textContent = MS_TEXT('popup_active_tab_hint');
}

async function refreshMarkerDiagnostic(reset = false) {
  const request = ++diagnosticRequest;
  if (reset) clearMarkerDiagnostic();
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (request !== diagnosticRequest) return;
    if (tab?.id !== activeTabId) {
      activeTabId = tab?.id;
      clearMarkerDiagnostic();
    }
    if (activeTabId == null) {
      renderMarkerDiagnostic({ reason: 'unsupported-tab' });
      return;
    }
    const result = await chrome.runtime.sendMessage({ type: 'msGetMarkerDiagnostic', tabId: activeTabId });
    if (request === diagnosticRequest) renderMarkerDiagnostic(result);
  } catch {
    if (request === diagnosticRequest) renderMarkerDiagnostic({ reason: 'no-response' });
  }
}

copyDiagnostic.addEventListener('click', async () => {
  const snapshot = currentDiagnostic;
  if (!snapshot) return;
  let messageKey;
  try {
    await navigator.clipboard.writeText(JSON.stringify(snapshot, null, 2));
    messageKey = 'popup_diagnostic_copied';
  } catch {
    messageKey = 'popup_diagnostic_copy_failed';
  }
  if (currentDiagnostic !== snapshot) return;
  setMessage(copyFeedback, messageKey);
  copyFeedback.hidden = false;
});

const privacyConsent = document.getElementById('privacy-consent');
const acceptPlayerData = document.getElementById('accept-player-data');
const consentFeedback = document.getElementById('player-consent-feedback');

function startApprovedPopup(justGranted) {
  privacyConsent.hidden = true;
  document.getElementById('auto-skip-switch').hidden = false;
  document.getElementById('playback-stats').hidden = false;
  const reloadNotice = document.getElementById('player-consent-reload');
  reloadNotice.hidden = !justGranted;
  if (justGranted) reloadNotice.focus();
  markerStatus.hidden = false;
  options.hidden = false;
  updateSettings();
  watchStats();

  chrome.tabs.onActivated.addListener(() => refreshMarkerDiagnostic(true));
  chrome.tabs.onUpdated.addListener((tabId, change) => {
    if (tabId === activeTabId && (change.url || change.status)) refreshMarkerDiagnostic(true);
  });
  setInterval(() => refreshMarkerDiagnostic(), 1400);
  refreshMarkerDiagnostic();
}

async function checkPlayerConsent(grant = false) {
  acceptPlayerData.disabled = true;
  consentFeedback.hidden = true;
  let status;
  try {
    const result = await chrome.runtime.sendMessage({ type: grant ? 'msGrantPlayerConsent' : 'msGetPlayerConsent' });
    status = result?.status;
  } catch {
    status = 'error';
  }
  if (status === 'ready') {
    startApprovedPopup(grant);
    return;
  }
  privacyConsent.hidden = false;
  acceptPlayerData.disabled = false;
  if (status !== 'required') {
    setMessage(consentFeedback, 'popup_activation_failed');
    consentFeedback.hidden = false;
  }
}

acceptPlayerData.addEventListener('click', (event) => {
  if (event.isTrusted && !acceptPlayerData.disabled) checkPlayerConsent(true);
});
MS_I18N.onChange(renderLanguage);
Promise.all([watchLanguagePreference(), MS_I18N.start()]).then(() => {
  renderLanguage();
  languageSelect.disabled = false;
  checkPlayerConsent();
});

for (const select of document.querySelectorAll('select[data-actions]')) {
  for (const [value, label] of Object.entries(MS_KEY_ACTIONS)) select.add(new Option(label, value));
}

const NUMBER_LIMITS = { delay: [0, 10], seekShort: [1, 600], seekLong: [1, 600], doublePressMs: [150, 1000] };

const inputs = [...document.querySelectorAll('[data-key]')];
const options = document.getElementById('options');
const statsEl = document.getElementById('stats');

const STAT_LABELS = {
  intro: 'Intros',
  recap: 'Rückblicke',
  credits: 'Abspanne',
  preview: 'Vorschauen',
  stillWatching: 'Nachfragen',
};

function renderStats(stats = {}) {
  const parts = MS_STAT_KEYS.filter((k) => stats[k]).map((k) => `${stats[k]} ${STAT_LABELS[k]}`);
  statsEl.textContent = parts.length ? `Übersprungen: ${parts.join(', ')}` : 'Noch nichts übersprungen';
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
  if (!result?.ok) {
    statsEl.textContent = 'Skip-Zähler nicht verfügbar';
    return;
  }
  statsStorageKey = result.storageKey;
  renderStats(result.value || {});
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

const MARKER_STATUS_LABELS = {
  ready: ['Marker bereit', 'Setze oder bearbeite IN und OUT am Player.'],
  'unsupported-tab': ['Kein unterstützter Streaming-Tab', 'Öffne eine Folge bei Netflix, Prime Video, Disney+ oder Crunchyroll.'],
  'no-response': ['Playerstatus ausstehend', 'Lade den Streaming-Tab neu, falls der Status ausbleibt.'],
  'stale-tab': ['Playerstatus ausstehend', 'Der aktive Tab wird erneut geprüft.'],
  'no-player': ['Kein aktiver Player', 'Öffne eine Serienfolge.'],
  'no-timeline': ['Zeitleiste nicht sichtbar', 'Blende die Playersteuerung ein.'],
  'identity-pending': ['Folge wird zugeordnet', 'Warte, bis die Staffel erkannt wurde.'],
  'identity-unknown': ['Folge nicht eindeutig erkannt', 'Öffne die Folge über ihre Serien- oder Staffelseite.'],
  ad: ['Werbung läuft', 'Marker stehen nach der Werbung wieder bereit.'],
  'in-only': ['IN bereit', 'Beginnt die Wiedergabe vor IN, springt der Player zur Marke.'],
  'out-only': ['OUT bereit', 'Bei OUT verwendet der Player seine Funktion „Nächste Folge“.'],
  'markers-incomplete': ['Keine Marker gesetzt', 'Setze IN für den Startsprung oder OUT für den Folgenwechsel.'],
  'markers-invalid': ['Marker passen nicht zur Folge', 'Setze die Marken innerhalb der Zeitleiste. Falls du IN nutzt, setze es vor OUT.'],
  'auto-disabled': ['Markerautomatik aus', 'Prüfe Auto-Skip und die Intro-/Abspann-Schalter des Dienstes.'],
  'auto-intro-disabled': ['IN-Automatik aus', 'Aktiviere Intro für diesen Dienst, um automatisch zu IN zu springen.'],
  'auto-out-disabled': ['OUT-Automatik aus', 'Aktiviere Abspann für diesen Dienst, um bei OUT weiterzuschalten.'],
  'out-no-next': ['Bei OUT pausiert', 'Wähle die nächste Folge im Player.'],
  'out-next-failed': ['Bei OUT pausiert', 'Der Folgenwechsel ist ausgeblieben. Wähle die nächste Folge im Player.'],
  'clock-unavailable': ['Wiedergabezeit fehlt', 'Warte, bis der Player die Folge geladen hat.'],
  'storage-unavailable': ['Marker konnten nicht geladen werden', 'Lade den Streaming-Tab neu und öffne das Popup erneut.'],
};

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

function renderMarkerDiagnostic(result) {
  const provider = Object.hasOwn(PROVIDER_NAMES, result?.service) ? result.service : null;
  const reason = Object.hasOwn(MARKER_STATUS_LABELS, result?.reason) ? result.reason : 'no-response';
  const status = MARKER_STATES.has(result?.status) ? result.status : 'unavailable';
  const [title, hint] = MARKER_STATUS_LABELS[reason];
  markerStatus.dataset.service = provider || '';
  markerStatus.dataset.status = status;
  markerStatus.dataset.reason = reason;
  markerStatus.dataset.frame = ['top', 'vilos'].includes(result?.frame) ? result.frame : 'none';
  markerTitle.textContent = provider ? `${PROVIDER_NAMES[provider]} · ${title}` : title;
  markerHint.textContent = hint;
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
  markerTitle.textContent = 'Player wird geprüft …';
  markerHint.textContent = 'Der Status bezieht sich auf den aktiven Tab.';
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
  let message;
  try {
    await navigator.clipboard.writeText(JSON.stringify(snapshot, null, 2));
    message = 'Diagnose kopiert.';
  } catch {
    message = 'Diagnose konnte nicht kopiert werden.';
  }
  if (currentDiagnostic !== snapshot) return;
  copyFeedback.textContent = message;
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
    consentFeedback.textContent = 'Die Aktivierung konnte nicht abgeschlossen werden. Versuche es erneut.';
    consentFeedback.hidden = false;
  }
}

acceptPlayerData.addEventListener('click', (event) => {
  if (event.isTrusted && !acceptPlayerData.disabled) checkPlayerConsent(true);
});
checkPlayerConsent();

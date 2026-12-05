// Runs in the service worker. Keep the key material in the extension's IndexedDB.
const MS_PRIVATE_STORAGE = (() => {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const migrationKey = 'ms-private-storage-migrated-v1';
  let keysPromise;

  const requestResult = (request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  async function loadKeys() {
    const opening = indexedDB.open('marathon-skipper-keys', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('keys');
    const database = await requestResult(opening);
    try {
      const stored = await requestResult(database.transaction('keys').objectStore('keys').get(1));
      if (stored) return stored;
      const [encryption, lookup] = await Promise.all([
        crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
        crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
      ]);
      const keys = { encryption, lookup };
      const transaction = database.transaction('keys', 'readwrite');
      await new Promise((resolve, reject) => {
        transaction.oncomplete = resolve;
        transaction.onabort = () => reject(transaction.error);
        transaction.objectStore('keys').add(keys, 1);
      });
      return keys;
    } finally {
      database.close();
    }
  }

  function getKeys() {
    keysPromise ??= loadKeys().catch((error) => {
      keysPromise = undefined;
      throw error;
    });
    return keysPromise;
  }

  const base64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
  const fromBase64 = (text) => Uint8Array.from(atob(text), (character) => character.charCodeAt(0));

  async function location(key) {
    const keys = await getKeys();
    const digest = new Uint8Array(await crypto.subtle.sign('HMAC', keys.lookup, encoder.encode(key)));
    return { keys, storageKey: MS_PRIVATE_STORAGE_PREFIX + base64(digest) };
  }

  async function read(key) {
    const { keys, storageKey } = await location(key);
    const { [storageKey]: stored } = await chrome.storage.local.get(storageKey);
    if (!stored) return { storageKey, value: null };
    const { iv, data } = stored;
    const plaintext = await crypto.subtle.decrypt({
      name: 'AES-GCM', iv: fromBase64(iv), additionalData: encoder.encode(storageKey),
    }, keys.encryption, fromBase64(data));
    return { storageKey, value: JSON.parse(decoder.decode(plaintext)) };
  }

  async function write(key, value) {
    const { keys, storageKey } = await location(key);
    if (value === null) {
      await chrome.storage.local.remove(storageKey);
    } else {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encrypted = await crypto.subtle.encrypt({
        name: 'AES-GCM', iv, additionalData: encoder.encode(storageKey),
      }, keys.encryption, encoder.encode(JSON.stringify(value)));
      await chrome.storage.local.set({ [storageKey]: { iv: base64(iv), data: base64(encrypted) } });
    }
  }

  async function migrate(usesPrivateStorage) {
    if ((await chrome.storage.local.get(migrationKey))[migrationKey]) return;
    const legacy = await chrome.storage.local.get(null);
    for (const [key, value] of Object.entries(legacy)) {
      if (!usesPrivateStorage(key)) continue;
      const existing = await read(key);
      if (existing.value === null && value !== null) await write(key, value);
      await chrome.storage.local.remove(key);
    }
    await chrome.storage.local.set({ [migrationKey]: true });
  }

  return { read, write, migrate };
})();

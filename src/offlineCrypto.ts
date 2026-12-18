export type EncryptedOfflineValue = {
  __offlineEncrypted: true;
  version: 1;
  iv: number[];
  ciphertext: number[];
};

const KEY_DB = 'hidayatul-adfal-device-keys';
const KEY_STORE = 'user-keys';

const openKeyDb = (): Promise<IDBDatabase> => new Promise((resolve, reject) => {
  if (typeof indexedDB === 'undefined' || !globalThis.crypto?.subtle) {
    reject(new Error('This browser does not support secure offline encryption. Connect to the internet and use a supported browser.'));
    return;
  }
  const request = indexedDB.open(KEY_DB, 1);
  request.onupgradeneeded = () => {
    if (!request.result.objectStoreNames.contains(KEY_STORE)) {
      request.result.createObjectStore(KEY_STORE, { keyPath: 'userId' });
    }
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error || new Error('Could not open secure offline key storage.'));
});

const getDeviceKey = async (userId: string, createIfMissing = true): Promise<CryptoKey> => {
  if (!userId) throw new Error('A signed-in account is required for offline encryption.');
  const db = await openKeyDb();
  try {
    const existing = await new Promise<CryptoKey | undefined>((resolve, reject) => {
      const tx = db.transaction(KEY_STORE, 'readonly');
      const request = tx.objectStore(KEY_STORE).get(userId);
      request.onsuccess = () => resolve(request.result?.key as CryptoKey | undefined);
      request.onerror = () => reject(request.error || new Error('Could not read the offline encryption key.'));
    });
    if (existing) return existing;
    if (!createIfMissing) throw new Error('The existing offline encryption key is missing.');

    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(KEY_STORE, 'readwrite');
        tx.objectStore(KEY_STORE).add({ userId, key, createdAt: Date.now() });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Could not save the offline encryption key.'));
        tx.onabort = () => reject(tx.error || new Error('Saving the offline encryption key was cancelled.'));
      });
      return key;
    } catch {
      // Another open tab may have created the account key first.
      const raced = await new Promise<CryptoKey | undefined>((resolve, reject) => {
        const tx = db.transaction(KEY_STORE, 'readonly');
        const request = tx.objectStore(KEY_STORE).get(userId);
        request.onsuccess = () => resolve(request.result?.key as CryptoKey | undefined);
        request.onerror = () => reject(request.error || new Error('Could not read the offline encryption key.'));
      });
      if (raced) return raced;
      throw new Error('The offline encryption key could not be stored. No offline data was changed.');
    }
  } finally {
    db.close();
  }
};

export const isEncryptedOfflineValue = (value: unknown): value is EncryptedOfflineValue =>
  Boolean(value && typeof value === 'object' && (value as EncryptedOfflineValue).__offlineEncrypted === true &&
    (value as EncryptedOfflineValue).version === 1 && Array.isArray((value as EncryptedOfflineValue).iv) &&
    Array.isArray((value as EncryptedOfflineValue).ciphertext));

export const encryptOfflineValue = async (userId: string, value: unknown): Promise<EncryptedOfflineValue> => {
  const key = await getDeviceKey(userId);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(value));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  return {
    __offlineEncrypted: true,
    version: 1,
    iv: Array.from(iv),
    ciphertext: Array.from(new Uint8Array(encrypted)),
  };
};

export const decryptOfflineValue = async <T,>(userId: string, value: EncryptedOfflineValue): Promise<T> => {
  try {
    const key = await getDeviceKey(userId, false);
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(value.iv) },
      key,
      new Uint8Array(value.ciphertext),
    );
    return JSON.parse(new TextDecoder().decode(plaintext)) as T;
  } catch {
    throw new Error('This device could not unlock its encrypted offline data. Keep the device data intact, sign in to the same account, and reconnect before trying again. Do not clear browser storage.');
  }
};

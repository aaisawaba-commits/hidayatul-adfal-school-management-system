import { decryptOfflineValue, encryptOfflineValue, isEncryptedOfflineValue } from './offlineCrypto';
type CacheRecord = { key: string; userId: string; value: unknown; savedAt: number };
export type OfflineWrite = {
  id: string;
  userId: string;
  method: 'PUT' | 'POST';
  path: string;
  body: Record<string, unknown>;
  createdAt: number;
  baseUpdatedAt?: string | null;
  baseSnapshot?: Record<string, unknown>;
  syncAttempts?: number;
  lastSyncAttemptAt?: number;
  lastSyncError?: string;
};

const DB_NAME = 'hidayatul-adfal-offline';
const DB_VERSION = 2;
const CACHE_STORE = 'api-cache';
const QUEUE_STORE = 'write-queue';
const SYNC_LOCK_STORE = 'sync-lock';

const openDb = (): Promise<IDBDatabase> => new Promise((resolve, reject) => {
  if (typeof indexedDB === 'undefined') {
    reject(new Error('Offline storage is not available in this browser.'));
    return;
  }
  const request = indexedDB.open(DB_NAME, DB_VERSION);
  request.onupgradeneeded = () => {
    const db = request.result;
    if (!db.objectStoreNames.contains(CACHE_STORE)) {
      const store = db.createObjectStore(CACHE_STORE, { keyPath: 'key' });
      store.createIndex('userId', 'userId', { unique: false });
    }
    if (!db.objectStoreNames.contains(QUEUE_STORE)) {
      const store = db.createObjectStore(QUEUE_STORE, { keyPath: 'id' });
      store.createIndex('userId', 'userId', { unique: false });
    }
    if (!db.objectStoreNames.contains(SYNC_LOCK_STORE)) {
      db.createObjectStore(SYNC_LOCK_STORE, { keyPath: 'id' });
    }
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error || new Error('Could not open offline storage.'));
});

const withStore = async <T,>(storeName: string, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, mode);
    const request = run(transaction.objectStore(storeName));
    let result: T | undefined;
    request.onsuccess = () => { result = request.result; };
    request.onerror = () => reject(request.error || new Error('Offline storage request failed.'));
    transaction.oncomplete = () => { db.close(); resolve(result as T); };
    transaction.onerror = () => { db.close(); reject(transaction.error || new Error('Offline storage transaction failed.')); };
    transaction.onabort = () => { db.close(); reject(transaction.error || new Error('Offline storage transaction was aborted.')); };
  });
};

export type OfflineStorageEstimate = { usage: number | null; quota: number | null; percentUsed: number | null };

export const getOfflineStorageEstimate = async (): Promise<OfflineStorageEstimate | null> => {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
  try {
    const estimate = await navigator.storage.estimate();
    const usage = typeof estimate.usage === 'number' ? estimate.usage : null;
    const quota = typeof estimate.quota === 'number' ? estimate.quota : null;
    return {
      usage,
      quota,
      percentUsed: usage !== null && quota !== null && quota > 0 ? Math.min(100, Math.round((usage / quota) * 100)) : null,
    };
  } catch {
    return null;
  }
};

export type OfflineCacheSummary = { count: number; latestSavedAt: number | null };

export const getOfflineCacheSummary = async (userId: string): Promise<OfflineCacheSummary> => {
  const records = await withStore<CacheRecord[]>(CACHE_STORE, 'readonly', store => store.index('userId').getAll(userId));
  return { count: records.length, latestSavedAt: records.reduce((latest, record) => Math.max(latest, record.savedAt || 0), 0) || null };
};

export const readOfflineCache = async <T,>(key: string, userId: string): Promise<T | null> => {
  if (!userId || !key.startsWith(userId + ':')) return null;
  const record = await withStore<any>(CACHE_STORE, 'readonly', store => store.get(key));
  if (!record || record.userId !== userId || !record.key.startsWith(userId + ':')) return null;
  if (isEncryptedOfflineValue(record.encryptedValue)) {
    return await decryptOfflineValue<T>(userId, record.encryptedValue);
  }
  // One-time, non-destructive migration of legacy plaintext cache records.
  const value = record.value as T;
  const encryptedValue = await encryptOfflineValue(userId, value);
  await withStore(CACHE_STORE, 'readwrite', store => store.put({
    key: record.key, userId, savedAt: record.savedAt || Date.now(), encryptedValue,
  }));
  return value;
};

export const writeOfflineCache = async (record: CacheRecord): Promise<void> => {
  if (!record.userId || !record.key.startsWith(record.userId + ':')) {
    throw new Error('Offline cache ownership could not be verified.');
  }
  const encryptedValue = await encryptOfflineValue(record.userId, record.value);
  await withStore(CACHE_STORE, 'readwrite', store => store.put({
    key: record.key, userId: record.userId, savedAt: record.savedAt, encryptedValue,
  }));
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('school-offline-cache-updated', { detail: { userId: record.userId } }));
};

export const enqueueOfflineWrite = async (write: OfflineWrite): Promise<void> => {
  if (!write.userId || !write.id) throw new Error('Offline change is missing its account owner.');
  const { id, userId, createdAt } = write;
  const encryptedPayload = await encryptOfflineValue(userId, write);
  await withStore(QUEUE_STORE, 'readwrite', store => store.put({ id, userId, createdAt, encryptedPayload }));
};

export const listOfflineWrites = async (userId: string): Promise<OfflineWrite[]> => {
  if (!userId) return [];
  const records = await withStore<any[]>(QUEUE_STORE, 'readonly', store => store.index('userId').getAll(userId));
  const result: OfflineWrite[] = [];
  for (const record of records.filter(item => item.userId === userId)) {
    if (isEncryptedOfflineValue(record.encryptedPayload)) {
      result.push(await decryptOfflineValue<OfflineWrite>(userId, record.encryptedPayload));
    } else {
      // Preserve pending writes and migrate them in place; never discard queue entries.
      const legacy = record as OfflineWrite;
      const { id, userId: owner, createdAt } = legacy;
      const encryptedPayload = await encryptOfflineValue(userId, legacy);
      await withStore(QUEUE_STORE, 'readwrite', store => store.put({ id, userId: owner, createdAt, encryptedPayload }));
      result.push(legacy);
    }
  }
  return result;
};

export const removeOfflineWrite = async (id: string, userId: string): Promise<void> => {
  if (!id || !userId) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(QUEUE_STORE, 'readwrite');
    const store = tx.objectStore(QUEUE_STORE);
    const request = store.get(id);
    request.onsuccess = () => {
      const record = request.result as OfflineWrite | undefined;
      if (record?.userId === userId) store.delete(id);
    };
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error('Could not remove the synced offline change.')); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('Removing the offline change was cancelled.')); };
  });
};

export const updateOfflineWrite = async (write: OfflineWrite): Promise<void> => {
  if (!write.userId || !write.id) throw new Error('Offline change is missing its account owner.');
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(QUEUE_STORE, 'readwrite');
    const store = tx.objectStore(QUEUE_STORE);
    const request = store.get(write.id);
    request.onsuccess = () => {
      const existing = request.result as OfflineWrite | undefined;
      if (existing && existing.userId !== write.userId) {
        tx.abort();
        return;
      }
      const { id, userId, createdAt } = write;
      void encryptOfflineValue(userId, write).then(encryptedPayload => {
        store.put({ id, userId, createdAt, encryptedPayload });
      }).catch(() => { try { tx.abort(); } catch { /* transaction already finished */ } });
    };
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error('Could not update the offline change.')); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('Offline change ownership check failed.')); };
  });
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('school-offline-sync-progress'));
};

export const countOfflineWrites = async (userId: string): Promise<number> => {
  return await withStore<number>(QUEUE_STORE, 'readonly', store => store.index('userId').count(userId));
};

export const clearUserOfflineCache = async (userId: string): Promise<void> => {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(CACHE_STORE, 'readwrite');
    const request = tx.objectStore(CACHE_STORE).index('userId').openCursor(IDBKeyRange.only(userId));
    request.onsuccess = () => {
      const cursor = request.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error('Could not clear offline cache.')); };
  });
};


// Ask the browser to keep this app's offline database available between sessions.
export const requestPersistentOfflineStorage = async (): Promise<boolean | null> => {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return null;
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
};


// IndexedDB-backed cross-tab lock for browsers that do not support Web Locks.
// Read/write transactions serialize lock acquisition across tabs on the same device.
export const withOfflineSyncLock = async (run: (isLockValid: () => boolean) => Promise<void>): Promise<boolean> => {
  const owner = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : String(Date.now()) + '-' + Math.random().toString(36).slice(2);
  const lockId = 'global-offline-sync';
  const leaseMs = 300_000;
  let lockLost = false;

  const acquireOrRenew = async (allowExpired: boolean): Promise<boolean> => {
    const db = await openDb();
    return await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction(SYNC_LOCK_STORE, 'readwrite');
      const store = tx.objectStore(SYNC_LOCK_STORE);
      const request = store.get(lockId);
      let acquired = false;
      request.onsuccess = () => {
        const current = request.result as { id: string; owner: string; expiresAt: number } | undefined;
        const now = Date.now();
        if (current?.owner === owner || !current || (allowExpired && current.expiresAt <= now)) {
          store.put({ id: lockId, owner, expiresAt: now + leaseMs });
          acquired = true;
        }
      };
      request.onerror = () => { try { tx.abort(); } catch { /* transaction already finished */ } };
      tx.oncomplete = () => { db.close(); resolve(acquired); };
      tx.onerror = () => { db.close(); reject(tx.error || new Error('Could not coordinate offline sync between tabs.')); };
      tx.onabort = () => { db.close(); reject(tx.error || new Error('Offline sync lock transaction was aborted.')); };
    });
  };

  const release = async (): Promise<void> => {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SYNC_LOCK_STORE, 'readwrite');
      const store = tx.objectStore(SYNC_LOCK_STORE);
      const request = store.get(lockId);
      request.onsuccess = () => {
        const current = request.result as { id: string; owner: string } | undefined;
        if (current?.owner === owner) store.delete(lockId);
      };
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error || new Error('Could not release offline sync lock.')); };
      tx.onabort = () => { db.close(); reject(tx.error || new Error('Offline sync lock release was aborted.')); };
    });
  };

  if (!await acquireOrRenew(true)) return false;
  const heartbeat = window.setInterval(() => {
    void acquireOrRenew(false).then(renewed => {
      if (!renewed) lockLost = true;
    }).catch(error => {
      lockLost = true;
      console.warn('Offline sync lock renewal failed; this tab will stop before processing another queued record:', error);
    });
  }, 20_000);
  try {
    await run(() => !lockLost);
    return true;
  } finally {
    window.clearInterval(heartbeat);
    await release();
  }
};

export const restoreOfflineWrites = async (userId: string, value: unknown): Promise<number> => {
  if (!Array.isArray(value)) throw new Error('The backup file does not contain a valid list of records.');
  const valid = value.filter((item): item is OfflineWrite => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    const write = item as Partial<OfflineWrite>;
    if (typeof write.id !== 'string' || !write.id || write.id.length > 512 ||
        typeof write.userId !== 'string' || write.userId !== userId ||
        typeof write.path !== 'string' || write.path.length > 256 ||
        !write.body || typeof write.body !== 'object' || Array.isArray(write.body) ||
        typeof write.createdAt !== 'number' || !Number.isFinite(write.createdAt) || write.createdAt < 0) {
      return false;
    }

    // Only accept the exact API/method combinations produced by this app's
    // offline queue. A hand-edited backup must not introduce other requests.
    const allowedPost = write.method === 'POST' &&
      (write.path === '/api/students' || write.path === '/api/results');
    const allowedPut = write.method === 'PUT' && (
      write.path === '/api/attendance' ||
      /^\/api\/students\/[A-Za-z0-9_-]+$/.test(write.path) ||
      /^\/api\/results\/[A-Za-z0-9_-]+$/.test(write.path)
    );
    if (!allowedPost && !allowedPut) return false;

    if (write.baseUpdatedAt !== undefined &&
        write.baseUpdatedAt !== null && typeof write.baseUpdatedAt !== 'string') return false;
    if (write.baseSnapshot !== undefined &&
        (!write.baseSnapshot || typeof write.baseSnapshot !== 'object' || Array.isArray(write.baseSnapshot))) return false;
    return true;
  });
  if (valid.length !== value.length) {
    throw new Error('This backup contains invalid records or belongs to a different account. Nothing was imported.');
  }
  const db = await openDb();
  return await new Promise<number>((resolve, reject) => {
    const tx = db.transaction(QUEUE_STORE, 'readwrite');
    const store = tx.objectStore(QUEUE_STORE);
    let restored = 0;

    for (const write of valid) {
      const existing = store.get(write.id);
      existing.onsuccess = () => {
        // A backup must never replace a newer pending write already on this device.
        if (existing.result) return;
        void encryptOfflineValue(userId, { ...write, userId }).then(encryptedPayload => {
          const add = store.add({ id: write.id, userId, createdAt: write.createdAt, encryptedPayload });
          add.onsuccess = () => { restored += 1; };
          add.onerror = () => { try { tx.abort(); } catch { /* transaction already finished */ } };
        }).catch(() => { try { tx.abort(); } catch { /* transaction already finished */ } });
      };
    }

    tx.oncomplete = () => { db.close(); resolve(restored); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error('Could not restore the offline backup.')); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('Offline backup restore was aborted.')); };
  });
};

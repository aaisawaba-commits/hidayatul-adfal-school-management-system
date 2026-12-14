type CacheRecord = { key: string; userId: string; value: unknown; savedAt: number };
export type OfflineWrite = {
  id: string;
  userId: string;
  method: 'PUT' | 'POST';
  path: string;
  body: Record<string, unknown>;
  createdAt: number;
  baseUpdatedAt?: string | null;
};

const DB_NAME = 'hidayatul-adfal-offline';
const DB_VERSION = 1;
const CACHE_STORE = 'api-cache';
const QUEUE_STORE = 'write-queue';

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

export const readOfflineCache = async <T,>(key: string): Promise<T | null> => {
  const record = await withStore<CacheRecord | undefined>(CACHE_STORE, 'readonly', store => store.get(key));
  return record ? record.value as T : null;
};

export const writeOfflineCache = async (record: CacheRecord): Promise<void> => {
  await withStore(CACHE_STORE, 'readwrite', store => store.put(record));
};

export const enqueueOfflineWrite = async (write: OfflineWrite): Promise<void> => {
  await withStore(QUEUE_STORE, 'readwrite', store => store.put(write));
};

export const listOfflineWrites = async (userId: string): Promise<OfflineWrite[]> => {
  return await withStore<OfflineWrite[]>(QUEUE_STORE, 'readonly', store => store.index('userId').getAll(userId));
};

export const removeOfflineWrite = async (id: string): Promise<void> => {
  await withStore(QUEUE_STORE, 'readwrite', store => store.delete(id));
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

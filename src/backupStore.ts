import { decryptOfflineValue, encryptOfflineValue, isEncryptedOfflineValue } from './offlineCrypto';
type LocalBackup = {
  id: string;
  userId: string;
  createdAt: string;
  payload: any;
};

const DB_NAME = 'hidayatul-adfal-local-backups';
const DB_VERSION = 1;
const STORE = 'daily-backups';
const KEEP_BACKUPS = 7;

const openBackupDb = (): Promise<IDBDatabase> => new Promise((resolve, reject) => {
  if (typeof indexedDB === 'undefined') {
    reject(new Error('Local backup storage is not available in this browser.'));
    return;
  }
  const request = indexedDB.open(DB_NAME, DB_VERSION);
  request.onupgradeneeded = () => {
    const db = request.result;
    if (!db.objectStoreNames.contains(STORE)) {
      const store = db.createObjectStore(STORE, { keyPath: 'id' });
      store.createIndex('userId', 'userId', { unique: false });
    }
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error || new Error('Could not open local backup storage.'));
});

export const listLocalBackups = async (userId: string): Promise<LocalBackup[]> => {
  if (!userId) return [];
  const db = await openBackupDb();
  const raw = await new Promise<any[]>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).index('userId').getAll(userId);
    request.onsuccess = () => resolve((request.result as any[]).filter(item => item.userId === userId));
    request.onerror = () => reject(request.error || new Error('Could not read local backups.'));
    tx.oncomplete = () => db.close();
    tx.onerror = () => { db.close(); reject(tx.error || new Error('Could not read local backups.')); };
  });
  const backups: LocalBackup[] = [];
  for (const item of raw) {
    if (isEncryptedOfflineValue(item.encryptedPayload)) {
      backups.push({
        id: item.id, userId: item.userId, createdAt: item.createdAt,
        payload: await decryptOfflineValue(userId, item.encryptedPayload),
      });
    } else {
      // Migrate existing local backups in place without deleting their payload.
      const encryptedPayload = await encryptOfflineValue(userId, item.payload);
      const migrationDb = await openBackupDb();
      await new Promise<void>((resolve, reject) => {
        const tx = migrationDb.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put({ id: item.id, userId, createdAt: item.createdAt, encryptedPayload });
        tx.oncomplete = () => { migrationDb.close(); resolve(); };
        tx.onerror = () => { migrationDb.close(); reject(tx.error || new Error('Could not protect an existing local backup.')); };
        tx.onabort = () => { migrationDb.close(); reject(tx.error || new Error('Local backup protection was cancelled.')); };
      });
      backups.push({ id: item.id, userId, createdAt: item.createdAt, payload: item.payload });
    }
  }
  return backups.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
};

export const getLatestLocalBackup = async (userId: string): Promise<LocalBackup | null> => {
  const backups = await listLocalBackups(userId);
  return backups[0] || null;
};

export const saveLocalBackup = async (userId: string, payload: any): Promise<void> => {
  if (!userId) throw new Error('A signed-in account is required to save a local backup.');
  const createdAt = new Date().toISOString();
  const id = userId + ':' + createdAt.slice(0, 10);
  const encryptedPayload = await encryptOfflineValue(userId, payload);
  const db = await openBackupDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({ id, userId, createdAt, encryptedPayload });
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error('Could not save local backup.')); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('Local backup save was cancelled.')); };
  });
  const backups = await listLocalBackups(userId);
  const expired = backups.slice(KEEP_BACKUPS);
  if (expired.length) {
    const cleanupDb = await openBackupDb();
    await new Promise<void>((resolve, reject) => {
      const tx = cleanupDb.transaction(STORE, 'readwrite');
      const objectStore = tx.objectStore(STORE);
      expired.forEach(item => objectStore.delete(item.id));
      tx.oncomplete = () => { cleanupDb.close(); resolve(); };
      tx.onerror = () => { cleanupDb.close(); reject(tx.error || new Error('Could not trim old local backups.')); };
    });
  }
};

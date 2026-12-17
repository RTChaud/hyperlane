import type { SaveRecord, StorageBackend, StoreName } from './backend';

const DB_NAME = 'hyperlane';
const DB_VERSION = 1;

function promisify<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
  });
}

export class IndexedDbBackend implements StorageBackend {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private db(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          for (const name of ['games', 'records', 'meta']) {
            if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => db.close();
          resolve(db);
        };
        req.onerror = () => reject(req.error);
        req.onblocked = () => reject(new Error('Storage is blocked by another tab.'));
      });
      this.dbPromise.catch(() => {
        this.dbPromise = null;
      });
    }
    return this.dbPromise;
  }

  async get<T>(store: StoreName, key: string): Promise<T | undefined> {
    const db = await this.db();
    return (await promisify(db.transaction(store).objectStore(store).get(key))) as T | undefined;
  }

  async getAll<T>(store: StoreName): Promise<T[]> {
    const db = await this.db();
    return (await promisify(db.transaction(store).objectStore(store).getAll())) as T[];
  }

  async put(store: StoreName, key: string, value: unknown): Promise<void> {
    const db = await this.db();
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value, key);
    await txDone(tx);
  }

  async delete(store: StoreName, key: string): Promise<void> {
    const db = await this.db();
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(key);
    await txDone(tx);
  }

  async clear(store: StoreName): Promise<void> {
    const db = await this.db();
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).clear();
    await txDone(tx);
  }

  async putGameIfNewer(record: SaveRecord): Promise<boolean> {
    const db = await this.db();
    const tx = db.transaction('games', 'readwrite');
    const store = tx.objectStore('games');
    let written = false;
    const req = store.get(record.id);
    req.onsuccess = () => {
      const existing = req.result as SaveRecord | undefined;
      if (!existing || existing.revision < record.revision) {
        store.put(record, record.id);
        written = true;
      }
    };
    await txDone(tx);
    return written;
  }

  async putIfAbsent(store: StoreName, key: string, value: unknown): Promise<boolean> {
    const db = await this.db();
    const tx = db.transaction(store, 'readwrite');
    const os = tx.objectStore(store);
    let written = false;
    const req = os.get(key);
    req.onsuccess = () => {
      if (req.result === undefined) {
        os.put(value, key);
        written = true;
      }
    };
    await txDone(tx);
    return written;
  }
}

/** Ask the browser to keep our data (best effort). */
export async function requestPersistentStorage(): Promise<void> {
  try {
    if (navigator.storage && navigator.storage.persist) await navigator.storage.persist();
  } catch {
    /* not supported */
  }
}

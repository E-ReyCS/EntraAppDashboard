/** Tiny IndexedDB wrapper. All data stays in this browser. */
const DB_NAME = 'entra-app-dashboard';
const VERSION = 3;
export type StoreName = 'metadata' | 'snapshots' | 'agentOverrides' | 'baselines';

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('metadata')) db.createObjectStore('metadata');
      if (!db.objectStoreNames.contains('snapshots')) db.createObjectStore('snapshots');
      if (!db.objectStoreNames.contains('agentOverrides')) db.createObjectStore('agentOverrides');
      if (!db.objectStoreNames.contains('baselines')) db.createObjectStore('baselines');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then((db) => new Promise<T>((resolve, reject) => {
    const t = db.transaction(store, mode);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => resolve(r.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

export const idb = {
  get: <T>(store: StoreName, key: string) => tx<T | undefined>(store, 'readonly', (s) => s.get(key) as IDBRequest<T | undefined>),
  put: <T>(store: StoreName, key: string, value: T) => tx(store, 'readwrite', (s) => s.put(value, key)),
  del: (store: StoreName, key: string) => tx(store, 'readwrite', (s) => s.delete(key)),
  clear: (store: StoreName) => tx(store, 'readwrite', (s) => s.clear()),
  async entries<T>(store: StoreName): Promise<[string, T][]> {
    const [keys, values] = await Promise.all([
      tx<IDBValidKey[]>(store, 'readonly', (s) => s.getAllKeys()),
      tx<T[]>(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>),
    ]);
    return keys.map((k, i) => [String(k), values[i] as T]);
  },
};

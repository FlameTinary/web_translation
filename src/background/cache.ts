const DB_NAME = 'wt_translation_cache';
const DB_VERSION = 1;
const STORE_NAME = 'entries';
const DEFAULT_MAX_ENTRIES = 5000;

export interface CacheEntry {
  key: string;
  translation: string;
  lastAccess: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openCacheDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB unavailable'));
  }
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
          store.createIndex('lastAccess', 'lastAccess', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        reject(req.error ?? new Error('Failed to open IndexedDB'));
      };
    });
  }
  return dbPromise;
}

export async function makeCacheKey(
  model: string,
  targetLang: string,
  sourceText: string
): Promise<string> {
  const input = `${model}\0${targetLang}\0${sourceText}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(input);
    const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
    const bytes = new Uint8Array(hashBuffer);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    return hex;
  }
  // Deterministic fallback hash if subtle crypto is absent in test environment
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv-${(hash >>> 0).toString(16)}-${input.length}`;
}

export async function getCachedTranslations(keys: string[]): Promise<Map<string, string>> {
  const results = new Map<string, string>();
  if (keys.length === 0) return results;

  try {
    const db = await openCacheDb();
    const hitsToTouch: CacheEntry[] = [];
    const now = Date.now();

    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      let pending = keys.length;

      for (const key of keys) {
        const req = store.get(key);
        req.onsuccess = () => {
          const entry = req.result as CacheEntry | undefined;
          if (entry && typeof entry.translation === 'string') {
            results.set(key, entry.translation);
            hitsToTouch.push({ key, translation: entry.translation, lastAccess: now });
          }
          pending -= 1;
          if (pending === 0) resolve();
        };
        req.onerror = () => {
          pending -= 1;
          if (pending === 0) resolve();
        };
      }

      tx.onerror = () => resolve();
    });

    if (hitsToTouch.length > 0) {
      // Touch lastAccess asynchronously
      const touchTx = db.transaction(STORE_NAME, 'readwrite');
      const touchStore = touchTx.objectStore(STORE_NAME);
      for (const item of hitsToTouch) {
        touchStore.put(item);
      }
    }
  } catch {
    // Graceful degradation when IndexedDB is unavailable
  }

  return results;
}

export async function setCachedTranslations(
  entries: Array<{ key: string; translation: string }>,
  maxEntries = DEFAULT_MAX_ENTRIES
): Promise<void> {
  if (entries.length === 0) return;

  try {
    const db = await openCacheDb();
    const now = Date.now();

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);

      for (const entry of entries) {
        store.put({
          key: entry.key,
          translation: entry.translation,
          lastAccess: now,
        } satisfies CacheEntry);
      }

      const countReq = store.count();
      countReq.onsuccess = () => {
        const excess = countReq.result - maxEntries;
        if (excess > 0) {
          let removed = 0;
          const idx = store.index('lastAccess');
          const cursorReq = idx.openCursor(null, 'next');
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result;
            if (cursor && removed < excess) {
              cursor.delete();
              removed += 1;
              cursor.continue();
            }
          };
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore cache write errors
  }
}

export async function getCacheStats(): Promise<{ count: number }> {
  try {
    const db = await openCacheDb();
    return await new Promise<{ count: number }>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).count();
      req.onsuccess = () => resolve({ count: req.result });
      req.onerror = () => resolve({ count: 0 });
    });
  } catch {
    return { count: 0 };
  }
}

export async function clearCache(): Promise<void> {
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore
  }
}

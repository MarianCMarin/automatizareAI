// Salvare locală (IndexedDB): fișierele media și proiectul rămân pe telefon.
const DB_NAME = 'regizor-video';
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('media')) db.createObjectStore('media');
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    const r = fn(s);
    t.oncomplete = () => resolve(r && 'result' in r ? r.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const db = {
  putMedia: (id, blob) => tx('media', 'readwrite', s => s.put(blob, id)).catch(() => {}),
  // ca putMedia, dar spune dacă nu mai e loc pe telefon
  putStrict: (id, blob) => tx('media', 'readwrite', s => s.put(blob, id)).catch(() => { throw new Error('Nu mai e loc pe telefon pentru acest video'); }),
  getMedia: id => tx('media', 'readonly', s => s.get(id)).catch(() => null),
  delMedia: id => tx('media', 'readwrite', s => s.delete(id)).catch(() => {}),
  allMediaKeys: () => tx('media', 'readonly', s => s.getAllKeys()).catch(() => []),
  set: (k, v) => tx('kv', 'readwrite', s => s.put(v, k)).catch(() => {}),
  get: k => tx('kv', 'readonly', s => s.get(k)).catch(() => null),
};

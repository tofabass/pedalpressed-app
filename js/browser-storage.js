// Browser-only saving for the published copy, which has no server.
// IndexedDB rather than localStorage: flower cutouts can exceed localStorage's ~5 MB cap.
const DB_NAME = "pedalpressed";
const STORE_NAME = "state";
const STATE_KEY = "current";

export function usesBrowserStorage() {
  return typeof document !== "undefined"
    && document.documentElement?.dataset?.storage === "browser";
}

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function runTransaction(mode, action) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const request = action(tx.objectStore(STORE_NAME));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export function loadBrowserState() {
  return runTransaction("readonly", (states) => states.get(STATE_KEY));
}

export function saveBrowserState(state) {
  return runTransaction("readwrite", (states) => states.put(state, STATE_KEY));
}

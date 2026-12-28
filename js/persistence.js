import { validateSpecimen, validateState } from "./schema.js";
import { createPetalCanvas, createSeedData } from "./botanicals.js";
import { loadBrowserState, saveBrowserState, usesBrowserStorage } from "./browser-storage.js";

const SAVE_DEBOUNCE_MS = 600;
const KEEPALIVE_MAX_BYTES = 60 * 1024;
const SEED_IDS = new Set([
  "spec-poppy",
  "spec-cosmos",
  "spec-pansy",
  "spec-delph",
  "spec-lavender",
  "spec-fern"
]);

function stripCanvas(item) {
  if (!item || typeof item !== "object") return item;
  const { canvas, ...rest } = item;
  return rest;
}

function isCustomSpecimen(spec) {
  if (!spec || typeof spec !== "object") return false;
  return Boolean(spec.imageData) || !SEED_IDS.has(spec.id);
}

export function serializeStateForSave(storeOrState) {
  const raw = storeOrState && typeof storeOrState.toJSON === "function"
    ? storeOrState.toJSON()
    : storeOrState && typeof storeOrState.getState === "function"
      ? storeOrState.getState()
      : storeOrState;

  const { sheet, ...rest } = raw || {};
  const cleaned = {
    ...rest,
    specimens: Array.isArray(rest.specimens) ? rest.specimens.map(stripCanvas) : [],
    layers: Array.isArray(rest.layers) ? rest.layers.map(stripCanvas) : []
  };

  const validated = validateState(cleaned);
  return validated.ok ? validated.value : cleaned;
}

function canvasFromDataUrl(dataUrl) {
  return new Promise((resolve) => {
    if (typeof Image === "undefined" || typeof document === "undefined") {
      resolve(null);
      return;
    }
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth || img.width || 1;
      canvas.height = img.naturalHeight || img.height || 1;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      resolve(canvas);
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

export async function hydrateSavedState(rawState, extraSpecimens = [], options = {}) {
  const {
    withCanvas = typeof document !== "undefined",
    createCanvas,
    loadImageCanvas = canvasFromDataUrl
  } = options;

  const validated = validateState(rawState);
  const hasSavedContent = validated.ok && (
    validated.value.specimens.length > 0 || validated.value.layers.length > 0
  );

  const base = hasSavedContent
    ? validated.value
    : createSeedData({ withCanvas: false });

  const byId = new Map();
  const specimens = [];
  for (const spec of base.specimens) {
    byId.set(spec.id, spec);
    specimens.push({ ...spec });
  }

  if (Array.isArray(extraSpecimens)) {
    for (const rawSpec of extraSpecimens) {
      const validSpec = validateSpecimen(rawSpec);
      if (!validSpec.ok) continue;
      if (!byId.has(validSpec.value.id)) {
        byId.set(validSpec.value.id, validSpec.value);
        specimens.push({ ...validSpec.value });
      }
    }
  }

  if (withCanvas) {
    await Promise.all(specimens.map(async (spec) => {
      if (spec.canvas) return;
      if (spec.imageData) {
        const canvas = await loadImageCanvas(spec.imageData);
        if (canvas) spec.canvas = canvas;
      } else if (spec.shape) {
        spec.canvas = createPetalCanvas(spec, createCanvas);
      }
    }));
  }

  return {
    ...base,
    specimens
  };
}

export function initPersistence(studio) {
  const { store, signal, toast } = studio;
  const browserOnly = usesBrowserStorage();
  let saveTimer = null;
  let dirty = false;
  let destroyed = false;
  let lastSavedJson = "";
  const knownServerSpecimenIds = new Set();

  function clearSaveTimer() {
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
  }

  async function syncCustomSpecimens(specimens) {
    const customSpecs = specimens.filter(isCustomSpecimen);
    const customIds = new Set(customSpecs.map((s) => s.id));

    for (const spec of customSpecs) {
      if (knownServerSpecimenIds.has(spec.id)) continue;
      try {
        const res = await fetch("/api/specimens", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(stripCanvas(spec))
        });
        if (res.ok || res.status === 409) {
          knownServerSpecimenIds.add(spec.id);
        }
      } catch {
        // Offline or server unavailable; state.json still holds full specimens list.
      }
    }

    for (const id of [...knownServerSpecimenIds]) {
      if (customIds.has(id)) continue;
      try {
        const res = await fetch(`/api/specimens/${encodeURIComponent(id)}`, {
          method: "DELETE"
        });
        if (res.ok || res.status === 404) {
          knownServerSpecimenIds.delete(id);
        }
      } catch {
        // Ignore transient network errors.
      }
    }
  }

  async function flushSave({ keepalive = false } = {}) {
    clearSaveTimer();
    if (!dirty) return;

    const payload = serializeStateForSave(store);
    const body = JSON.stringify(payload);
    dirty = false;

    if (body === lastSavedJson) return;

    if (browserOnly) {
      try {
        await saveBrowserState(payload);
        lastSavedJson = body;
      } catch {
        dirty = true;
        toast?.("Could not save in this browser");
      }
      return;
    }

    try {
      const useKeepalive = keepalive && body.length <= KEEPALIVE_MAX_BYTES;
      const res = await fetch("/api/state", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body,
        ...(useKeepalive ? { keepalive: true } : {})
      });
      if (res.ok) {
        lastSavedJson = body;
      }
      if (!keepalive) {
        await syncCustomSpecimens(payload.specimens);
      }
    } catch {
      dirty = true;
    }
  }

  function scheduleSave() {
    if (destroyed) return;
    dirty = true;
    clearSaveTimer();
    saveTimer = setTimeout(() => {
      flushSave();
    }, SAVE_DEBOUNCE_MS);
  }

  const unsubscribe = store.subscribe((_, changeType) => {
    if (changeType === "hydrate") return;
    scheduleSave();
  });

  async function applySavedState(rawState, extraSpecimens = []) {
    const hydrated = await hydrateSavedState(rawState, extraSpecimens);
    if (destroyed) return;

    store.hydrate(hydrated);
    lastSavedJson = JSON.stringify(serializeStateForSave(store));
    dirty = false;
  }

  async function loadFromBrowser() {
    try {
      const saved = await loadBrowserState();
      if (saved && !destroyed) await applySavedState(saved);
    } catch {
      // Keep seed data when browser storage is unavailable.
    }
  }

  async function loadFromServer() {
    try {
      const [stateRes, specRes] = await Promise.all([
        fetch("/api/state"),
        fetch("/api/specimens")
      ]);
      if (destroyed) return;

      const rawState = stateRes.ok ? await stateRes.json() : null;
      const specBody = specRes.ok ? await specRes.json() : null;
      const extraSpecimens = specBody && Array.isArray(specBody.specimens)
        ? specBody.specimens
        : [];

      for (const s of extraSpecimens) {
        if (s && s.id) knownServerSpecimenIds.add(s.id);
      }

      await applySavedState(rawState, extraSpecimens);
    } catch {
      // Keep seed data when server is unreachable.
    }
  }

  if (browserOnly) loadFromBrowser();
  else loadFromServer();

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && dirty) {
        flushSave({ keepalive: true });
      }
    }, { signal });
  }

  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", () => {
      flushSave({ keepalive: true });
    }, { signal });
  }

  if (signal) {
    signal.addEventListener("abort", () => {
      destroyed = true;
      clearSaveTimer();
      unsubscribe();
    }, { once: true });
  }

  return {
    flushSave,
    destroy() {
      destroyed = true;
      clearSaveTimer();
      unsubscribe();
    }
  };
}

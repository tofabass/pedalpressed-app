import {
  SHEETS,
  MAT_TONES,
  MAX_SPECIMENS,
  MAX_LAYERS,
  createDefaultState,
  normalizeAngle,
  roundMm,
  isValidCoordMm,
  validateSpecimen,
  validateState
} from "./schema.js";

function stripCanvas(item) {
  const { canvas, ...serializable } = item;
  return serializable;
}

export function createStore(initialState) {
  let state = createDefaultState();
  const listeners = new Set();

  function notify(changeType) {
    const snapshot = getState();
    for (const listener of listeners) {
      listener(snapshot, changeType);
    }
  }

  function getState() {
    return {
      ...state,
      sheet: SHEETS[state.sheetId]
    };
  }

  function getSelectedLayer() {
    return state.layers.find((l) => l.id === state.selectedId) || null;
  }

  function hydrate(rawState) {
    const validated = validateState(rawState);
    if (!validated.ok) {
      throw new Error(validated.error);
    }
    const canvasBySpecId = new Map();
    if (Array.isArray(rawState.specimens)) {
      for (const s of rawState.specimens) {
        if (s && s.id && s.canvas) canvasBySpecId.set(s.id, s.canvas);
      }
    }

    state = {
      ...validated.value,
      specimens: validated.value.specimens.map((s) => {
        const canvas = canvasBySpecId.get(s.id);
        return canvas ? { ...s, canvas } : s;
      }),
      layers: validated.value.layers.map((l) => {
        const canvas = canvasBySpecId.get(l.specId);
        return canvas ? { ...l, canvas } : l;
      })
    };
    notify("hydrate");
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function setSheet(sheetId) {
    if (!SHEETS[sheetId] || state.sheetId === sheetId) return false;
    state.sheetId = sheetId;
    notify("sheet");
    return true;
  }

  function setMatTone(matTone) {
    if (!MAT_TONES[matTone] || state.matTone === matTone) return false;
    state.matTone = matTone;
    notify("matTone");
    return true;
  }

  function setShowGrid(showGrid) {
    const next = Boolean(showGrid);
    if (state.showGrid === next) return false;
    state.showGrid = next;
    notify("grid");
    return true;
  }

  function addSpecimen(input) {
    if (state.specimens.length >= MAX_SPECIMENS) {
      throw new Error(`Specimen limit reached (max ${MAX_SPECIMENS})`);
    }
    const validated = validateSpecimen(input);
    if (!validated.ok) {
      throw new Error(validated.error);
    }
    const specimen = input.canvas
      ? { ...validated.value, canvas: input.canvas }
      : validated.value;
    state.specimens.push(specimen);
    notify("specimens");
    return specimen;
  }

  function removeSpecimen(specId) {
    const idx = state.specimens.findIndex((s) => s.id === specId);
    if (idx < 0) return false;
    state.specimens.splice(idx, 1);
    notify("specimens");
    return true;
  }

  function addLayerFromSpecimen(specId, options = {}) {
    if (state.layers.length >= MAX_LAYERS) {
      throw new Error(`Layer limit reached (max ${MAX_LAYERS})`);
    }
    const spec = state.specimens.find((s) => s.id === specId);
    if (!spec) {
      throw new Error(`Unknown specimen: ${specId}`);
    }
    const sheet = SHEETS[state.sheetId];
    const xMm = options.xMm === undefined ? sheet.w / 2 : options.xMm;
    const yMm = options.yMm === undefined ? sheet.h / 2 : options.yMm;
    if (!isValidCoordMm(xMm) || !isValidCoordMm(yMm)) {
      throw new Error("Layer coordinates must be finite millimeter numbers");
    }

    // Petals are never rescaled: widthMm and heightMm stay locked to the specimen.
    const layer = {
      id: `layer-${state.nextId++}`,
      specId: spec.id,
      name: typeof options.name === "string" && options.name.trim() ? options.name.trim() : spec.name,
      species: spec.species,
      widthMm: spec.widthMm,
      heightMm: spec.heightMm,
      xMm: roundMm(xMm),
      yMm: roundMm(yMm),
      angle: normalizeAngle(options.angle || 0),
      flipX: Boolean(options.flipX),
      visible: true
    };
    if (spec.canvas) layer.canvas = spec.canvas;

    state.layers.push(layer);
    state.selectedId = layer.id;
    notify("layers");
    return layer;
  }

  function selectLayer(layerId) {
    const nextId = layerId && state.layers.some((l) => l.id === layerId) ? layerId : null;
    if (state.selectedId === nextId) return false;
    state.selectedId = nextId;
    notify("selection");
    return true;
  }

  function moveLayer(layerId, xMm, yMm) {
    const layer = state.layers.find((l) => l.id === layerId);
    if (!layer || !isValidCoordMm(xMm) || !isValidCoordMm(yMm)) return false;
    layer.xMm = roundMm(xMm);
    layer.yMm = roundMm(yMm);
    notify("layer:move");
    return true;
  }

  function rotateLayer(layerId, angle) {
    const layer = state.layers.find((l) => l.id === layerId);
    if (!layer || typeof angle !== "number" || !Number.isFinite(angle)) return false;
    layer.angle = normalizeAngle(angle);
    notify("layer:rotate");
    return true;
  }

  function flipLayer(layerId) {
    const layer = state.layers.find((l) => l.id === layerId);
    if (!layer) return false;
    layer.flipX = !layer.flipX;
    notify("layer:flip");
    return true;
  }

  function setLayerVisibility(layerId, visible) {
    const layer = state.layers.find((l) => l.id === layerId);
    if (!layer) return false;
    layer.visible = Boolean(visible);
    notify("layer:visibility");
    return true;
  }

  function setLayerSpecies(layerId, species) {
    const layer = state.layers.find((l) => l.id === layerId);
    if (!layer) return false;
    layer.species = typeof species === "string" && species.trim() ? species.trim() : "Untagged";
    notify("layer:species");
    return true;
  }

  function reorderLayer(layerId, delta) {
    const idx = state.layers.findIndex((l) => l.id === layerId);
    if (idx < 0 || !Number.isInteger(delta) || delta === 0) return false;
    const nextIdx = Math.max(0, Math.min(state.layers.length - 1, idx + delta));
    if (nextIdx === idx) return false;
    const [item] = state.layers.splice(idx, 1);
    state.layers.splice(nextIdx, 0, item);
    notify("layer:reorder");
    return true;
  }

  function removeLayer(layerId) {
    const idx = state.layers.findIndex((l) => l.id === layerId);
    if (idx < 0) return false;
    state.layers.splice(idx, 1);
    if (state.selectedId === layerId) {
      state.selectedId = state.layers.length ? state.layers[state.layers.length - 1].id : null;
    }
    notify("layers");
    return true;
  }

  function toJSON() {
    return {
      ...state,
      specimens: state.specimens.map(stripCanvas),
      layers: state.layers.map(stripCanvas)
    };
  }

  if (initialState) {
    hydrate(initialState);
  }

  return {
    getState,
    getSelectedLayer,
    hydrate,
    subscribe,
    setSheet,
    setMatTone,
    setShowGrid,
    addSpecimen,
    removeSpecimen,
    addLayerFromSpecimen,
    selectLayer,
    moveLayer,
    rotateLayer,
    flipLayer,
    setLayerVisibility,
    setLayerSpecies,
    reorderLayer,
    removeLayer,
    toJSON
  };
}

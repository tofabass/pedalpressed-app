export const SHEETS = Object.freeze({
  a5: Object.freeze({ id: "a5", label: "A5 Archival", w: 148, h: 210 }),
  p57: Object.freeze({ id: "p57", label: "5×7 Frame", w: 127, h: 178 }),
  p810: Object.freeze({ id: "p810", label: "8×10 Frame", w: 203, h: 254 }),
  sq150: Object.freeze({ id: "sq150", label: "150 mm Square", w: 150, h: 150 })
});

export const MAT_TONES = Object.freeze({
  obsidian: Object.freeze({ id: "obsidian", label: "Obsidian Slate", from: "#171c25", to: "#11151c" }),
  parchmentDark: Object.freeze({ id: "parchmentDark", label: "Warm Espresso", from: "#24211d", to: "#1a1815" })
});

export const MAX_SPECIMENS = 200;
export const MAX_LAYERS = 200;
export const MIN_MM = 1;
export const MAX_MM = 1000;
export const MAX_COORD_MM = 2000;

export function roundMm(value) {
  const rounded = Math.round(value * 10) / 10;
  return rounded === 0 ? 0 : rounded;
}

export function normalizeAngle(deg) {
  if (typeof deg !== "number" || !Number.isFinite(deg)) return 0;
  const wrapped = ((deg + 180) % 360 + 360) % 360 - 180;
  const rounded = Math.round(wrapped);
  return rounded === 0 ? 0 : rounded;
}

export function isValidMm(value, { min = MIN_MM, max = MAX_MM } = {}) {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

export function isValidCoordMm(value) {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= -MAX_COORD_MM &&
    value <= MAX_COORD_MM
  );
}

export function createDefaultState() {
  return {
    version: 1,
    sheetId: "a5",
    matTone: "obsidian",
    showGrid: true,
    selectedId: null,
    nextId: 1,
    specimens: [],
    layers: [],
    guideStep: 0,
    guidePlaced: {},
    guideShowGhosts: true,
    guideShowCrosshair: true
  };
}

export function validateSpecimen(input) {
  if (!input || typeof input !== "object") {
    return { ok: false, error: "Specimen must be an object" };
  }
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (!id) {
    return { ok: false, error: "Specimen id is required" };
  }
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name) {
    return { ok: false, error: "Specimen name is required" };
  }
  const species = typeof input.species === "string" && input.species.trim()
    ? input.species.trim()
    : "Untagged";

  if (!isValidMm(input.widthMm) || !isValidMm(input.heightMm)) {
    return { ok: false, error: `Specimen dimensions must be between ${MIN_MM} and ${MAX_MM} mm` };
  }

  const sanitized = {
    id,
    name,
    species,
    widthMm: roundMm(input.widthMm),
    heightMm: roundMm(input.heightMm)
  };

  if (typeof input.shape === "string" && input.shape.trim()) {
    sanitized.shape = input.shape.trim();
  }
  if (Array.isArray(input.colors) && input.colors.every((c) => typeof c === "string")) {
    sanitized.colors = input.colors.slice(0, 8);
  }
  if (typeof input.imageData === "string" && input.imageData.length > 0) {
    sanitized.imageData = input.imageData;
  }

  return { ok: true, value: sanitized };
}

export function validateLayer(input) {
  if (!input || typeof input !== "object") {
    return { ok: false, error: "Layer must be an object" };
  }
  const id = typeof input.id === "string" ? input.id.trim() : "";
  const specId = typeof input.specId === "string" ? input.specId.trim() : "";
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!id || !specId || !name) {
    return { ok: false, error: "Layer requires id, specId, and name" };
  }
  if (!isValidMm(input.widthMm) || !isValidMm(input.heightMm)) {
    return { ok: false, error: `Layer dimensions must be between ${MIN_MM} and ${MAX_MM} mm` };
  }
  if (!isValidCoordMm(input.xMm) || !isValidCoordMm(input.yMm)) {
    return { ok: false, error: "Layer coordinates must be finite millimeter numbers" };
  }
  const angle = input.angle === undefined ? 0 : input.angle;
  if (typeof angle !== "number" || !Number.isFinite(angle)) {
    return { ok: false, error: "Layer angle must be a finite number" };
  }

  return {
    ok: true,
    value: {
      id,
      specId,
      name,
      species: typeof input.species === "string" && input.species.trim() ? input.species.trim() : "Untagged",
      widthMm: roundMm(input.widthMm),
      heightMm: roundMm(input.heightMm),
      xMm: roundMm(input.xMm),
      yMm: roundMm(input.yMm),
      angle: normalizeAngle(angle),
      flipX: Boolean(input.flipX),
      visible: input.visible === undefined ? true : Boolean(input.visible)
    }
  };
}

export function validateState(input) {
  if (!input || typeof input !== "object") {
    return { ok: false, error: "State must be an object" };
  }

  const rawSheetId = typeof input.sheetId === "string"
    ? input.sheetId
    : input.sheet && typeof input.sheet.id === "string"
      ? input.sheet.id
      : "a5";
  if (!SHEETS[rawSheetId]) {
    return { ok: false, error: `Unknown sheet preset: ${rawSheetId}` };
  }

  const matTone = input.matTone === undefined ? "obsidian" : input.matTone;
  if (typeof matTone !== "string" || !MAT_TONES[matTone]) {
    return { ok: false, error: `Unknown mat tone: ${matTone}` };
  }

  const rawSpecimens = input.specimens === undefined ? [] : input.specimens;
  if (!Array.isArray(rawSpecimens)) {
    return { ok: false, error: "specimens must be an array" };
  }
  if (rawSpecimens.length > MAX_SPECIMENS) {
    return { ok: false, error: `Specimen limit exceeded (max ${MAX_SPECIMENS})` };
  }
  const specimens = [];
  for (const raw of rawSpecimens) {
    const res = validateSpecimen(raw);
    if (!res.ok) return res;
    specimens.push(res.value);
  }

  const rawLayers = input.layers === undefined ? [] : input.layers;
  if (!Array.isArray(rawLayers)) {
    return { ok: false, error: "layers must be an array" };
  }
  if (rawLayers.length > MAX_LAYERS) {
    return { ok: false, error: `Layer limit exceeded (max ${MAX_LAYERS})` };
  }
  const layers = [];
  for (const raw of rawLayers) {
    const res = validateLayer(raw);
    if (!res.ok) return res;
    layers.push(res.value);
  }

  const nextId = Number.isInteger(input.nextId) && input.nextId >= 1
    ? input.nextId
    : layers.length + 1;

  const selectedId = typeof input.selectedId === "string" && layers.some((l) => l.id === input.selectedId)
    ? input.selectedId
    : null;

  const guideStep = Number.isInteger(input.guideStep) && input.guideStep >= 0
    ? Math.min(input.guideStep, Math.max(0, layers.length - 1))
    : 0;

  const guidePlaced = {};
  if (input.guidePlaced && typeof input.guidePlaced === "object" && !Array.isArray(input.guidePlaced)) {
    for (const [k, v] of Object.entries(input.guidePlaced)) {
      if (v) guidePlaced[k] = true;
    }
  }

  return {
    ok: true,
    value: {
      version: 1,
      sheetId: rawSheetId,
      matTone,
      showGrid: input.showGrid === undefined ? true : Boolean(input.showGrid),
      selectedId,
      nextId,
      specimens,
      layers,
      guideStep,
      guidePlaced,
      guideShowGhosts: input.guideShowGhosts === undefined ? true : Boolean(input.guideShowGhosts),
      guideShowCrosshair: input.guideShowCrosshair === undefined ? true : Boolean(input.guideShowCrosshair)
    }
  };
}

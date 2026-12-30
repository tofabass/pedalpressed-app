import { BRUSH } from "./cutout-brush.js";
import { DEFAULT_SHADOWS, DEFAULT_STRENGTH } from "./cutout.js";
import { createCutoutClient } from "./cutout-client.js";
import {
  DEFAULT_BRUSH, DEFAULT_RULER_MM, MAX_RULER_MM, MIN_RULER_MM, RULER_HINT, buildCaptureMarkup, renderDemoScene
} from "./capture-markup.js";
import { savePicture } from "./save-picture.js";
import { attachGestures, createViewport } from "./viewport.js";
import { roundMm } from "./schema.js";

const MAX_PHOTO_SIDE = 1600; // Enough for a hair-thin stem to stay a few pixels wide.
const MAX_SAVED_SIDE = 960; // Every flower is stored inside the saved scene, so keep it small.
const MIN_COMMIT_MM = 8;
const MAX_COMMIT_MM = 180;
const PIN_REACH_PX = 38;
const LIVE = "#3de3b0";

export function computePxPerMm(p1, p2, imgWidth, imgHeight, rulerMm) {
  if (!p1 || !p2) throw new Error("Calibration points are required");
  if (!Number.isFinite(imgWidth) || imgWidth <= 0 || !Number.isFinite(imgHeight) || imgHeight <= 0) {
    throw new Error("Image dimensions must be positive numbers");
  }
  if (!Number.isFinite(rulerMm) || rulerMm <= 0) {
    throw new Error("Ruler distance must be a positive number");
  }
  const dx = (p2.x - p1.x) * imgWidth;
  const dy = (p2.y - p1.y) * imgHeight;
  const distPx = Math.max(8, Math.hypot(dx, dy));
  return distPx / rulerMm;
}

export function computeMeasuredMm(pxWidth, pxHeight, pxPerMm) {
  if (!Number.isFinite(pxWidth) || pxWidth <= 0 || !Number.isFinite(pxHeight) || pxHeight <= 0) {
    throw new Error("Pixel dimensions must be positive numbers");
  }
  if (!Number.isFinite(pxPerMm) || pxPerMm <= 0) {
    throw new Error("pxPerMm must be a positive number");
  }
  return {
    widthMm: roundMm(pxWidth / pxPerMm),
    heightMm: roundMm(pxHeight / pxPerMm)
  };
}

function makeCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function cropCanvas(source, { x, y, width, height }, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const out = makeCanvas(width * scale, height * scale);
  const ctx = out.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, x, y, width, height, 0, 0, out.width, out.height);
  return out;
}

export function initCapture(studio) {
  if (typeof document === "undefined") return;
  const root = document.getElementById("capture") || document.getElementById("screen-capture");
  if (!root) return;

  root.innerHTML = buildCaptureMarkup();
  const events = new AbortController();
  studio.signal?.addEventListener("abort", () => events.abort(), { once: true });
  const options = { signal: events.signal };
  const q = (sel) => root.querySelector(sel);
  const qAll = (sel) => [...root.querySelectorAll(sel)];

  const capCanvas = q("#capture-canvas");
  const capCtx = capCanvas.getContext("2d");
  const pxMmEl = q("#cap-pxmm");
  const realSizeEl = q("#cap-real-size");
  const hintEl = q("#capture-hint");
  const rulerInput = q("#ruler-mm-input");
  const speciesInput = q("#cap-species-input");
  const swatchEl = q("#bg-swatch");
  const pickBtn = q("#btn-pick-bg");
  const undoBtn = q("#btn-undo-stroke");
  const client = createCutoutClient();

  const defaultTuning = () => ({ strength: DEFAULT_STRENGTH, shadows: DEFAULT_SHADOWS, edge: 0, clearGaps: true });
  const capture = {
    sourceCanvas: null,
    cutout: null, // { canvas, bounds }: the canvas is the full photo with paper see-through.
    background: "auto",
    tuning: defaultTuning(),
    strokes: [],
    tool: "move",
    brushPx: DEFAULT_BRUSH,
    pickingBg: false,
    rulerPlaced: true,
    rulerMm: DEFAULT_RULER_MM,
    p1: { x: 0.14, y: 0.80 },
    p2: { x: 0.62, y: 0.80 },
    pxPerMm: 6,
    measuredW: 0,
    measuredH: 0
  };

  let held = null; // What the finger or pencil is doing: { stroke }, { pin } or panning.
  let brushAt = null;
  let rafId = 0;
  let commitSeq = 1;

  const viewport = createViewport({
    getSize: () => ({ width: capCanvas.clientWidth, height: capCanvas.clientHeight }),
    getContent: () => ({ w: capture.sourceCanvas?.width || 1, h: capture.sourceCanvas?.height || 1 }),
    min: 0.6,
    max: 14,
    onChange: requestDraw
  });

  function requestDraw() {
    if (!rafId && !root.hidden && !document.hidden) rafId = requestAnimationFrame(drawStage);
  }

  const toScreen = (view, x, y) => ({ x: view.x + x * view.pxPerMm, y: view.y + y * view.pxPerMm });
  const toPhoto = (view, point) => [(point.x - view.x) / view.pxPerMm, (point.y - view.y) / view.pxPerMm];
  const pinOnScreen = (view, pin) =>
    toScreen(view, capture[pin].x * capture.sourceCanvas.width, capture[pin].y * capture.sourceCanvas.height);

  function recalcCalibration() {
    const src = capture.sourceCanvas;
    if (!src) return;
    capture.pxPerMm = computePxPerMm(capture.p1, capture.p2, src.width, src.height, capture.rulerMm);
    pxMmEl.textContent = capture.pxPerMm.toFixed(1);
    if (!capture.cutout) {
      realSizeEl.textContent = "Ready";
      return;
    }
    const { width, height } = capture.cutout.bounds;
    const measured = computeMeasuredMm(width, height, capture.pxPerMm);
    capture.measuredW = measured.widthMm;
    capture.measuredH = measured.heightMm;
    realSizeEl.textContent = `${capture.measuredW.toFixed(0)}\u00d7${capture.measuredH.toFixed(0)}`;
  }

  function drawPins(view) {
    const a = pinOnScreen(view, "p1");
    const b = pinOnScreen(view, "p2");
    capCtx.strokeStyle = LIVE;
    capCtx.lineWidth = 2;
    capCtx.beginPath();
    capCtx.moveTo(a.x, a.y);
    capCtx.lineTo(b.x, b.y);
    for (const { x, y } of [a, b]) {
      capCtx.moveTo(x, y - 18);
      capCtx.lineTo(x, y + 18);
      capCtx.moveTo(x - 10, y - 18);
      capCtx.lineTo(x + 10, y - 18);
      capCtx.moveTo(x - 10, y + 18);
      capCtx.lineTo(x + 10, y + 18);
    }
    capCtx.stroke();
    capCtx.font = "600 11px system-ui, sans-serif";
    capCtx.textAlign = "center";
    for (const [{ x, y }, label] of [[a, "0"], [b, `${capture.rulerMm} mm`]]) {
      capCtx.fillStyle = "rgba(10, 14, 20, 0.86)";
      capCtx.fillRect(x - 24, y - 40, 48, 18);
      capCtx.fillStyle = LIVE;
      capCtx.fillText(label, x, y - 27);
    }
  }

  function drawMeasure(view) {
    const { x, y, width, height } = capture.cutout.bounds;
    const left = toScreen(view, x, y + height);
    const right = toScreen(view, x + width, y + height);
    capCtx.strokeStyle = "rgba(61, 227, 176, 0.72)";
    capCtx.lineWidth = 1.2;
    capCtx.beginPath();
    capCtx.moveTo(left.x, left.y + 18);
    capCtx.lineTo(right.x, left.y + 18);
    for (const end of [left.x, right.x]) {
      capCtx.moveTo(end, left.y + 12);
      capCtx.lineTo(end, left.y + 24);
    }
    capCtx.stroke();
    capCtx.fillStyle = LIVE;
    capCtx.font = "600 13px system-ui, sans-serif";
    capCtx.textAlign = "center";
    capCtx.fillText(
      `${capture.measuredW.toFixed(1)} mm \u00d7 ${capture.measuredH.toFixed(1)} mm`,
      (left.x + right.x) / 2, left.y + 40
    );
  }

  function drawBrush(view) {
    const color = capture.tool === "keep" ? "61, 227, 176" : "255, 110, 110";
    if (held?.stroke) {
      const { points, radius } = held.stroke;
      capCtx.strokeStyle = `rgba(${color}, 0.42)`;
      capCtx.lineWidth = radius * 2 * view.pxPerMm;
      capCtx.lineCap = capCtx.lineJoin = "round";
      capCtx.beginPath();
      points.forEach(([x, y], i) => {
        const at = toScreen(view, x, y);
        if (!i) capCtx.moveTo(at.x, at.y);
        capCtx.lineTo(at.x, at.y);
      });
      capCtx.stroke();
    }
    if (!brushAt) return;
    capCtx.strokeStyle = `rgba(${color}, 0.95)`;
    capCtx.lineWidth = 1.5;
    capCtx.beginPath();
    capCtx.arc(brushAt.x, brushAt.y, capture.brushPx, 0, Math.PI * 2);
    capCtx.stroke();
  }

  function hintText() {
    if (capture.pickingBg) return "Tap the background in the photo to choose the color to remove.";
    if (!capture.cutout) return RULER_HINT;
    if (capture.tool === "keep") return "Paint over a faded part to bring it back. Two fingers zoom.";
    if (capture.tool === "erase") return "Tap a leftover piece to remove it, or paint over it. Two fingers zoom.";
    return "Cutout ready. Pinch to check the edges, then use Bring Back or Erase to touch up.";
  }

  function drawStage() {
    rafId = 0;
    const w = capCanvas.clientWidth;
    const h = capCanvas.clientHeight;
    const src = capture.sourceCanvas;
    if (!w || !h || !src) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pxW = Math.round(w * dpr);
    const pxH = Math.round(h * dpr);
    if (capCanvas.width !== pxW || capCanvas.height !== pxH) {
      capCanvas.width = pxW;
      capCanvas.height = pxH;
    }
    capCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    capCtx.clearRect(0, 0, w, h);
    capCtx.imageSmoothingQuality = "high";
    const view = viewport.getView();
    const place = [view.x, view.y, src.width * view.pxPerMm, src.height * view.pxPerMm];
    if (capture.cutout) {
      if (capture.tool !== "move") {
        // A faint copy of the photo shows what was removed, so missing petals are easy to spot.
        capCtx.globalAlpha = 0.3;
        capCtx.drawImage(src, ...place);
        capCtx.globalAlpha = 1;
      }
      capCtx.drawImage(capture.cutout.canvas, ...place);
      if (capture.tool === "move") drawMeasure(view);
      else drawBrush(view);
    } else {
      capCtx.drawImage(src, ...place);
      drawPins(view);
    }
    hintEl.textContent = hintText();
  }

  function syncSpeciesChips(value) {
    const norm = value.trim().toLowerCase();
    for (const chip of qAll("#cap-tag-presets .cap-chip")) {
      chip.classList.toggle("is-active", chip.dataset.species.toLowerCase() === norm);
    }
  }

  function setBackground(background) {
    capture.background = background;
    client.release(); // The paper has to be measured again.
    swatchEl.style.background = Array.isArray(background) ? `rgb(${background.join(",")})` : "";
    for (const btn of qAll("[data-bg]")) btn.classList.toggle("is-active", btn.dataset.bg === background);
    pickBtn.classList.toggle("is-active", Array.isArray(background));
  }

  function setTool(tool) {
    capture.tool = tool;
    brushAt = null;
    for (const btn of qAll("[data-tool]")) btn.classList.toggle("is-active", btn.dataset.tool === tool);
    q("#cap-brush").hidden = tool === "move";
    requestDraw();
  }

  function syncTuning() {
    const { strength, shadows, edge, clearGaps } = capture.tuning;
    q("#bg-strength").value = strength;
    q("#bg-shadows").value = shadows;
    q("#bg-edge").value = edge;
    q("#bg-gaps").checked = clearGaps;
    undoBtn.disabled = !capture.strokes.length;
  }

  function clearCutout() {
    capture.cutout = null;
    root.classList.remove("is-working");
    capture.pickingBg = false;
    capture.strokes = [];
    q("#cap-tune").hidden = true;
    setTool("move");
    syncTuning();
    recalcCalibration();
  }

  // A picked color belongs to one photo; White and Black still make sense for the next.
  function showPhoto(canvas, { p1, p2, rulerPlaced }) {
    Object.assign(capture, { sourceCanvas: canvas, p1, p2, rulerPlaced, tuning: defaultTuning() });
    setBackground(Array.isArray(capture.background) ? "auto" : capture.background);
    clearCutout();
    viewport.fit();
  }

  // Resolves true when the cutout on screen is up to date, false when it failed, and null
  // when a newer change took over.
  async function updateCutout() {
    const src = capture.sourceCanvas;
    if (!src) return false;
    if (!client.isLoaded()) {
      const pixels = src.getContext("2d").getImageData(0, 0, src.width, src.height);
      client.load(pixels, capture.background);
    }
    capture.pickingBg = false;
    root.classList.add("is-working");
    const result = await client.solve({
      ...capture.tuning,
      // Untouched brackets say nothing about where the ruler is, so do not trim there.
      p1: capture.rulerPlaced ? capture.p1 : null,
      p2: capture.rulerPlaced ? capture.p2 : null,
      pxPerMm: capture.rulerPlaced ? capture.pxPerMm : null
    }, capture.strokes);
    if (!result || capture.sourceCanvas !== src) return null;
    root.classList.remove("is-working");
    if (result.error || result.empty) {
      studio.toast(result.error || "No flower found. Try Pick Color on the background");
      requestDraw();
      return false;
    }
    swatchEl.style.background = `rgb(${result.bgColor.join(",")})`;
    const isFirst = !capture.cutout;
    const canvas = capture.cutout?.canvas || makeCanvas(src.width, src.height);
    canvas.getContext("2d").putImageData(
      new ImageData(new Uint8ClampedArray(result.buffer), src.width, src.height), 0, 0
    );
    capture.cutout = { canvas, bounds: result.bounds };
    q("#cap-tune").hidden = false;
    recalcCalibration();
    if (isFirst) viewport.frame(result.bounds);
    requestDraw();
    return true;
  }

  function applyPickedColor(color) {
    setBackground(color);
    updateCutout();
  }

  async function pickBackground() {
    clearCutout();
    capture.pickingBg = !window.EyeDropper;
    requestDraw();
    if (capture.pickingBg) return;
    try {
      const { sRGBHex } = await new window.EyeDropper().open(options);
      applyPickedColor(sRGBHex.startsWith("#")
        ? [1, 3, 5].map((i) => parseInt(sRGBHex.slice(i, i + 2), 16))
        : sRGBHex.match(/\d+/g).slice(0, 3).map(Number));
    } catch {
      // Escape cancels the picker; the photo is already showing.
    }
  }

  // Browsers without the screen picker: average a small patch of the photo under the tap.
  function pickFromPhoto(point) {
    const src = capture.sourceCanvas;
    const [x, y] = toPhoto(viewport.getView(), point).map(Math.floor);
    if (x < 0 || y < 0 || x >= src.width || y >= src.height) return;
    const left = Math.max(0, Math.min(src.width - 5, x - 2));
    const top = Math.max(0, Math.min(src.height - 5, y - 2));
    const patch = src.getContext("2d").getImageData(left, top, 5, 5).data;
    const sum = [0, 0, 0];
    for (let i = 0; i < patch.length; i += 4) {
      for (let c = 0; c < 3; c++) sum[c] += patch[i + c];
    }
    applyPickedColor(sum.map((v) => Math.round(v / 25)));
  }

  function loadDemo(demoKey) {
    const demo = renderDemoScene(demoKey);
    setRulerMm(DEFAULT_RULER_MM);
    rulerInput.value = String(DEFAULT_RULER_MM);
    speciesInput.value = demo.chosen.species;
    syncSpeciesChips(demo.chosen.species);
    for (const btn of qAll("#demo-photo-strip .cap-chip")) {
      btn.classList.toggle("is-active", btn.dataset.demo === demoKey);
    }
    showPhoto(demo.canvas, { p1: demo.p1, p2: demo.p2, rulerPlaced: true });
  }

  function setRulerMm(mm) {
    capture.rulerMm = mm;
    for (const btn of qAll(".cap-seg-btn")) btn.classList.toggle("is-active", Number(btn.dataset.mm) === mm);
    recalcCalibration();
    requestDraw();
  }

  attachGestures(capCanvas, viewport, {
    start(point) {
      if (!capture.sourceCanvas) return;
      const view = viewport.getView();
      held = { from: point };
      if (capture.cutout && capture.tool !== "move") {
        held = {
          stroke: {
            mode: capture.tool === "keep" ? BRUSH.KEEP : BRUSH.ERASE,
            smart: q("#brush-smart").checked,
            radius: capture.brushPx / view.pxPerMm,
            points: [toPhoto(view, point)]
          }
        };
        brushAt = point;
        requestDraw();
      } else if (!capture.cutout && !capture.pickingBg) {
        const reach = (pin) => {
          const at = pinOnScreen(view, pin);
          return Math.hypot(point.x - at.x, point.y - at.y);
        };
        const pin = reach("p1") <= reach("p2") ? "p1" : "p2";
        // Remember where the bracket was grabbed so it does not jump under the finger.
        if (reach(pin) < PIN_REACH_PX) held = { pin, from: point, before: { ...capture[pin] } };
      }
    },
    move(point) {
      if (!held) return;
      const view = viewport.getView();
      if (held.stroke) {
        const { points, radius } = held.stroke;
        const next = toPhoto(view, point);
        const last = points.at(-1);
        if (Math.hypot(next[0] - last[0], next[1] - last[1]) >= radius * 0.3) points.push(next);
        brushAt = point;
        requestDraw();
      } else if (held.pin) {
        const src = capture.sourceCanvas;
        const clamp = (v) => Math.max(0.01, Math.min(0.99, v));
        capture[held.pin] = {
          x: clamp(held.before.x + (point.x - held.from.x) / view.pxPerMm / src.width),
          y: clamp(held.before.y + (point.y - held.from.y) / view.pxPerMm / src.height)
        };
        capture.rulerPlaced = true;
        recalcCalibration();
        requestDraw();
      } else {
        viewport.moveAnchor(held.from, point);
        held.from = point;
      }
    },
    end(point, { tapped }) {
      if (held?.stroke) {
        capture.strokes = [...capture.strokes, held.stroke];
        undoBtn.disabled = false;
        updateCutout();
      } else if (tapped && capture.pickingBg) {
        pickFromPhoto(point);
      }
      held = null;
      brushAt = null;
      requestDraw();
    },
    cancel() {
      if (held?.pin) capture[held.pin] = held.before;
      held = null;
      brushAt = null;
      recalcCalibration();
      requestDraw();
    },
    hover(point) {
      if (!capture.cutout || capture.tool === "move") return;
      brushAt = point;
      requestDraw();
    }
  }, events.signal);

  q("#close-capture").addEventListener("click", () => {
    studio.closeScreen();
  }, options);

  q("#photo-input").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const whole = { x: 0, y: 0, width: img.naturalWidth, height: img.naturalHeight };
      for (const btn of qAll("#demo-photo-strip .cap-chip")) btn.classList.remove("is-active");
      showPhoto(cropCanvas(img, whole, MAX_PHOTO_SIDE), {
        p1: { x: 0.22, y: 0.80 }, p2: { x: 0.72, y: 0.80 }, rulerPlaced: false
      });
      studio.toast("Photo loaded. Place the brackets on your ruler");
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      studio.toast("That photo could not be opened");
    };
    img.src = url;
    e.target.value = ""; // Lets the same photo be chosen again.
  }, options);

  for (const btn of qAll("#demo-photo-strip .cap-chip")) {
    btn.addEventListener("click", () => loadDemo(btn.dataset.demo), options);
  }

  for (const btn of qAll(".cap-seg-btn")) {
    btn.addEventListener("click", () => {
      rulerInput.value = btn.dataset.mm;
      setRulerMm(Number(btn.dataset.mm));
    }, options);
  }

  rulerInput.addEventListener("input", (e) => {
    setRulerMm(Math.max(MIN_RULER_MM, Math.min(MAX_RULER_MM, Number(e.target.value) || DEFAULT_RULER_MM)));
  }, options);

  for (const [id, key] of [["#bg-strength", "strength"], ["#bg-shadows", "shadows"], ["#bg-edge", "edge"]]) {
    q(id).addEventListener("input", (e) => {
      capture.tuning[key] = Number(e.target.value);
      updateCutout();
    }, options);
  }

  q("#bg-gaps").addEventListener("change", (e) => {
    capture.tuning.clearGaps = e.target.checked;
    updateCutout();
  }, options);

  const speciesName = () => speciesInput.value.trim() || "Pressed Flower";
  q("#btn-save-photo").addEventListener("click", () => {
    if (capture.sourceCanvas) savePicture(capture.sourceCanvas, `${speciesName()} photo`, { isPhoto: true, toast: studio.toast });
  }, options);
  q("#btn-save-cutout").addEventListener("click", () => {
    if (!capture.cutout) return;
    const { canvas, bounds } = capture.cutout;
    savePicture(cropCanvas(canvas, bounds, MAX_PHOTO_SIDE), `${speciesName()} cutout`, { toast: studio.toast });
  }, options);

  q("#btn-reset-tune").addEventListener("click", () => {
    capture.tuning = defaultTuning();
    capture.strokes = [];
    syncTuning();
    updateCutout();
  }, options);

  for (const btn of qAll("[data-tool]")) {
    btn.addEventListener("click", () => setTool(btn.dataset.tool), options);
  }

  q("#brush-size").addEventListener("input", (e) => {
    capture.brushPx = Number(e.target.value);
    // Show the size in the middle of the stage while the slider moves.
    brushAt = { x: capCanvas.clientWidth / 2, y: capCanvas.clientHeight / 2 };
    requestDraw();
  }, options);

  undoBtn.addEventListener("click", () => {
    capture.strokes = capture.strokes.slice(0, -1);
    undoBtn.disabled = !capture.strokes.length;
    updateCutout();
  }, options);

  for (const btn of qAll("[data-bg]")) {
    btn.addEventListener("click", () => {
      setBackground(btn.dataset.bg);
      updateCutout();
    }, options);
  }

  pickBtn.addEventListener("click", pickBackground, options);
  q("#btn-smart-cutout").addEventListener("click", updateCutout, options);
  q("#btn-reset-cutout").addEventListener("click", () => {
    clearCutout();
    viewport.fit();
  }, options);

  for (const chip of qAll("#cap-tag-presets .cap-chip")) {
    chip.addEventListener("click", () => {
      speciesInput.value = chip.dataset.species;
      syncSpeciesChips(chip.dataset.species);
    }, options);
  }

  speciesInput.addEventListener("input", () => {
    syncSpeciesChips(speciesInput.value);
  }, options);

  const commitBtn = q("#btn-commit-capture");
  commitBtn.addEventListener("click", async () => {
    commitBtn.disabled = true;
    try {
      // Wait for any brush stroke or slider change that is still being worked out.
      const isCurrent = capture.cutout && !root.classList.contains("is-working");
      if (isCurrent || await updateCutout()) commitCutout();
    } finally {
      commitBtn.disabled = false;
    }
  }, options);

  function commitCutout() {
    const species = speciesName();
    const wMm = Math.max(MIN_COMMIT_MM, Math.min(MAX_COMMIT_MM, roundMm(capture.measuredW)));
    const hMm = Math.max(MIN_COMMIT_MM, Math.min(MAX_COMMIT_MM, roundMm(capture.measuredH)));
    const canvas = cropCanvas(capture.cutout.canvas, capture.cutout.bounds, MAX_SAVED_SIDE);
    const spec = studio.store.addSpecimen({
      id: `spec-cap-${Date.now()}-${commitSeq++}`,
      name: `${species} Cutout`,
      species,
      widthMm: wMm,
      heightMm: hMm,
      canvas,
      imageData: canvas.toDataURL("image/png")
    });
    const state = studio.store.getState();
    const offset = (state.layers.length % 5) * 4 - 8;
    studio.store.addLayerFromSpecimen(spec.id, {
      xMm: Math.round(state.sheet.w / 2 + offset),
      yMm: Math.round(state.sheet.h / 2 + offset),
      angle: 0,
      flipX: false
    });

    studio.closeScreen();
    studio.toast(`Added ${species} (${wMm.toFixed(0)}\u00d7${hMm.toFixed(0)} mm) at 1:1 scale`);
  }

  function handleOpen() {
    if (!capture.sourceCanvas) loadDemo("poppy");
    requestDraw();
  }

  function handleClose() {
    cancelAnimationFrame(rafId);
    rafId = 0;
    root.classList.remove("is-working");
    client.release(); // Frees the photo's working memory; it reloads on the next change.
  }

  // React to studio.openScreen("capture") unhiding #capture.
  const observer = new MutationObserver(() => (root.hidden ? handleClose() : handleOpen()));
  observer.observe(root, { attributes: true, attributeFilter: ["hidden"] });
  const resizeObserver = new ResizeObserver(requestDraw);
  resizeObserver.observe(capCanvas);

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      requestDraw();
      return;
    }
    cancelAnimationFrame(rafId);
    rafId = 0;
  }, options);

  events.signal.addEventListener("abort", () => {
    observer.disconnect();
    resizeObserver.disconnect();
    handleClose();
  }, { once: true });

  if (!root.hidden) handleOpen();
}

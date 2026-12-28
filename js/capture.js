import { createPetalCanvas } from "./botanicals.js";
import { roundMm } from "./schema.js";

const MAX_PHOTO_SIDE = 960;
const MIN_RULER_MM = 5;
const MAX_RULER_MM = 300;
const MIN_COMMIT_MM = 8;
const MAX_COMMIT_MM = 180;
const DEFAULT_TOLERANCE = 36;
const DEFAULT_RULER_MM = 50;

const DEMO_SPECS = Object.freeze({
  poppy: {
    name: "Pressed Poppy",
    species: "Poppy",
    shape: "poppy",
    wMm: 44,
    hMm: 50,
    colors: ["#5d1522", "#b72a3a", "#dc5849", "#ef8767"]
  },
  pansy: {
    name: "Pressed Pansy",
    species: "Pansy",
    shape: "pansy",
    wMm: 38,
    hMm: 36,
    colors: ["#32194f", "#5e3a8c", "#916ec6", "#cab6eb"]
  },
  fern: {
    name: "Pressed Fern Frond",
    species: "Fern Frond",
    shape: "fern",
    wMm: 26,
    hMm: 56,
    colors: ["#324a35", "#4c6f4f", "#7ca073"]
  },
  cosmos: {
    name: "Golden Cosmos",
    species: "Cosmos",
    shape: "cosmos",
    wMm: 30,
    hMm: 38,
    colors: ["#ab5417", "#de8c2b", "#f3c15b"]
  }
});

const SPECIES_PRESETS = ["Poppy", "Pansy", "Cosmos", "Delphinium", "Fern Frond", "Lavender"];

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

export function removeBackgroundPixels(rgba, width, height, options = {}) {
  if (!rgba || rgba.length < width * height * 4) {
    throw new Error("RGBA buffer is too small for the given dimensions");
  }
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new Error("Width and height must be positive integers");
  }

  const tolerance = Number.isFinite(options.tolerance) ? options.tolerance : DEFAULT_TOLERANCE;
  const pad = Number.isInteger(options.pad) && options.pad >= 0 ? options.pad : 4;
  const p1 = options.p1 || null;
  const p2 = options.p2 || null;

  const data = new Uint8ClampedArray(rgba);
  const totalPixels = width * height;

  // Sample border strips to estimate the paper/backdrop color.
  const margin = Math.min(4, Math.floor(Math.min(width, height) / 8));
  const step = Math.max(1, Math.min(8, Math.floor(Math.min(width, height) / 4)));
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let count = 0;
  const samplePx = (x, y) => {
    const idx = (y * width + x) * 4;
    sr += data[idx];
    sg += data[idx + 1];
    sb += data[idx + 2];
    count++;
  };

  for (let x = 0; x < width; x += step) samplePx(x, margin);
  const sideMaxY = Math.max(1, Math.floor(height * 0.7));
  for (let y = 0; y < sideMaxY; y += step) {
    samplePx(margin, y);
    samplePx(width - 1 - margin, y);
  }
  const bgR = sr / count;
  const bgG = sg / count;
  const bgB = sb / count;

  // Exclude a horizontal ruler positioned in the lower portion of the frame.
  let rulerCutY = height;
  if (p1 && p2) {
    const minPinY = Math.min(p1.y, p2.y);
    const horizontalBottomRuler = minPinY > 0.62 && Math.abs(p1.y - p2.y) < 0.14;
    if (horizontalBottomRuler) {
      rulerCutY = Math.max(Math.floor(height * 0.62), Math.floor(minPinY * height - 18));
    }
  }

  const tolSq = tolerance * tolerance * 2.8;
  const softSq = (tolerance + 16) * (tolerance + 16) * 2.8;

  const visited = new Uint8Array(totalPixels);
  const isBg = new Uint8Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  let head = 0;
  let tail = 0;

  const pushSeed = (x, y) => {
    const p = y * width + x;
    if (visited[p]) return;
    visited[p] = 1;
    queue[tail++] = p;
  };

  const bottomSeedY = Math.max(0, Math.min(height - 1, rulerCutY - 1));
  for (let x = 0; x < width; x++) {
    pushSeed(x, 0);
    pushSeed(x, bottomSeedY);
  }
  for (let y = 0; y < rulerCutY; y++) {
    pushSeed(0, y);
    pushSeed(width - 1, y);
  }

  while (head < tail) {
    const p = queue[head++];
    const idx = p * 4;
    const dr = data[idx] - bgR;
    const dg = data[idx + 1] - bgG;
    const db = data[idx + 2] - bgB;
    if (dr * dr + dg * dg + db * db <= tolSq) {
      isBg[p] = 1;
      const x = p % width;
      const y = (p - x) / width;
      if (x > 0 && !visited[p - 1]) { visited[p - 1] = 1; queue[tail++] = p - 1; }
      if (x < width - 1 && !visited[p + 1]) { visited[p + 1] = 1; queue[tail++] = p + 1; }
      if (y > 0 && !visited[p - width]) { visited[p - width] = 1; queue[tail++] = p - width; }
      if (y < rulerCutY - 1 && !visited[p + width]) { visited[p + width] = 1; queue[tail++] = p + width; }
    }
  }

  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  const featherDenom = Math.max(1, softSq - tolSq * 0.6);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const idx = p * 4;
      if (y >= rulerCutY || isBg[p]) {
        data[idx + 3] = 0;
      } else {
        const nearBg =
          (x > 0 && isBg[p - 1]) ||
          (x < width - 1 && isBg[p + 1]) ||
          (y > 0 && isBg[p - width]) ||
          (y < height - 1 && isBg[p + width]);
        if (nearBg) {
          const dr = data[idx] - bgR;
          const dg = data[idx + 1] - bgG;
          const db = data[idx + 2] - bgB;
          const d2 = dr * dr + dg * dg + db * db;
          if (d2 < softSq) {
            const ratio = Math.min(1, Math.max(0.2, (d2 - tolSq * 0.6) / featherDenom));
            data[idx + 3] = Math.round(255 * ratio);
          }
        }
        if (data[idx + 3] > 28) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
  }

  if (maxX <= minX + 4 || maxY <= minY + 4) {
    return { data, bounds: null, empty: true, rulerCutY };
  }

  const cx = Math.max(0, minX - pad);
  const cy = Math.max(0, minY - pad);
  const cw = Math.min(width - cx, maxX - minX + 1 + pad * 2);
  const ch = Math.min(height - cy, maxY - minY + 1 + pad * 2);

  return {
    data,
    bounds: { x: cx, y: cy, width: cw, height: ch },
    empty: false,
    rulerCutY
  };
}

function buildCaptureMarkup() {
  const presetsHtml = SPECIES_PRESETS
    .map((sp) => `<button type="button" class="cap-chip" data-species="${sp}">${sp}</button>`)
    .join("");

  return `
    <div class="capture-header glass">
      <div class="capture-title-group">
        <span class="capture-kicker">Step 1 · True-Scale Capture</span>
        <h1 class="capture-title">Capture &amp; Cutout Flower</h1>
      </div>
      <div class="capture-metrics">
        <div class="capture-stat">
          <span class="capture-stat-val" id="cap-pxmm">—</span>
          <span class="capture-stat-lbl">px / mm</span>
        </div>
        <div class="capture-stat is-live">
          <span class="capture-stat-val" id="cap-real-size">—</span>
          <span class="capture-stat-lbl">Measured mm</span>
        </div>
      </div>
      <button type="button" class="cap-pill" id="close-capture">Back to Studio</button>
    </div>

    <div class="capture-layout">
      <div class="capture-stage glass">
        <canvas id="capture-canvas" aria-label="Photo calibration and cutout preview"></canvas>
        <div class="capture-stage-hint" id="capture-hint">
          Drag the two green ruler brackets onto two marks on the ruler, then click 1-Click Smart Remove BG.
        </div>
      </div>

      <div class="capture-sidebar glass">
        <div class="cap-section">
          <div class="cap-label">1. Source Photo (flower beside a ruler)</div>
          <div class="cap-row">
            <label class="cap-pill cap-btn-accent">
              Take / Choose Photo
              <input type="file" id="photo-input" accept="image/*" capture="environment" hidden>
            </label>
          </div>
          <div class="cap-demo-strip" id="demo-photo-strip">
            <button type="button" class="cap-chip is-active" data-demo="poppy">Demo: Poppy + Ruler</button>
            <button type="button" class="cap-chip" data-demo="pansy">Demo: Pansy + Ruler</button>
            <button type="button" class="cap-chip" data-demo="fern">Demo: Fern + Ruler</button>
            <button type="button" class="cap-chip" data-demo="cosmos">Demo: Cosmos + Ruler</button>
          </div>
        </div>

        <div class="cap-section">
          <div class="cap-label">2. Ruler Calibration Distance</div>
          <div class="cap-row cap-seg-row">
            <button type="button" class="cap-chip cap-seg-btn" data-mm="30">30 mm</button>
            <button type="button" class="cap-chip cap-seg-btn is-active" data-mm="50">50 mm</button>
            <button type="button" class="cap-chip cap-seg-btn" data-mm="100">100 mm</button>
            <input type="number" id="ruler-mm-input" class="cap-mm-input" value="50" min="${MIN_RULER_MM}" max="${MAX_RULER_MM}" step="1" aria-label="Custom millimeters">
          </div>
          <p class="cap-note">Align the two ruler brackets on the image to match this exact distance. Petals can never be rescaled afterward.</p>
        </div>

        <div class="cap-section">
          <div class="cap-label">3. Smart Background Removal</div>
          <div class="cap-row">
            <button type="button" class="cap-pill cap-btn-accent" id="btn-smart-cutout">1-Click Smart Remove BG</button>
            <button type="button" class="cap-pill" id="btn-reset-cutout">Reset</button>
          </div>
          <label class="cap-slider-row">
            <span>Edge Sensitivity</span>
            <span id="tol-val">${DEFAULT_TOLERANCE}</span>
            <input type="range" id="bg-tolerance" min="12" max="90" value="${DEFAULT_TOLERANCE}">
          </label>
        </div>

        <div class="cap-section">
          <div class="cap-label">4. Tag Flower Species</div>
          <input type="text" id="cap-species-input" class="cap-text-field" value="Poppy" placeholder="e.g., Larkspur, Pansy, Cosmos">
          <div class="cap-tag-presets" id="cap-tag-presets">${presetsHtml}</div>
        </div>

        <div class="cap-footer">
          <button type="button" class="cap-pill cap-btn-accent cap-full-w" id="btn-commit-capture">Add to Scene at 1:1 Scale</button>
        </div>
      </div>
    </div>
  `;
}

function renderDemoScene(demoKey) {
  const chosen = DEMO_SPECS[demoKey] || DEMO_SPECS.poppy;
  const w = 720;
  const h = 520;
  const pxPerMm = 6;
  const rulerX = 96;
  const rulerY = 408;
  const rulerW = 540;
  const rulerH = 68;

  const off = document.createElement("canvas");
  off.width = w;
  off.height = h;
  const ctx = off.getContext("2d");

  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, "#d8d4cc");
  bg.addColorStop(1, "#ccc7be");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = "#e8e3d6";
  ctx.fillRect(rulerX, rulerY, rulerW, rulerH);
  ctx.strokeStyle = "#8a8376";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(rulerX, rulerY, rulerW, rulerH);

  ctx.strokeStyle = "#2b2824";
  ctx.fillStyle = "#2b2824";
  ctx.font = "600 13px system-ui, sans-serif";
  ctx.textAlign = "center";
  for (let mm = 0; mm <= 85; mm++) {
    const x = rulerX + 18 + mm * pxPerMm;
    const isCm = mm % 10 === 0;
    const isHalf = mm % 5 === 0;
    const tickH = isCm ? 24 : (isHalf ? 16 : 9);
    ctx.lineWidth = isCm ? 1.6 : 1;
    ctx.beginPath();
    ctx.moveTo(x, rulerY);
    ctx.lineTo(x, rulerY + tickH);
    ctx.stroke();
    if (isCm) ctx.fillText(String(mm), x, rulerY + 42);
  }
  ctx.textAlign = "left";
  ctx.font = "11px system-ui, sans-serif";
  ctx.fillText("mm", rulerX + 18, rulerY + 58);

  const petalCanvas = createPetalCanvas({
    shape: chosen.shape,
    colors: chosen.colors,
    pxW: Math.round(chosen.wMm * pxPerMm),
    pxH: Math.round(chosen.hMm * pxPerMm)
  });

  ctx.drawImage(petalCanvas, w / 2 - petalCanvas.width / 2, 196 - petalCanvas.height / 2);

  return {
    canvas: off,
    chosen,
    p1: { x: (rulerX + 18) / w, y: (rulerY + 12) / h },
    p2: { x: (rulerX + 18 + DEFAULT_RULER_MM * pxPerMm) / w, y: (rulerY + 12) / h }
  };
}

export function initCapture(studio) {
  if (typeof document === "undefined") return;
  const root = document.getElementById("capture") || document.getElementById("screen-capture");
  if (!root) return;

  root.innerHTML = buildCaptureMarkup();
  const options = studio.signal ? { signal: studio.signal } : undefined;
  const q = (sel) => root.querySelector(sel);
  const qAll = (sel) => [...root.querySelectorAll(sel)];

  const capCanvas = q("#capture-canvas");
  const capCtx = capCanvas.getContext("2d");
  const pxMmEl = q("#cap-pxmm");
  const realSizeEl = q("#cap-real-size");
  const hintEl = q("#capture-hint");
  const rulerInput = q("#ruler-mm-input");
  const tolInput = q("#bg-tolerance");
  const tolValEl = q("#tol-val");
  const speciesInput = q("#cap-species-input");

  const capture = {
    sourceCanvas: null,
    cutoutCanvas: null,
    hasCutout: false,
    tolerance: DEFAULT_TOLERANCE,
    rulerMm: DEFAULT_RULER_MM,
    p1: { x: 0.14, y: 0.80 },
    p2: { x: 0.62, y: 0.80 },
    pxPerMm: 6,
    measuredW: 0,
    measuredH: 0,
    draggingPin: null,
    demoKey: "poppy"
  };

  let drawRect = { x: 0, y: 0, w: 1, h: 1 };
  let rafId = 0;
  let commitSeq = 1;

  function resizeCanvas() {
    const rect = capCanvas.parentElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    capCanvas.width = Math.max(1, Math.round(rect.width * dpr));
    capCanvas.height = Math.max(1, Math.round(rect.height * dpr));
    capCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function recalcCalibration() {
    const src = capture.sourceCanvas;
    if (!src) return;
    capture.pxPerMm = computePxPerMm(capture.p1, capture.p2, src.width, src.height, capture.rulerMm);
    pxMmEl.textContent = capture.pxPerMm.toFixed(1);

    if (capture.hasCutout && capture.cutoutCanvas) {
      const measured = computeMeasuredMm(
        capture.cutoutCanvas.width,
        capture.cutoutCanvas.height,
        capture.pxPerMm
      );
      capture.measuredW = measured.widthMm;
      capture.measuredH = measured.heightMm;
      realSizeEl.textContent = `${capture.measuredW.toFixed(0)}×${capture.measuredH.toFixed(0)}`;
    } else {
      capture.measuredW = 0;
      capture.measuredH = 0;
      realSizeEl.textContent = "Ready";
    }
  }

  function drawStage() {
    const rect = capCanvas.parentElement.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    if (!w || !h) return;
    capCtx.clearRect(0, 0, w, h);

    if (capture.hasCutout && capture.cutoutCanvas) {
      const cut = capture.cutoutCanvas;
      const scale = Math.min((w - 80) / cut.width, (h - 100) / cut.height, 1.8);
      const dw = cut.width * scale;
      const dh = cut.height * scale;
      const dx = (w - dw) / 2;
      const dy = (h - dh) / 2 - 12;

      capCtx.save();
      capCtx.shadowColor = "rgba(0,0,0,0.55)";
      capCtx.shadowBlur = 24;
      capCtx.drawImage(cut, dx, dy, dw, dh);
      capCtx.restore();

      capCtx.strokeStyle = "rgba(61, 227, 176, 0.72)";
      capCtx.lineWidth = 1.2;
      capCtx.beginPath();
      capCtx.moveTo(dx, dy + dh + 18);
      capCtx.lineTo(dx + dw, dy + dh + 18);
      capCtx.moveTo(dx, dy + dh + 12);
      capCtx.lineTo(dx, dy + dh + 24);
      capCtx.moveTo(dx + dw, dy + dh + 12);
      capCtx.lineTo(dx + dw, dy + dh + 24);
      capCtx.stroke();

      capCtx.fillStyle = "#3de3b0";
      capCtx.font = "600 13px system-ui, sans-serif";
      capCtx.textAlign = "center";
      capCtx.fillText(
        `${capture.measuredW.toFixed(1)} mm × ${capture.measuredH.toFixed(1)} mm · Ready for 1:1 Studio`,
        w / 2,
        dy + dh + 38
      );
      hintEl.textContent =
        "Clean cutout ready. Adjust sensitivity if needed, tag the flower species, and add at 1:1 scale.";
      return;
    }

    const src = capture.sourceCanvas;
    if (!src) return;
    const scale = Math.min((w - 36) / src.width, (h - 76) / src.height);
    const dw = src.width * scale;
    const dh = src.height * scale;
    const dx = (w - dw) / 2;
    const dy = (h - dh) / 2 - 16;
    drawRect = { x: dx, y: dy, w: dw, h: dh };

    capCtx.drawImage(src, dx, dy, dw, dh);

    const x1 = dx + capture.p1.x * dw;
    const y1 = dy + capture.p1.y * dh;
    const x2 = dx + capture.p2.x * dw;
    const y2 = dy + capture.p2.y * dh;

    capCtx.save();
    capCtx.strokeStyle = "#3de3b0";
    capCtx.lineWidth = 2;
    capCtx.beginPath();
    capCtx.moveTo(x1, y1);
    capCtx.lineTo(x2, y2);
    capCtx.stroke();

    for (const [px, py, lbl] of [[x1, y1, "0"], [x2, y2, `${capture.rulerMm} mm`]]) {
      capCtx.strokeStyle = "#3de3b0";
      capCtx.lineWidth = 2;
      capCtx.beginPath();
      capCtx.moveTo(px, py - 18);
      capCtx.lineTo(px, py + 18);
      capCtx.moveTo(px - 10, py - 18);
      capCtx.lineTo(px + 10, py - 18);
      capCtx.moveTo(px - 10, py + 18);
      capCtx.lineTo(px + 10, py + 18);
      capCtx.stroke();

      capCtx.fillStyle = "rgba(10, 14, 20, 0.86)";
      capCtx.fillRect(px - 24, py - 40, 48, 18);
      capCtx.fillStyle = "#3de3b0";
      capCtx.font = "600 11px system-ui, sans-serif";
      capCtx.textAlign = "center";
      capCtx.fillText(lbl, px, py - 27);
    }
    capCtx.restore();

    hintEl.textContent =
      "Drag the two green ruler brackets onto two marks on the ruler, then click 1-Click Smart Remove BG.";
  }

  function syncSpeciesChips(value) {
    const norm = value.trim().toLowerCase();
    for (const chip of qAll("#cap-tag-presets .cap-chip")) {
      chip.classList.toggle("is-active", chip.dataset.species.toLowerCase() === norm);
    }
  }

  function loadDemo(demoKey) {
    const demo = renderDemoScene(demoKey);
    capture.demoKey = demoKey;
    capture.sourceCanvas = demo.canvas;
    capture.cutoutCanvas = null;
    capture.hasCutout = false;
    capture.rulerMm = DEFAULT_RULER_MM;
    capture.p1 = demo.p1;
    capture.p2 = demo.p2;

    rulerInput.value = String(DEFAULT_RULER_MM);
    speciesInput.value = demo.chosen.species;
    syncSpeciesChips(demo.chosen.species);

    for (const btn of qAll("#demo-photo-strip .cap-chip")) {
      btn.classList.toggle("is-active", btn.dataset.demo === demoKey);
    }
    for (const btn of qAll(".cap-seg-btn")) {
      btn.classList.toggle("is-active", Number(btn.dataset.mm) === DEFAULT_RULER_MM);
    }

    recalcCalibration();
    drawStage();
  }

  function runSmartBackgroundRemoval() {
    const src = capture.sourceCanvas;
    if (!src) return false;
    const w = src.width;
    const h = src.height;
    const tmp = document.createElement("canvas");
    tmp.width = w;
    tmp.height = h;
    const tctx = tmp.getContext("2d");
    tctx.drawImage(src, 0, 0);
    const imgData = tctx.getImageData(0, 0, w, h);

    const result = removeBackgroundPixels(imgData.data, w, h, {
      tolerance: capture.tolerance,
      p1: capture.p1,
      p2: capture.p2
    });

    if (result.empty || !result.bounds) {
      studio.toast("Lower Edge Sensitivity to keep the flower");
      return false;
    }

    imgData.data.set(result.data);
    tctx.putImageData(imgData, 0, 0);

    const { x, y, width, height } = result.bounds;
    const cut = document.createElement("canvas");
    cut.width = width;
    cut.height = height;
    cut.getContext("2d").drawImage(tmp, x, y, width, height, 0, 0, width, height);

    capture.cutoutCanvas = cut;
    capture.hasCutout = true;
    recalcCalibration();
    drawStage();
    return true;
  }

  function handleOpen() {
    if (!capture.sourceCanvas) {
      loadDemo("poppy");
    }
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      if (root.hidden || document.hidden) return;
      resizeCanvas();
      drawStage();
    });
  }

  q("#close-capture").addEventListener("click", () => {
    studio.closeScreen();
  }, options);

  q("#photo-input").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, MAX_PHOTO_SIDE / Math.max(img.width, img.height));
        const off = document.createElement("canvas");
        off.width = Math.max(1, Math.round(img.width * scale));
        off.height = Math.max(1, Math.round(img.height * scale));
        off.getContext("2d").drawImage(img, 0, 0, off.width, off.height);
        capture.sourceCanvas = off;
        capture.cutoutCanvas = null;
        capture.hasCutout = false;
        capture.p1 = { x: 0.22, y: 0.80 };
        capture.p2 = { x: 0.72, y: 0.80 };
        for (const btn of qAll("#demo-photo-strip .cap-chip")) btn.classList.remove("is-active");
        recalcCalibration();
        drawStage();
        studio.toast("Photo loaded — place brackets on your ruler");
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }, options);

  for (const btn of qAll("#demo-photo-strip .cap-chip")) {
    btn.addEventListener("click", () => loadDemo(btn.dataset.demo), options);
  }

  for (const btn of qAll(".cap-seg-btn")) {
    btn.addEventListener("click", () => {
      const mm = Number(btn.dataset.mm);
      capture.rulerMm = mm;
      rulerInput.value = String(mm);
      for (const b of qAll(".cap-seg-btn")) b.classList.toggle("is-active", b === btn);
      recalcCalibration();
      drawStage();
    }, options);
  }

  rulerInput.addEventListener("input", (e) => {
    const val = Math.max(MIN_RULER_MM, Math.min(MAX_RULER_MM, Number(e.target.value) || DEFAULT_RULER_MM));
    capture.rulerMm = val;
    for (const b of qAll(".cap-seg-btn")) b.classList.toggle("is-active", Number(b.dataset.mm) === val);
    recalcCalibration();
    drawStage();
  }, options);

  tolInput.addEventListener("input", (e) => {
    capture.tolerance = Number(e.target.value);
    tolValEl.textContent = String(capture.tolerance);
    if (capture.hasCutout) {
      runSmartBackgroundRemoval();
    }
  }, options);

  q("#btn-smart-cutout").addEventListener("click", () => {
    if (runSmartBackgroundRemoval()) {
      studio.toast("Background removed at true mm scale");
    }
  }, options);

  q("#btn-reset-cutout").addEventListener("click", () => {
    capture.hasCutout = false;
    capture.cutoutCanvas = null;
    recalcCalibration();
    drawStage();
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

  capCanvas.addEventListener("pointerdown", (e) => {
    if (capture.hasCutout) return;
    const rect = capCanvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const x1 = drawRect.x + capture.p1.x * drawRect.w;
    const y1 = drawRect.y + capture.p1.y * drawRect.h;
    const x2 = drawRect.x + capture.p2.x * drawRect.w;
    const y2 = drawRect.y + capture.p2.y * drawRect.h;
    const d1 = Math.hypot(sx - x1, sy - y1);
    const d2 = Math.hypot(sx - x2, sy - y2);
    if (Math.min(d1, d2) < 38) {
      capture.draggingPin = d1 <= d2 ? "p1" : "p2";
      capCanvas.setPointerCapture(e.pointerId);
    }
  }, options);

  capCanvas.addEventListener("pointermove", (e) => {
    if (!capture.draggingPin) return;
    const rect = capCanvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const nx = Math.max(0.02, Math.min(0.98, (sx - drawRect.x) / drawRect.w));
    const ny = Math.max(0.02, Math.min(0.98, (sy - drawRect.y) / drawRect.h));
    capture[capture.draggingPin] = { x: nx, y: ny };
    recalcCalibration();
    drawStage();
  }, options);

  const stopDrag = () => { capture.draggingPin = null; };
  capCanvas.addEventListener("pointerup", stopDrag, options);
  capCanvas.addEventListener("pointercancel", stopDrag, options);

  q("#btn-commit-capture").addEventListener("click", () => {
    if (!capture.hasCutout && !runSmartBackgroundRemoval()) return;
    if (!capture.cutoutCanvas) return;

    const species = speciesInput.value.trim() || "Pressed Flower";
    const wMm = Math.max(MIN_COMMIT_MM, Math.min(MAX_COMMIT_MM, roundMm(capture.measuredW)));
    const hMm = Math.max(MIN_COMMIT_MM, Math.min(MAX_COMMIT_MM, roundMm(capture.measuredH)));

    let imageData;
    try {
      imageData = capture.cutoutCanvas.toDataURL("image/png");
    } catch {
      imageData = undefined;
    }

    const specimenInput = {
      id: `spec-cap-${Date.now()}-${commitSeq++}`,
      name: `${species} Cutout`,
      species,
      widthMm: wMm,
      heightMm: hMm,
      canvas: capture.cutoutCanvas
    };
    if (imageData) specimenInput.imageData = imageData;

    const spec = studio.store.addSpecimen(specimenInput);
    const state = studio.store.getState();
    const offset = (state.layers.length % 5) * 4 - 8;
    studio.store.addLayerFromSpecimen(spec.id, {
      xMm: Math.round(state.sheet.w / 2 + offset),
      yMm: Math.round(state.sheet.h / 2 + offset),
      angle: 0,
      flipX: false
    });

    studio.closeScreen();
    studio.toast(`Added ${species} (${wMm.toFixed(0)}×${hMm.toFixed(0)} mm) at 1:1 scale`);
  }, options);

  // React to studio.openScreen("capture") unhiding #capture.
  const observer = new MutationObserver(() => {
    if (!root.hidden) {
      handleOpen();
    } else {
      cancelAnimationFrame(rafId);
      rafId = 0;
      capture.draggingPin = null;
    }
  });
  observer.observe(root, { attributes: true, attributeFilter: ["hidden"] });

  window.addEventListener("resize", () => {
    if (root.hidden || document.hidden) return;
    resizeCanvas();
    drawStage();
  }, options);

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    } else if (!root.hidden) {
      resizeCanvas();
      drawStage();
    }
  }, options);

  if (studio.signal) {
    studio.signal.addEventListener("abort", () => {
      observer.disconnect();
      cancelAnimationFrame(rafId);
    }, { once: true });
  }

  if (!root.hidden) {
    handleOpen();
  }
}

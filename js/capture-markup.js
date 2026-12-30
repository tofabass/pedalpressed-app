// The capture screen's HTML and its built-in demo photos.
import { createPetalCanvas } from "./botanicals.js";
import { DEFAULT_SHADOWS, DEFAULT_STRENGTH } from "./cutout.js";

export const MIN_RULER_MM = 5;
export const MAX_RULER_MM = 300;
export const DEFAULT_RULER_MM = 50;
export const DEFAULT_BRUSH = 26;
export const RULER_HINT = "Drag the two green brackets onto two marks on the ruler, then tap Remove Background. Pinch to zoom in.";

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

function sliderRow(id, low, min, max, value, high = "") {
  return `
    <label class="cap-slider-row">
      <span>${low}</span>
      <span>${high}</span>
      <input type="range" id="${id}" min="${min}" max="${max}" value="${value}" aria-label="${high ? `${low} to ${high}` : low}">
    </label>`;
}

export function buildCaptureMarkup() {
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
          ${RULER_HINT}
        </div>
      </div>

      <div class="capture-sidebar glass">
        <div class="cap-section">
          <div class="cap-label">1. Source Photo (flower beside a ruler)</div>
          <div class="cap-row">
            <label class="cap-pill cap-btn-accent">
              Take / Choose Photo
              <input type="file" id="photo-input" accept="image/*" hidden>
            </label>
            <button type="button" class="cap-pill" id="btn-save-photo">Save Photo</button>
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
          <div class="cap-label">3. Background Removal</div>
          <div class="cap-row cap-bg-row">
            <span class="cap-swatch" id="bg-swatch" title="Background color being removed"></span>
            <button type="button" class="cap-chip is-active" data-bg="auto">Auto</button>
            <button type="button" class="cap-chip" data-bg="white">White</button>
            <button type="button" class="cap-chip" data-bg="black">Black</button>
            <button type="button" class="cap-chip" id="btn-pick-bg">Pick Color</button>
          </div>
          <div class="cap-row">
            <button type="button" class="cap-pill cap-btn-accent" id="btn-smart-cutout">Remove Background</button>
            <button type="button" class="cap-pill" id="btn-reset-cutout">Back to Photo</button>
          </div>
          <div class="cap-tune" id="cap-tune" hidden>
            <div class="cap-row cap-tools" role="group" aria-label="Touch-up tool">
              <button type="button" class="cap-chip is-active" data-tool="move">Look</button>
              <button type="button" class="cap-chip" data-tool="keep">Bring Back</button>
              <button type="button" class="cap-chip" data-tool="erase">Erase</button>
              <button type="button" class="cap-chip" id="btn-undo-stroke" disabled>Undo</button>
            </div>
            <div id="cap-brush" class="cap-brush" hidden>
              ${sliderRow("brush-size", "Brush size", 6, 80, DEFAULT_BRUSH)}
              <label class="cap-check-row">
                <input type="checkbox" id="brush-smart" checked>
                <span>Snap to edges</span>
              </label>
            </div>
            ${sliderRow("bg-strength", "Keep more", 0, 100, DEFAULT_STRENGTH, "Remove more")}
            ${sliderRow("bg-shadows", "Keep shadows", 0, 100, DEFAULT_SHADOWS, "Remove shadows")}
            ${sliderRow("bg-edge", "Tighter edge", -3, 3, 0, "Fuller edge")}
            <label class="cap-check-row">
              <input type="checkbox" id="bg-gaps" checked>
              <span>Clear gaps between petals and stems</span>
            </label>
            <div class="cap-row">
              <button type="button" class="cap-pill" id="btn-reset-tune">Reset Fine-Tuning</button>
              <button type="button" class="cap-pill" id="btn-save-cutout">Save Cutout</button>
            </div>
          </div>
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

export function renderDemoScene(demoKey) {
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

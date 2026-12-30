import { drawThumb } from "./botanicals.js";
import { computeView, drawSheet, drawLayer } from "./canvas.js";
import { savePicture } from "./save-picture.js";

export function filterSpecimensBySpecies(specimens, species = "All") {
  if (!Array.isArray(specimens)) return [];
  if (!species || species === "All") return specimens.slice();
  return specimens.filter((spec) => spec && spec.species === species);
}

export function getGuideStepSummary(layers, rawStep, placedMap = {}) {
  if (!Array.isArray(layers) || layers.length === 0) {
    return {
      total: 0,
      step: 0,
      stepNumber: 0,
      layer: null,
      isFirst: true,
      isLast: true,
      placedCount: 0,
      progressPercent: 0,
      items: []
    };
  }

  const total = layers.length;
  const parsed = Number.isFinite(rawStep) ? Math.trunc(rawStep) : 0;
  const step = Math.max(0, Math.min(total - 1, parsed));
  const hasPlaced = (id) =>
    Boolean(placedMap && (placedMap instanceof Set ? placedMap.has(id) : placedMap[id]));

  let placedCount = 0;
  // Store layers are ordered bottom-to-top, matching physical assembly order.
  const items = layers.map((layer, index) => {
    const isPlaced = hasPlaced(layer.id);
    if (isPlaced) placedCount++;
    return {
      index,
      stepNumber: index + 1,
      id: layer.id,
      name: layer.name,
      species: layer.species,
      isCurrent: index === step,
      isPlaced
    };
  });

  return {
    total,
    step,
    stepNumber: step + 1,
    layer: layers[step],
    isFirst: step === 0,
    isLast: step === total - 1,
    placedCount,
    progressPercent: Math.round((placedCount / total) * 100),
    items
  };
}

function makeEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function buildTrayMarkup(root) {
  root.replaceChildren();
  const inner = makeEl("div", "flyin-inner tray-screen");

  const header = makeEl("header", "flyin-header glass");
  const titleGroup = makeEl("div", "flyin-title-group");
  titleGroup.append(
    makeEl("span", "flyin-kicker", "Pressed Collection · True mm Scale"),
    makeEl("h1", "flyin-title", "Flower Tray")
  );

  const metrics = makeEl("div", "flyin-metrics");
  const stat = makeEl("div", "mini-stat is-live");
  const countEl = makeEl("strong", "ms-val", "0");
  countEl.id = "tray-count";
  stat.append(countEl, makeEl("span", "ms-lbl", "Specimens"));
  metrics.append(stat);

  const btns = makeEl("div", "header-btn-group");
  const captureBtn = makeEl("button", "pill-btn accent-fill", "+ Capture New");
  captureBtn.type = "button";
  captureBtn.id = "tray-open-capture";
  const closeBtn = makeEl("button", "pill-btn", "Back to Studio");
  closeBtn.type = "button";
  closeBtn.id = "close-tray";
  btns.append(captureBtn, closeBtn);

  header.append(titleGroup, metrics, btns);

  const filtersEl = makeEl("div", "tray-filters glass");
  filtersEl.id = "tray-filters";
  filtersEl.setAttribute("role", "group");
  filtersEl.setAttribute("aria-label", "Filter specimens by species");

  const gridEl = makeEl("div", "tray-grid");
  gridEl.id = "tray-grid";

  inner.append(header, filtersEl, gridEl);
  root.append(inner);

  return { countEl, filtersEl, gridEl, captureBtn, closeBtn };
}

function buildGuideMarkup(root) {
  root.replaceChildren();
  const inner = makeEl("div", "flyin-inner guide-screen");

  const header = makeEl("header", "flyin-header glass");
  const titleGroup = makeEl("div", "flyin-title-group");
  titleGroup.append(
    makeEl("span", "flyin-kicker", "Physical Assembly Sequence · Bottom to Top"),
    makeEl("h1", "flyin-title", "Layer-by-Layer Build Guide")
  );

  const metrics = makeEl("div", "flyin-metrics");
  const stepStat = makeEl("div", "mini-stat is-live");
  const stepNumEl = makeEl("strong", "ms-val", "0 / 0");
  stepNumEl.id = "guide-step-num";
  stepStat.append(stepNumEl, makeEl("span", "ms-lbl", "Current Layer"));

  const doneStat = makeEl("div", "mini-stat");
  const doneCountEl = makeEl("strong", "ms-val", "0%");
  doneCountEl.id = "guide-done-count";
  doneStat.append(doneCountEl, makeEl("span", "ms-lbl", "Placed"));
  metrics.append(stepStat, doneStat);

  const closeBtn = makeEl("button", "pill-btn", "Back to Studio");
  closeBtn.type = "button";
  closeBtn.id = "close-guide";

  header.append(titleGroup, metrics, closeBtn);

  const layout = makeEl("div", "guide-layout");
  const canvasWrap = makeEl("div", "guide-canvas-wrap glass");
  const canvas = makeEl("canvas");
  canvas.id = "guide-canvas";
  canvas.setAttribute("aria-label", "Layer placement guide canvas");
  canvasWrap.append(canvas);

  const sidebar = makeEl("aside", "guide-sidebar glass");

  const cardTop = makeEl("div", "guide-card-top");
  const thumbBox = makeEl("div", "guide-thumb-box");
  const thumb = makeEl("canvas");
  thumb.id = "guide-thumb";
  thumb.width = 76;
  thumb.height = 76;
  thumbBox.append(thumb);

  const headMeta = makeEl("div", "guide-head-meta");
  const speciesEl = makeEl("span", "guide-species-pill", "—");
  speciesEl.id = "guide-species";
  const nameEl = makeEl("h2", "guide-petal-name", "No layers yet");
  nameEl.id = "guide-name";
  const sizeEl = makeEl("div", "guide-size", "Add petals in the studio first");
  sizeEl.id = "guide-size";
  headMeta.append(speciesEl, nameEl, sizeEl);
  cardTop.append(thumbBox, headMeta);

  const coordsGrid = makeEl("div", "guide-coords-grid");
  const makeCoord = (id, label) => {
    const box = makeEl("div", "gc-box");
    const val = makeEl("span", "gc-val", "—");
    val.id = id;
    box.append(val, makeEl("span", "gc-lbl", label));
    return { box, val };
  };
  const xCoord = makeCoord("guide-x", "From Left Edge");
  const yCoord = makeCoord("guide-y", "From Top Edge");
  const angleCoord = makeCoord("guide-angle", "Rotation Angle");
  const flipCoord = makeCoord("guide-flip", "Petal Side");
  coordsGrid.append(xCoord.box, yCoord.box, angleCoord.box, flipCoord.box);

  const toggles = makeEl("div", "guide-toggles");
  const makeToggle = (id, label) => {
    const row = makeEl("label", "toggle-line");
    const input = makeEl("input");
    input.type = "checkbox";
    input.id = id;
    input.checked = true;
    row.append(input, makeEl("span", "", label));
    return { row, input };
  };
  const ghostToggle = makeToggle("guide-show-ghosts", "Show already-placed lower layers");
  const crosshairToggle = makeToggle("guide-show-crosshair", "Show mm edge alignment hairlines");
  toggles.append(ghostToggle.row, crosshairToggle.row);

  const nav = makeEl("div", "guide-nav");
  const prevBtn = makeEl("button", "pill-btn", "← Previous");
  prevBtn.type = "button";
  prevBtn.id = "guide-prev";
  const nextBtn = makeEl("button", "pill-btn accent-fill", "Mark Placed & Next →");
  nextBtn.type = "button";
  nextBtn.id = "guide-mark-placed";
  nav.append(prevBtn, nextBtn);

  const sequenceEl = makeEl("div", "guide-sequence");
  sequenceEl.id = "guide-sequence";
  sequenceEl.setAttribute("aria-label", "All placement steps");

  sidebar.append(cardTop, coordsGrid, toggles, nav, sequenceEl);
  layout.append(canvasWrap, sidebar);
  inner.append(header, layout);
  root.append(inner);

  return {
    closeBtn,
    canvas,
    thumb,
    stepNumEl,
    doneCountEl,
    speciesEl,
    nameEl,
    sizeEl,
    xValEl: xCoord.val,
    yValEl: yCoord.val,
    angleValEl: angleCoord.val,
    flipValEl: flipCoord.val,
    ghostToggle: ghostToggle.input,
    crosshairToggle: crosshairToggle.input,
    prevBtn,
    nextBtn,
    sequenceEl
  };
}

function drawGuideHairlines(ctx, view, dpr, layer) {
  const sx = (view.x + layer.xMm * view.pxPerMm) * dpr;
  const sy = (view.y + layer.yMm * view.pxPerMm) * dpr;
  const left = view.x * dpr;
  const top = view.y * dpr;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.strokeStyle = "rgba(61, 227, 176, 0.85)";
  ctx.lineWidth = 1.25 * dpr;
  ctx.setLineDash([5 * dpr, 5 * dpr]);
  ctx.beginPath();
  ctx.moveTo(left, sy);
  ctx.lineTo(sx, sy);
  ctx.moveTo(sx, top);
  ctx.lineTo(sx, sy);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.lineWidth = 1.6 * dpr;
  ctx.beginPath();
  ctx.moveTo(sx - 8 * dpr, sy);
  ctx.lineTo(sx + 8 * dpr, sy);
  ctx.moveTo(sx, sy - 8 * dpr);
  ctx.lineTo(sx, sy + 8 * dpr);
  ctx.stroke();

  ctx.fillStyle = "#3de3b0";
  ctx.font = `600 ${Math.round(11.5 * dpr)}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.fillText(`${layer.xMm.toFixed(0)} mm`, (left + sx) / 2, sy - 6 * dpr);
  ctx.textAlign = "left";
  ctx.fillText(`${layer.yMm.toFixed(0)} mm`, sx + 6 * dpr, (top + sy) / 2);
  ctx.restore();
}

export function initTrayGuide(studio) {
  const { store, openScreen, closeScreen, toast, signal, canvasApi } = studio;
  const trayRoot = document.getElementById("tray");
  const guideRoot = document.getElementById("guide");
  if (!trayRoot && !guideRoot) return;

  const opts = signal ? { signal } : undefined;
  const helpers = {
    computeView: canvasApi?.computeView || computeView,
    drawSheet: canvasApi?.drawSheet || drawSheet,
    drawLayer: canvasApi?.drawLayer || drawLayer
  };

  let trayFilter = "All";
  let guideStep = 0;
  let guideShowGhosts = true;
  let guideShowCrosshair = true;
  const guidePlaced = new Set();

  const tray = trayRoot ? buildTrayMarkup(trayRoot) : null;
  const guide = guideRoot ? buildGuideMarkup(guideRoot) : null;
  const guideCtx = guide ? guide.canvas.getContext("2d") : null;

  function renderTray() {
    if (!tray) return;
    const { specimens } = store.getState();
    tray.countEl.textContent = String(specimens.length);

    const speciesList = ["All", ...new Set(specimens.map((s) => s.species))];
    if (!speciesList.includes(trayFilter)) trayFilter = "All";

    tray.filtersEl.replaceChildren();
    for (const sp of speciesList) {
      const chip = makeEl("button", "tag-chip" + (trayFilter === sp ? " is-active" : ""), sp);
      chip.type = "button";
      chip.setAttribute("aria-pressed", String(trayFilter === sp));
      chip.addEventListener("click", () => {
        trayFilter = sp;
        renderTray();
      });
      tray.filtersEl.append(chip);
    }

    const filtered = filterSpecimensBySpecies(specimens, trayFilter);
    tray.gridEl.replaceChildren();

    if (!filtered.length) {
      tray.gridEl.append(makeEl("div", "tray-empty glass", "No specimens match this species."));
      return;
    }

    for (const spec of filtered) {
      const card = makeEl("div", "specimen-card glass");
      const preview = makeEl("div", "specimen-preview");
      const thumb = makeEl("canvas");
      thumb.width = 130;
      thumb.height = 110;
      drawThumb(thumb, spec.canvas);
      preview.append(thumb);

      const title = makeEl("div", "specimen-title", spec.name);
      const meta = makeEl("div", "specimen-meta");
      meta.append(
        makeEl("span", "", spec.species),
        makeEl("span", "", `${spec.widthMm.toFixed(0)}×${spec.heightMm.toFixed(0)} mm`)
      );

      const actions = makeEl("div", "specimen-actions");
      const placeBtn = makeEl("button", "pill-btn accent-fill", "Place 1:1");
      placeBtn.type = "button";
      placeBtn.addEventListener("click", () => {
        const { sheet, layers } = store.getState();
        const offset = (layers.length % 5) * 4 - 8;
        store.addLayerFromSpecimen(spec.id, {
          xMm: Math.round(sheet.w / 2 + offset),
          yMm: Math.round(sheet.h / 2 + offset)
        });
        closeScreen?.();
        toast?.(`Placed ${spec.name} at exact scale`);
      });

      const removeBtn = makeEl("button", "pill-btn", "Remove");
      removeBtn.type = "button";
      removeBtn.addEventListener("click", () => {
        store.removeSpecimen(spec.id);
        renderTray();
        toast?.("Removed specimen from tray");
      });

      const saveBtn = makeEl("button", "pill-btn", "Save");
      saveBtn.type = "button";
      saveBtn.addEventListener("click", () => {
        if (spec.canvas) savePicture(spec.canvas, spec.name, { toast });
      });

      actions.append(placeBtn, saveBtn, removeBtn);
      card.append(preview, title, meta, actions);
      tray.gridEl.append(card);
    }
  }

  function drawGuideCanvas() {
    if (!guide || !guideCtx || guideRoot.hidden || document.hidden) return;
    const width = guide.canvas.clientWidth;
    const height = guide.canvas.clientHeight;
    if (!width || !height) return;

    const state = store.getState();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pxW = Math.round(width * dpr);
    const pxH = Math.round(height * dpr);
    if (guide.canvas.width !== pxW || guide.canvas.height !== pxH) {
      guide.canvas.width = pxW;
      guide.canvas.height = pxH;
    }

    guideCtx.setTransform(1, 0, 0, 1, 0, 0);
    guideCtx.clearRect(0, 0, pxW, pxH);

    const view = helpers.computeView(width, height, state.sheet);
    if (!view.pxPerMm) return;

    const scale = view.pxPerMm * dpr;
    guideCtx.setTransform(scale, 0, 0, scale, view.x * dpr, view.y * dpr);
    helpers.drawSheet(guideCtx, state, view.pxPerMm);

    const summary = getGuideStepSummary(state.layers, guideStep, guidePlaced);
    if (!summary.layer) return;

    if (guideShowGhosts) {
      guideCtx.globalAlpha = 0.36;
      for (let i = 0; i < summary.step; i++) {
        helpers.drawLayer(guideCtx, { ...state.layers[i], visible: true });
      }
    }

    guideCtx.globalAlpha = 0.08;
    for (let i = summary.step + 1; i < state.layers.length; i++) {
      helpers.drawLayer(guideCtx, { ...state.layers[i], visible: true });
    }

    const cur = { ...summary.layer, visible: true };
    guideCtx.globalAlpha = 1;
    helpers.drawLayer(guideCtx, cur);
    helpers.drawLayer(guideCtx, cur, 1.5 / view.pxPerMm);

    if (guideShowCrosshair) {
      drawGuideHairlines(guideCtx, view, dpr, cur);
    }
  }

  function renderGuideUI() {
    if (!guide) return;
    const { layers } = store.getState();
    const summary = getGuideStepSummary(layers, guideStep, guidePlaced);
    guideStep = summary.step;

    guide.stepNumEl.textContent = `${summary.stepNumber} / ${summary.total}`;
    guide.doneCountEl.textContent = `${summary.progressPercent}%`;
    guide.prevBtn.disabled = summary.isFirst || !summary.total;
    guide.nextBtn.disabled = !summary.total;
    guide.nextBtn.textContent = summary.isLast && summary.total
      ? "Mark Final Layer Placed"
      : "Mark Placed & Next →";

    if (!summary.layer) {
      guide.speciesEl.textContent = "Empty";
      guide.nameEl.textContent = "No layers yet";
      guide.sizeEl.textContent = "Add petals in the studio first";
      guide.xValEl.textContent = "—";
      guide.yValEl.textContent = "—";
      guide.angleValEl.textContent = "—";
      guide.flipValEl.textContent = "—";
      drawThumb(guide.thumb, null);
      guide.sequenceEl.replaceChildren();
      drawGuideCanvas();
      return;
    }

    const cur = summary.layer;
    guide.speciesEl.textContent = cur.species;
    guide.nameEl.textContent = cur.name;
    guide.sizeEl.textContent = `${cur.widthMm.toFixed(0)} × ${cur.heightMm.toFixed(0)} mm · True Scale`;
    guide.xValEl.textContent = `${cur.xMm.toFixed(1)} mm`;
    guide.yValEl.textContent = `${cur.yMm.toFixed(1)} mm`;
    guide.angleValEl.textContent = `${cur.angle}°`;
    guide.flipValEl.textContent = cur.flipX ? "Flipped" : "Front";
    drawThumb(guide.thumb, cur.canvas);

    guide.sequenceEl.replaceChildren();
    for (const item of summary.items) {
      const btn = makeEl(
        "button",
        "seq-item" + (item.isCurrent ? " is-current" : "") + (item.isPlaced ? " is-placed" : "")
      );
      btn.type = "button";
      const status = item.isPlaced ? "Placed" : (item.isCurrent ? "Now" : "");
      btn.append(
        makeEl("span", "", `${item.stepNumber}. ${item.name} · ${item.species}`),
        makeEl("span", "", status)
      );
      btn.addEventListener("click", () => {
        guideStep = item.index;
        renderGuideUI();
      });
      guide.sequenceEl.append(btn);
    }

    drawGuideCanvas();
  }

  if (tray) {
    tray.closeBtn.addEventListener("click", () => closeScreen?.(), opts);
    tray.captureBtn.addEventListener("click", () => openScreen?.("capture"), opts);
  }

  if (guide) {
    guide.closeBtn.addEventListener("click", () => closeScreen?.(), opts);
    guide.ghostToggle.addEventListener("change", (event) => {
      guideShowGhosts = event.target.checked;
      drawGuideCanvas();
    }, opts);
    guide.crosshairToggle.addEventListener("change", (event) => {
      guideShowCrosshair = event.target.checked;
      drawGuideCanvas();
    }, opts);
    guide.prevBtn.addEventListener("click", () => {
      if (guideStep > 0) {
        guideStep--;
        renderGuideUI();
      }
    }, opts);
    guide.nextBtn.addEventListener("click", () => {
      const { layers } = store.getState();
      const summary = getGuideStepSummary(layers, guideStep, guidePlaced);
      if (!summary.layer) return;
      guidePlaced.add(summary.layer.id);
      if (!summary.isLast) {
        guideStep = summary.step + 1;
      } else {
        toast?.("All layers placed — scene complete");
      }
      renderGuideUI();
    }, opts);
  }

  const unsubscribe = store.subscribe(() => {
    if (document.hidden) return;
    if (trayRoot && !trayRoot.hidden) renderTray();
    if (guideRoot && !guideRoot.hidden) renderGuideUI();
  });

  const observers = [];
  if (trayRoot) {
    const obs = new MutationObserver(() => {
      if (!trayRoot.hidden) renderTray();
    });
    obs.observe(trayRoot, { attributes: true, attributeFilter: ["hidden"] });
    observers.push(obs);
  }

  if (guideRoot) {
    const obs = new MutationObserver(() => {
      if (!guideRoot.hidden) requestAnimationFrame(renderGuideUI);
    });
    obs.observe(guideRoot, { attributes: true, attributeFilter: ["hidden"] });
    observers.push(obs);

    const resizeObs = new ResizeObserver(() => {
      if (!guideRoot.hidden) drawGuideCanvas();
    });
    resizeObs.observe(guide.canvas);
    observers.push(resizeObs);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    if (trayRoot && !trayRoot.hidden) renderTray();
    if (guideRoot && !guideRoot.hidden) renderGuideUI();
  }, opts);

  signal?.addEventListener("abort", () => {
    unsubscribe();
    for (const obs of observers) obs.disconnect();
  }, { once: true });
}

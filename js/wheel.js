import { SHEETS, MAT_TONES, normalizeAngle } from "./schema.js";
import { drawThumb } from "./botanicals.js";

export const WHEEL_TOOLS = Object.freeze([
  { id: "arrange", label: "Move", icon: "✦", angle: -90, aria: "Arrange petals" },
  { id: "rotate", label: "Rotate", icon: "↻", angle: -30, aria: "Rotate petal" },
  { id: "layers", label: "Layers", icon: "▤", angle: 30, aria: "Manage layers" },
  { id: "guide", label: "Guide", icon: "◈", angle: 90, aria: "Layer build guide" },
  { id: "tray", label: "Tray", icon: "❀", angle: 150, aria: "Pressed flower tray" },
  { id: "capture", label: "Capture", icon: "◎", angle: 210, aria: "Capture flower" }
]);

const HUB_LABELS = { arrange: "Move", rotate: "Rotate", layers: "Layers", mat: "Sheet" };
const NUDGE_STEPS = [-15, -1, 1, 15];
const DRAG_THRESHOLD_PX = 6;

export function clampWheelPosition({
  left,
  top,
  wheelWidth,
  wheelHeight,
  containerWidth,
  containerHeight,
  margin = 8
}) {
  const safeMargin = Number.isFinite(margin) && margin >= 0 ? margin : 8;
  const maxLeft = Math.max(safeMargin, (containerWidth || 0) - (wheelWidth || 0) - safeMargin);
  const maxTop = Math.max(safeMargin, (containerHeight || 0) - (wheelHeight || 0) - safeMargin);
  const nextLeft = Number.isFinite(left) ? left : safeMargin;
  const nextTop = Number.isFinite(top) ? top : safeMargin;
  return {
    left: Math.max(safeMargin, Math.min(maxLeft, nextLeft)),
    top: Math.max(safeMargin, Math.min(maxTop, nextTop))
  };
}

export function pointerAngleDeg(cx, cy, clientX, clientY) {
  if (![cx, cy, clientX, clientY].every(Number.isFinite)) return 0;
  const deg = (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI + 90;
  return normalizeAngle(deg);
}

export function nudgeAngle(currentAngle, delta) {
  const base = Number.isFinite(currentAngle) ? currentAngle : 0;
  const step = Number.isFinite(delta) ? delta : 0;
  return normalizeAngle(base + step);
}

export function createPanelActions(store, { controller, toast } = {}) {
  return {
    setAngle(deg) {
      const layer = store.getSelectedLayer();
      if (!layer) return false;
      return store.rotateLayer(layer.id, deg);
    },
    nudgeSelected(delta) {
      const layer = store.getSelectedLayer();
      if (!layer) return false;
      return store.rotateLayer(layer.id, nudgeAngle(layer.angle, delta));
    },
    resetRotation() {
      const layer = store.getSelectedLayer();
      if (!layer) return false;
      return store.rotateLayer(layer.id, 0);
    },
    flipSelected() {
      const layer = store.getSelectedLayer();
      if (!layer) return false;
      return store.flipLayer(layer.id);
    },
    toggleLayerVisibility(layerId) {
      const layer = store.getState().layers.find((l) => l.id === layerId);
      if (!layer) return false;
      return store.setLayerVisibility(layerId, !layer.visible);
    },
    reorderLayer(layerId, delta) {
      return store.reorderLayer(layerId, delta);
    },
    updateLayerTag(layerId, species) {
      return store.setLayerSpecies(layerId, species);
    },
    removeLayer(layerId) {
      const removed = store.removeLayer(layerId);
      if (removed) toast?.("Petal removed from scene");
      return removed;
    },
    selectSheet(sheetId) {
      const changed = store.setSheet(sheetId);
      if (changed) controller?.fit?.();
      return changed;
    },
    selectMatTone(matTone) {
      return store.setMatTone(matTone);
    },
    toggleGrid(showGrid) {
      return store.setShowGrid(showGrid);
    }
  };
}

function buildSpokeLinesMarkup() {
  const lines = [];
  for (let i = 0; i < 6; i++) {
    const rad = ((i * 60 - 60) * Math.PI) / 180;
    const x1 = (Math.cos(rad) * 44).toFixed(1);
    const y1 = (Math.sin(rad) * 44).toFixed(1);
    const x2 = (Math.cos(rad) * 108).toFixed(1);
    const y2 = (Math.sin(rad) * 108).toFixed(1);
    lines.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>`);
  }
  return lines.join("");
}

function resolveWheelAnchor() {
  const existing = document.getElementById("tool-wheel-anchor");
  if (existing) {
    existing.classList.add("tool-wheel-anchor");
    return existing;
  }
  const host = document.getElementById("wheel") || document.getElementById("stage-wrap");
  if (!host) return null;
  const anchor = document.createElement("div");
  anchor.id = "tool-wheel-anchor";
  anchor.className = "tool-wheel-anchor";
  anchor.setAttribute("aria-label", "Tool wheel");
  host.appendChild(anchor);
  return anchor;
}

export function initWheel(studio) {
  const { store, controller, openScreen, toast, signal } = studio;
  const anchor = resolveWheelAnchor();
  const contextPanel = document.getElementById("context-panel");
  const stageWrap = document.getElementById("stage-wrap");
  if (!anchor || !contextPanel) return;

  const opts = signal ? { signal } : undefined;
  const actions = createPanelActions(store, { controller, toast });

  let activeTool = "arrange";
  let wheelOpen = true;
  let renderedRotateLayerId = null;

  anchor.innerHTML = `
    <div class="tool-wheel is-open" id="tool-wheel">
      <svg class="wheel-svg" viewBox="-120 -120 240 240" aria-hidden="true">
        <defs>
          <radialGradient id="wheelGlow" cx="50%" cy="30%" r="70%">
            <stop offset="0%" stop-color="rgba(255,255,255,0.10)"></stop>
            <stop offset="100%" stop-color="rgba(16,20,27,0.88)"></stop>
          </radialGradient>
        </defs>
        <circle cx="0" cy="0" r="108" fill="url(#wheelGlow)" stroke="rgba(255,255,255,0.12)" stroke-width="1"></circle>
        <circle cx="0" cy="0" r="44" fill="rgba(10,13,18,0.85)" stroke="rgba(255,255,255,0.14)" stroke-width="1"></circle>
        <g id="wheel-spokes">${buildSpokeLinesMarkup()}</g>
      </svg>
      ${WHEEL_TOOLS.map((t) => `
        <button type="button" class="wheel-item${t.id === "arrange" ? " is-active" : ""}" data-tool="${t.id}" style="--angle:${t.angle}deg" aria-label="${t.aria}">
          <span class="wi-icon" aria-hidden="true">${t.icon}</span>
          <span class="wi-label">${t.label}</span>
        </button>
      `).join("")}
      <button type="button" class="wheel-hub" id="wheel-hub" aria-label="Toggle or drag tool wheel" aria-expanded="true">
        <span class="hub-mode" id="hub-mode">Move</span>
        <span class="hub-hint">Drag · Tap</span>
      </button>
    </div>
    <button type="button" class="wheel-mat-pill glass" id="btn-mat-settings" title="Sheet size & grid">Sheet &amp; Grid</button>
  `;

  contextPanel.classList.add("context-panel", "glass");
  contextPanel.hidden = true;
  contextPanel.setAttribute("aria-live", "polite");
  contextPanel.innerHTML = `
    <div class="cp-header">
      <h2 class="cp-title" id="cp-title">Rotate</h2>
      <button type="button" class="close-x" id="cp-close" aria-label="Close panel">×</button>
    </div>
    <div class="cp-body" id="cp-body"></div>
  `;

  const wheelEl = anchor.querySelector("#tool-wheel");
  const wheelHub = anchor.querySelector("#wheel-hub");
  const hubModeLabel = anchor.querySelector("#hub-mode");
  const matPill = anchor.querySelector("#btn-mat-settings");
  const cpTitle = contextPanel.querySelector("#cp-title");
  const cpBody = contextPanel.querySelector("#cp-body");
  const cpClose = contextPanel.querySelector("#cp-close");

  let wheelDrag = null;
  let hasCustomPos = false;

  function applyClampedPosition(left, top) {
    const parentRect = (stageWrap || document.body).getBoundingClientRect();
    const clamped = clampWheelPosition({
      left,
      top,
      wheelWidth: anchor.offsetWidth,
      wheelHeight: anchor.offsetHeight,
      containerWidth: parentRect.width,
      containerHeight: parentRect.height
    });
    anchor.style.left = clamped.left + "px";
    anchor.style.top = clamped.top + "px";
    anchor.style.right = "auto";
    anchor.style.bottom = "auto";
    hasCustomPos = true;
  }

  wheelHub.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    wheelHub.setPointerCapture(e.pointerId);
    const rect = anchor.getBoundingClientRect();
    const parentRect = (stageWrap || document.body).getBoundingClientRect();
    wheelDrag = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origLeft: rect.left - parentRect.left,
      origTop: rect.top - parentRect.top,
      moved: false
    };
  }, opts);

  wheelHub.addEventListener("pointermove", (e) => {
    if (!wheelDrag || wheelDrag.pointerId !== e.pointerId) return;
    const dx = e.clientX - wheelDrag.startX;
    const dy = e.clientY - wheelDrag.startY;
    if (Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
      wheelDrag.moved = true;
      applyClampedPosition(wheelDrag.origLeft + dx, wheelDrag.origTop + dy);
    }
  }, opts);

  function endWheelDrag(e) {
    if (!wheelDrag || wheelDrag.pointerId !== e.pointerId) return;
    const wasTap = !wheelDrag.moved && e.type === "pointerup";
    wheelDrag = null;
    if (wasTap) {
      wheelOpen = !wheelOpen;
      wheelEl.classList.toggle("is-open", wheelOpen);
      wheelHub.setAttribute("aria-expanded", String(wheelOpen));
      if (hasCustomPos) {
        const rect = anchor.getBoundingClientRect();
        const parentRect = (stageWrap || document.body).getBoundingClientRect();
        applyClampedPosition(rect.left - parentRect.left, rect.top - parentRect.top);
      }
    }
  }

  wheelHub.addEventListener("pointerup", endWheelDrag, opts);
  wheelHub.addEventListener("pointercancel", endWheelDrag, opts);

  window.addEventListener("resize", () => {
    if (!hasCustomPos || document.hidden) return;
    const rect = anchor.getBoundingClientRect();
    const parentRect = (stageWrap || document.body).getBoundingClientRect();
    applyClampedPosition(rect.left - parentRect.left, rect.top - parentRect.top);
  }, opts);

  function updateWheelHighlight() {
    hubModeLabel.textContent = HUB_LABELS[activeTool] || "Move";
    for (const btn of anchor.querySelectorAll(".wheel-item")) {
      btn.classList.toggle("is-active", btn.dataset.tool === activeTool);
    }
    matPill.classList.toggle("is-active", activeTool === "mat");
  }

  function updateRotateDialUI() {
    const sel = store.getSelectedLayer();
    const dial = cpBody.querySelector("#rot-dial");
    const needle = cpBody.querySelector("#rot-needle");
    const readout = cpBody.querySelector("#rot-readout");
    if (!sel || !needle || !readout) return;
    needle.style.transform = `rotate(${sel.angle}deg)`;
    readout.textContent = sel.angle + "°";
    dial?.setAttribute("aria-valuenow", String(sel.angle));
  }

  function renderRotatePanel() {
    cpTitle.textContent = "Rotate Petal (1:1 Scale)";
    const sel = store.getSelectedLayer();
    renderedRotateLayerId = sel ? sel.id : null;
    if (!sel) {
      const note = document.createElement("p");
      note.className = "cp-note";
      note.textContent = "Tap any flower petal on the sheet to rotate it. Real petals keep their exact millimeter size.";
      cpBody.appendChild(note);
      return;
    }

    const wrap = document.createElement("div");
    wrap.className = "rot-dial-wrap";
    wrap.innerHTML = `
      <div class="rot-dial" id="rot-dial" role="slider" aria-label="Petal rotation angle" aria-valuemin="-180" aria-valuemax="180" aria-valuenow="${sel.angle}">
        <div class="rot-needle" id="rot-needle"></div>
        <div class="rot-readout" id="rot-readout">${sel.angle}°</div>
      </div>
      <div class="rot-sub">On the sheet: drag the round ↻ handle, or hold the petal with one finger and twist with another</div>
      <div class="nudge-grid">
        ${NUDGE_STEPS.map((d) => `<button type="button" class="nudge-btn" data-d="${d}">${d > 0 ? "+" + d : d}°</button>`).join("")}
      </div>
      <div class="cp-row">
        <button type="button" class="cp-pill" id="cp-reset-rot">Reset 0°</button>
        <button type="button" class="cp-pill" id="cp-flip-rot">Flip Over</button>
      </div>
    `;
    cpBody.appendChild(wrap);
    updateRotateDialUI();

    const dial = wrap.querySelector("#rot-dial");
    let dialPointerId = null;
    let dialLast = 0;
    let dialAngle = 0;
    const dialPointerAngle = (e) => {
      const rect = dial.getBoundingClientRect();
      return pointerAngleDeg(rect.left + rect.width / 2, rect.top + rect.height / 2, e.clientX, e.clientY);
    };
    // Turns by how far the finger moves, so touching the dial never makes the petal jump.
    const turnDial = (e) => {
      const now = dialPointerAngle(e);
      dialAngle = nudgeAngle(dialAngle, normalizeAngle(now - dialLast));
      dialLast = now;
      actions.setAngle(dialAngle);
    };

    dial.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      dialPointerId = e.pointerId;
      dial.setPointerCapture(e.pointerId);
      dialLast = dialPointerAngle(e);
      dialAngle = store.getSelectedLayer()?.angle ?? 0;
    }, opts);
    dial.addEventListener("pointermove", (e) => {
      if (dialPointerId === e.pointerId) turnDial(e);
    }, opts);
    const stopDial = (e) => {
      if (dialPointerId === e.pointerId) dialPointerId = null;
    };
    dial.addEventListener("pointerup", stopDial, opts);
    dial.addEventListener("pointercancel", stopDial, opts);

    for (const btn of wrap.querySelectorAll(".nudge-btn")) {
      btn.addEventListener("click", () => actions.nudgeSelected(Number(btn.dataset.d)), opts);
    }
    wrap.querySelector("#cp-reset-rot").addEventListener("click", () => actions.resetRotation(), opts);
    wrap.querySelector("#cp-flip-rot").addEventListener("click", () => actions.flipSelected(), opts);
  }

  function renderLayersPanel() {
    const state = store.getState();
    const { layers, selectedId } = state;
    cpTitle.textContent = `Layers (${layers.length} · Top to Bottom)`;

    const sel = store.getSelectedLayer();
    if (sel) {
      const tagBox = document.createElement("div");
      tagBox.className = "tag-edit-box";
      const label = document.createElement("span");
      label.className = "cp-label";
      label.textContent = "Selected Flower Tag";
      const input = document.createElement("input");
      input.type = "text";
      input.id = "layer-tag-input";
      input.className = "text-field";
      input.value = sel.species;
      input.placeholder = "Flower species";
      input.addEventListener("input", (e) => {
        actions.updateLayerTag(sel.id, e.target.value);
      }, opts);
      tagBox.append(label, input);
      cpBody.appendChild(tagBox);
    }

    for (let i = layers.length - 1; i >= 0; i--) {
      const layer = layers[i];
      const card = document.createElement("div");
      card.className = "layer-card"
        + (layer.id === selectedId ? " is-picked" : "")
        + (!layer.visible ? " is-hidden" : "");

      const thumb = document.createElement("canvas");
      thumb.className = "layer-thumb";
      thumb.width = 38;
      thumb.height = 38;
      drawThumb(thumb, layer.canvas);

      const meta = document.createElement("div");
      meta.className = "layer-meta";
      const nameEl = document.createElement("div");
      nameEl.className = "layer-name";
      nameEl.textContent = `${i + 1}. ${layer.name}`;
      const subEl = document.createElement("div");
      subEl.className = "layer-sub";
      const badge = document.createElement("span");
      badge.dataset.layerBadge = layer.id;
      badge.textContent = layer.species;
      const dims = document.createElement("span");
      dims.textContent = `· ${Math.round(layer.widthMm)}×${Math.round(layer.heightMm)} mm`;
      subEl.append(badge, dims);
      meta.append(nameEl, subEl);

      const btns = document.createElement("div");
      btns.className = "layer-btns";
      const isTop = i === layers.length - 1;
      const isBottom = i === 0;
      btns.innerHTML = `
        <button type="button" class="tiny-btn" data-act="up" ${isTop ? "disabled" : ""} aria-label="Move layer up">Up</button>
        <button type="button" class="tiny-btn" data-act="down" ${isBottom ? "disabled" : ""} aria-label="Move layer down">Down</button>
        <button type="button" class="tiny-btn" data-act="vis">${layer.visible ? "Hide" : "Show"}</button>
        <button type="button" class="tiny-btn danger" data-act="del">Remove</button>
      `;

      card.append(thumb, meta, btns);
      card.addEventListener("click", (e) => {
        const act = e.target.closest("[data-act]")?.dataset.act;
        if (act === "vis") return actions.toggleLayerVisibility(layer.id);
        if (act === "up") return actions.reorderLayer(layer.id, 1);
        if (act === "down") return actions.reorderLayer(layer.id, -1);
        if (act === "del") return actions.removeLayer(layer.id);
        store.selectLayer(layer.id);
      }, opts);
      cpBody.appendChild(card);
    }
  }

  function renderSheetPanel() {
    const state = store.getState();
    cpTitle.textContent = "Sheet Size & Mat";

    const sizeLabel = document.createElement("div");
    sizeLabel.className = "cp-label";
    sizeLabel.textContent = "Physical Paper / Frame Size";

    const sizeGrid = document.createElement("div");
    sizeGrid.className = "preset-grid";
    for (const preset of Object.values(SHEETS)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "preset-chip" + (state.sheetId === preset.id ? " is-active" : "");
      btn.dataset.sheet = preset.id;
      btn.innerHTML = `${preset.label}<small>${preset.w}×${preset.h} mm</small>`;
      btn.addEventListener("click", () => actions.selectSheet(preset.id), opts);
      sizeGrid.appendChild(btn);
    }

    const toneLabel = document.createElement("div");
    toneLabel.className = "cp-label";
    toneLabel.textContent = "Mat Surface";

    const toneGrid = document.createElement("div");
    toneGrid.className = "preset-grid";
    for (const tone of Object.values(MAT_TONES)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "preset-chip" + (state.matTone === tone.id ? " is-active" : "");
      btn.dataset.tone = tone.id;
      btn.textContent = tone.label;
      btn.addEventListener("click", () => actions.selectMatTone(tone.id), opts);
      toneGrid.appendChild(btn);
    }

    const gridLine = document.createElement("label");
    gridLine.className = "toggle-line";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.id = "cp-grid-toggle";
    checkbox.checked = state.showGrid;
    checkbox.addEventListener("change", (e) => actions.toggleGrid(e.target.checked), opts);
    const gridText = document.createElement("span");
    gridText.textContent = "Show 10 mm alignment grid & rulers";
    gridLine.append(checkbox, gridText);

    const note = document.createElement("p");
    note.className = "cp-note";
    note.textContent = "Changing paper size never scales your petals—only the real-world frame area changes.";

    cpBody.append(sizeLabel, sizeGrid, toneLabel, toneGrid, gridLine, note);
  }

  function renderContextPanel() {
    renderedRotateLayerId = null;
    cpBody.innerHTML = "";
    if (activeTool === "rotate") renderRotatePanel();
    else if (activeTool === "layers") renderLayersPanel();
    else if (activeTool === "mat") renderSheetPanel();
  }

  function activateTool(tool) {
    if (tool === "capture" || tool === "tray" || tool === "guide") {
      openScreen?.(tool);
      return;
    }
    activeTool = tool;
    updateWheelHighlight();
    if (tool === "arrange") {
      contextPanel.hidden = true;
    } else {
      contextPanel.hidden = false;
      renderContextPanel();
    }
  }

  for (const btn of anchor.querySelectorAll(".wheel-item")) {
    btn.addEventListener("click", () => activateTool(btn.dataset.tool), opts);
  }
  matPill.addEventListener("click", () => activateTool("mat"), opts);
  cpClose.addEventListener("click", () => activateTool("arrange"), opts);

  const unsubscribe = store.subscribe((state, change) => {
    if (document.hidden || contextPanel.hidden || change === "layer:move") return;
    if (activeTool === "rotate") {
      const sel = store.getSelectedLayer();
      if (change === "layer:rotate" && sel && sel.id === renderedRotateLayerId) {
        updateRotateDialUI();
        return;
      }
      renderContextPanel();
      return;
    }
    if (activeTool === "layers") {
      if (change === "layer:species") {
        const sel = store.getSelectedLayer();
        const badge = sel && cpBody.querySelector(`[data-layer-badge="${sel.id}"]`);
        if (badge) {
          badge.textContent = sel.species;
          return;
        }
      }
      renderContextPanel();
      return;
    }
    if (activeTool === "mat" && (change === "sheet" || change === "matTone" || change === "grid" || change === "hydrate")) {
      renderContextPanel();
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !contextPanel.hidden) renderContextPanel();
  }, opts);

  signal?.addEventListener("abort", () => unsubscribe());
}

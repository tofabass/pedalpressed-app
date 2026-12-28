import { createStore } from "./store.js";
import { createSeedData, drawThumb } from "./botanicals.js";
import { createCanvasController } from "./canvas.js";
import { guardPageZoom } from "./viewport.js";
import { initWheel } from "./wheel.js";
import { initCapture } from "./capture.js";
import { initTrayGuide } from "./tray-guide.js";
import { initPersistence } from "./persistence.js";

const byId = id => document.getElementById(id);
const store = createStore(createSeedData());
const controller = createCanvasController(byId("scene-canvas"), store, zoom => {
  byId("zoom-readout").textContent = Math.round(zoom * 100) + "%";
});
const events = new AbortController();
const options = { signal: events.signal };
guardPageZoom(events.signal);

function update(state, change) {
  if (document.hidden || change === "layer:move") return;
  const { layers, sheet } = state;
  byId("metric-petals").textContent = layers.length;
  byId("metric-species").textContent = new Set(layers.map(layer => layer.species)).size;
  byId("metric-sheet").textContent = sheet.w + "×" + sheet.h;
  const layer = store.getSelectedLayer();
  byId("selection-bar").hidden = !layer;
  if (!layer) return;
  drawThumb(byId("sel-thumb"), layer.canvas);
  byId("sel-name").textContent = layer.name;
  byId("sel-tag").textContent = layer.species;
  byId("sel-coords").textContent = `${layer.widthMm} × ${layer.heightMm} mm · ${layer.angle}° · Scale locked`;
  byId("sel-flip").setAttribute("aria-pressed", String(layer.flipX));
  byId("sel-up").disabled = layer === layers.at(-1);
  byId("sel-down").disabled = layer === layers[0];
}

const unsubscribe = store.subscribe(update);
update(store.getState());
const actions = {
  "sel-flip": store.flipLayer,
  "sel-up": id => store.reorderLayer(id, 1),
  "sel-down": id => store.reorderLayer(id, -1),
  "sel-remove": store.removeLayer,
  "zoom-out": () => controller.zoomBy(1 / 1.18),
  "zoom-in": () => controller.zoomBy(1.18),
  "zoom-fit": controller.fit
};
for (const [id, action] of Object.entries(actions)) {
  byId(id).addEventListener("click", () => action(store.getState().selectedId), options);
}

const screens = new Map([...document.querySelectorAll(".flyin")].map(node => [node.id, node]));
function closeScreen() {
  for (const screen of screens.values()) screen.hidden = true;
}
function openScreen(name) {
  const screen = screens.get(name);
  if (!screen) return;
  closeScreen();
  screen.hidden = false;
}

let toastTimer;
function hideToast() {
  clearTimeout(toastTimer);
  byId("toast").hidden = true;
}
function toast(message) {
  hideToast();
  if (document.hidden) return;
  byId("toast").textContent = message;
  byId("toast").hidden = false;
  toastTimer = setTimeout(hideToast, 2400);
}

const studio = { store, controller, openScreen, closeScreen, toast, signal: events.signal };
for (const init of [initWheel, initCapture, initTrayGuide, initPersistence]) init(studio);

document.addEventListener("visibilitychange", () => {
  if (document.hidden) hideToast();
  else update(store.getState());
}, options);
window.addEventListener("pagehide", event => {
  if (event.persisted) return;
  hideToast();
  unsubscribe();
  controller.destroy();
  events.abort();
}, options);

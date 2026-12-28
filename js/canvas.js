import { attachGestures, computeView, createViewport } from "./viewport.js";
import { normalizeAngle } from "./schema.js";

export { computeView };

const HANDLE_GAP = 34;
const HANDLE_RADIUS = 14;
const FINGER_SLOP = 14;
const SNAP_DEG = 3;

export function mmToScreen(view, x, y) {
  return { x: view.x + x * view.pxPerMm, y: view.y + y * view.pxPerMm };
}

export function screenToMm(view, x, y) {
  return { x: (x - view.x) / view.pxPerMm, y: (y - view.y) / view.pxPerMm };
}

const radians = layer => layer.angle * Math.PI / 180;

export function hitTest(layers, x, y) {
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i];
    if (!layer.visible) continue;
    const dx = x - layer.xMm;
    const dy = y - layer.yMm;
    const c = Math.cos(radians(layer));
    const s = Math.sin(radians(layer));
    const u = .5 + (dx * c + dy * s) * (layer.flipX ? -1 : 1) / layer.widthMm;
    const v = .5 + (dy * c - dx * s) / layer.heightMm;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
    const image = layer.canvas;
    if (!image || image.getContext("2d").getImageData(
      Math.floor(u * image.width), Math.floor(v * image.height), 1, 1
    ).data[3] > 0) return layer;
  }
  return null;
}

export function drawSheet(ctx, { sheet: { w, h }, matTone, showGrid }, scale) {
  ctx.save();
  const tone = ctx.createLinearGradient(0, 0, w, h);
  const warm = matTone === "parchmentDark";
  tone.addColorStop(0, warm ? "#24211d" : "#171c25");
  tone.addColorStop(1, warm ? "#1a1815" : "#11151c");
  ctx.fillStyle = tone;
  ctx.lineWidth = 1 / scale;
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, 3);
  ctx.shadowColor = "#0009";
  ctx.shadowBlur = 30;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "#ffffff28";
  ctx.stroke();
  if (showGrid) {
    ctx.clip();
    ctx.beginPath();
    for (let x = 10; x < w; x += 10) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = 10; y < h; y += 10) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.strokeStyle = "#ffffff0c";
    ctx.stroke();
  }
  ctx.restore();
}

export function drawLayer(ctx, layer, outlineWidth = 0) {
  if (!layer.visible || !layer.canvas) return;
  ctx.save();
  ctx.translate(layer.xMm, layer.yMm);
  ctx.rotate(radians(layer));
  if (layer.flipX) ctx.scale(-1, 1);
  const { widthMm: w, heightMm: h } = layer;
  if (outlineWidth) {
    ctx.lineWidth = outlineWidth;
    ctx.strokeStyle = "#3de3b0";
    ctx.setLineDash([4 * outlineWidth, 3 * outlineWidth]);
    ctx.strokeRect(-w / 2, -h / 2, w, h);
  } else {
    ctx.drawImage(layer.canvas, -w / 2, -h / 2, w, h);
  }
  ctx.restore();
}

// Fingers are wider than stems: when a touch just misses, look around it.
function findLayer(layers, view, point, slop) {
  const at = screenToMm(view, point.x, point.y);
  let layer = hitTest(layers, at.x, at.y);
  for (let i = 0; i < 8 && slop && !layer; i++) {
    const a = (i * Math.PI) / 4;
    const near = screenToMm(view, point.x + Math.cos(a) * slop, point.y + Math.sin(a) * slop);
    layer = hitTest(layers, near.x, near.y);
  }
  return layer;
}

// Where the round rotate handle sits. It moves to the other end when it would be off screen.
export function handlePosition(view, layer, size) {
  const center = mmToScreen(view, layer.xMm, layer.yMm);
  const reach = (layer.heightMm / 2) * view.pxPerMm + HANDLE_GAP;
  const a = radians(layer);
  const spot = (side) => ({
    x: center.x + Math.sin(a) * reach * side,
    y: center.y - Math.cos(a) * reach * side,
    side
  });
  const inside = (p) => p.x > HANDLE_RADIUS && p.y > HANDLE_RADIUS &&
    p.x < size.width - HANDLE_RADIUS && p.y < size.height - HANDLE_RADIUS;
  const top = spot(1);
  const bottom = spot(-1);
  return inside(top) || !inside(bottom) ? top : bottom;
}

export function snapAngle(angle) {
  const nearest = Math.round(angle / 45) * 45 + 0; // The + 0 turns -0 into 0.
  return Math.abs(angle - nearest) <= SNAP_DEG ? nearest : angle;
}

function drawHandle(ctx, view, layer, spot, turning) {
  const center = mmToScreen(view, layer.xMm, layer.yMm);
  const length = Math.hypot(spot.x - center.x, spot.y - center.y);
  const edge = (length - HANDLE_GAP) / length;
  ctx.strokeStyle = "#3de3b0";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(center.x + (spot.x - center.x) * edge, center.y + (spot.y - center.y) * edge);
  ctx.lineTo(spot.x, spot.y);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(spot.x, spot.y, HANDLE_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = turning ? "#3de3b0" : "#10151d";
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = turning ? "#071611" : "#3de3b0";
  ctx.font = "600 17px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("\u21bb", spot.x, spot.y + 1);
  if (!turning) return;
  ctx.fillStyle = "#0b0d11e6";
  ctx.beginPath();
  ctx.roundRect(center.x - 34, center.y - 17, 68, 34, 10);
  ctx.fill();
  ctx.fillStyle = "#3de3b0";
  ctx.fillText(`${layer.angle}\u00b0`, center.x, center.y + 1);
}

export function createCanvasController(canvas, store, onZoom) {
  const ctx = canvas.getContext("2d");
  const events = new AbortController();
  const options = { signal: events.signal };
  let frame = null;
  let grab = null; // What the current finger, pencil or mouse is holding.

  const getSize = () => ({ width: canvas.clientWidth, height: canvas.clientHeight });
  const viewport = createViewport({
    getSize,
    getContent: () => store.getState().sheet,
    onChange(zoom) {
      onZoom?.(zoom);
      invalidate();
    }
  });
  const { getView } = viewport;

  function render() {
    frame = null;
    const view = getView();
    if (!view.pxPerMm || document.hidden) return;
    const dpr = Math.min(2, window.devicePixelRatio);
    const width = Math.round(canvas.clientWidth * dpr);
    const height = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.resetTransform();
    ctx.clearRect(0, 0, width, height);
    const scale = view.pxPerMm * dpr;
    ctx.setTransform(scale, 0, 0, scale, view.x * dpr, view.y * dpr);
    const state = store.getState();
    drawSheet(ctx, state, view.pxPerMm);
    for (const layer of state.layers) drawLayer(ctx, layer);
    const selected = store.getSelectedLayer();
    if (!selected?.visible) return;
    drawLayer(ctx, selected, 1.5 / view.pxPerMm);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawHandle(ctx, view, selected, handlePosition(view, selected, getSize()), Boolean(grab?.turning));
  }

  function invalidate() {
    if (frame == null && !document.hidden) frame = requestAnimationFrame(render);
  }

  const angleFrom = (layer, point) => {
    const center = mmToScreen(getView(), layer.xMm, layer.yMm);
    return (Math.atan2(point.y - center.y, point.x - center.x) * 180) / Math.PI;
  };

  function turnBy(degrees) {
    grab.angle += degrees;
    store.rotateLayer(grab.id, snapAngle(normalizeAngle(grab.angle)));
  }

  let selectedBefore = null;
  const tool = {
    start(point, event) {
      selectedBefore = store.getState().selectedId;
      const view = getView();
      const touch = event.pointerType === "touch";
      const selected = store.getSelectedLayer();
      if (selected?.visible) {
        const spot = handlePosition(view, selected, getSize());
        if (Math.hypot(point.x - spot.x, point.y - spot.y) <= HANDLE_RADIUS + (touch ? 14 : 4)) {
          grab = { id: selected.id, turning: true, angle: selected.angle, last: angleFrom(selected, point), before: { ...selected } };
          invalidate();
          return;
        }
      }
      const layer = findLayer(store.getState().layers, view, point, touch ? FINGER_SLOP : 0);
      grab = { id: layer?.id, angle: layer?.angle, last: point, before: layer && { ...layer }, x: layer?.xMm, y: layer?.yMm };
      // With touch, wait: this may be the first finger of a pinch.
      if (layer && !touch) store.selectLayer(layer.id);
    },
    move(point) {
      if (!grab) return;
      if (grab.turning) {
        const layer = store.getSelectedLayer();
        if (!layer) return;
        const now = angleFrom(layer, point);
        turnBy(((now - grab.last + 540) % 360) - 180);
        grab.last = now;
        return;
      }
      if (grab.id) {
        const { pxPerMm } = getView();
        store.selectLayer(grab.id);
        grab.x += (point.x - grab.last.x) / pxPerMm;
        grab.y += (point.y - grab.last.y) / pxPerMm;
        store.moveLayer(grab.id, grab.x, grab.y);
      } else {
        viewport.moveAnchor(grab.last, point);
      }
      grab.last = point;
    },
    end(_, { tapped }) {
      if (tapped && !grab?.turning) store.selectLayer(grab?.id);
      grab = null;
      invalidate();
    },
    cancel() {
      if (grab?.id && grab.before) {
        const { id, xMm, yMm, angle } = grab.before;
        const now = store.getState().layers.find((l) => l.id === id);
        if (now && (now.xMm !== xMm || now.yMm !== yMm)) store.moveLayer(id, xMm, yMm);
        if (now && now.angle !== angle) store.rotateLayer(id, angle);
        store.selectLayer(selectedBefore);
      }
      grab = null;
      invalidate();
    },
    canTwist: () => Boolean(grab?.id) && !grab.turning,
    twist(degrees) {
      grab.turning = true;
      store.selectLayer(grab.id);
      turnBy(degrees);
    }
  };
  const gestures = attachGestures(canvas, viewport, tool, events.signal);

  function pause() {
    cancelAnimationFrame(frame);
    frame = null;
    gestures.reset();
  }
  document.addEventListener("visibilitychange", () => document.hidden ? pause() : invalidate(), options);
  const observer = new ResizeObserver(invalidate);
  observer.observe(canvas);
  const unsubscribe = store.subscribe(invalidate);
  invalidate();
  return {
    getView,
    invalidate,
    zoomBy: viewport.zoomBy,
    fit: viewport.fit,
    destroy() {
      pause();
      observer.disconnect();
      unsubscribe();
      events.abort();
    }
  };
}

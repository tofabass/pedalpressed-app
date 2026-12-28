// Shared zoom, pan and touch handling for every canvas.
// One finger, pencil or mouse uses the current tool. Two fingers always zoom and pan,
// unless the tool is already holding something, in which case the second finger twists it.

const HOLD_MS = 220;
const DRAG_START_PX = 6;

export function computeView(width, height, sheet, zoom = 1, panX = 0, panY = 0) {
  const pad = Math.min(48, width / 6, height / 6);
  const pxPerMm = Math.min((width - pad) / sheet.w, (height - pad) / sheet.h) * zoom;
  return {
    pxPerMm,
    x: (width - sheet.w * pxPerMm) / 2 + panX,
    y: (height - sheet.h * pxPerMm) / 2 + panY
  };
}

export function createViewport({ getSize, getContent, min = 0.4, max = 8, onChange }) {
  let zoom = 1;
  let panX = 0;
  let panY = 0;

  function getView() {
    const { width, height } = getSize();
    return computeView(width, height, getContent(), zoom, panX, panY);
  }

  function limitPan() {
    // Always leave a corner of the content on screen, so it cannot get lost.
    const { width, height } = getSize();
    const content = getContent();
    const { pxPerMm } = getView();
    const maxX = (width + content.w * pxPerMm) / 2 - 60;
    const maxY = (height + content.h * pxPerMm) / 2 - 60;
    panX = Math.max(-maxX, Math.min(maxX, panX));
    panY = Math.max(-maxY, Math.min(maxY, panY));
  }

  // Scales by factor while the content under `from` ends up under `to`.
  function moveAnchor(from, to, factor = 1) {
    const before = getView();
    const u = (from.x - before.x) / before.pxPerMm;
    const v = (from.y - before.y) / before.pxPerMm;
    zoom = Math.min(max, Math.max(min, zoom * factor));
    const after = getView();
    panX += to.x - (after.x + u * after.pxPerMm);
    panY += to.y - (after.y + v * after.pxPerMm);
    limitPan();
    onChange?.(zoom);
  }

  return {
    getView,
    moveAnchor,
    getZoom: () => zoom,
    zoomBy(factor) {
      const { width, height } = getSize();
      const center = { x: width / 2, y: height / 2 };
      moveAnchor(center, center, factor);
    },
    fit() {
      zoom = 1;
      panX = panY = 0;
      onChange?.(zoom);
    },
    // Centers a part of the content and fills the canvas with it.
    frame({ x, y, width: w, height: h }) {
      const size = getSize();
      const content = getContent();
      zoom = 1;
      panX = panY = 0;
      const base = getView().pxPerMm;
      const want = Math.min((size.width * 0.86) / w, Math.max(size.height * 0.5, size.height - 170) / h);
      zoom = Math.min(max, Math.max(min, want / base));
      const scale = base * zoom;
      panX = (content.w / 2 - (x + w / 2)) * scale;
      // Sits a little high, leaving room for the size label and hint underneath.
      panY = (content.h / 2 - (y + h / 2)) * scale - 45;
      onChange?.(zoom);
    }
  };
}

export function pinchChange(before, after) {
  const mid = ([a, b]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const span = ([a, b]) => Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
  return { from: mid(before), to: mid(after), factor: span(after) / span(before) };
}

const lineAngle = ([a, b]) => (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;

// tool: { start(point, event), move(point), end(point, { tapped }), cancel(),
//         canTwist(), twist(degrees) }. move only fires after a small, deliberate drag.
export function attachGestures(canvas, viewport, tool, signal) {
  const touches = new Map();
  const options = { signal };
  let mode = "idle"; // idle, tool, pinch, twist, or spent (waiting for every finger to lift)
  let active = null;
  let twistFrom = 0;

  const pointOf = (event) => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const firstTwo = () => [...touches.values()].slice(0, 2);

  function beginTool(event, point) {
    mode = "tool";
    active = { id: event.pointerId, at: point, time: event.timeStamp, moved: false, type: event.pointerType };
    tool.start(point, event);
  }

  function reset() {
    if (mode === "tool") tool.cancel?.();
    touches.clear();
    mode = "idle";
    active = null;
  }

  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || document.hidden) return;
    // Focus stays out of text boxes while drawing, so the iPad keyboard closes.
    if (document.activeElement?.matches?.("input")) document.activeElement.blur();
    const point = pointOf(event);
    if (event.pointerType !== "touch") {
      if (mode === "tool" && active.type === "touch") tool.cancel?.();
      else if (mode === "tool") return;
      touches.clear();
      canvas.setPointerCapture(event.pointerId);
      beginTool(event, point);
      return;
    }
    // A resting palm must not interrupt the pencil.
    if (mode === "tool" && active.type !== "touch") return;
    canvas.setPointerCapture(event.pointerId);
    touches.set(event.pointerId, point);
    if (touches.size === 1) {
      beginTool(event, point);
    } else if (touches.size === 2 && mode === "tool") {
      const held = event.timeStamp - active.time > HOLD_MS;
      if (held && tool.canTwist?.()) {
        mode = "twist";
        twistFrom = lineAngle(firstTwo());
      } else {
        tool.cancel?.();
        mode = "pinch";
      }
    }
  }, options);

  canvas.addEventListener("pointermove", (event) => {
    const point = pointOf(event);
    if (mode === "tool" && event.pointerId === active.id) {
      if (touches.has(event.pointerId)) touches.set(event.pointerId, point);
      if (!active.moved && Math.hypot(point.x - active.at.x, point.y - active.at.y) < DRAG_START_PX) return;
      active.moved = true;
      tool.move(point, event);
      return;
    }
    if (!touches.has(event.pointerId)) {
      if (mode === "idle") tool.hover?.(point, event);
      return;
    }
    const before = firstTwo();
    touches.set(event.pointerId, point);
    if (mode === "pinch") {
      const { from, to, factor } = pinchChange(before, firstTwo());
      viewport.moveAnchor(from, to, factor);
    } else if (mode === "twist") {
      const angle = lineAngle(firstTwo());
      tool.twist(((angle - twistFrom + 540) % 360) - 180);
      twistFrom = angle;
    }
  }, options);

  function lift(event, cancelled) {
    const wasTouch = touches.delete(event.pointerId);
    if (mode === "tool" && event.pointerId === active.id) {
      if (cancelled) tool.cancel?.();
      else tool.end(pointOf(event), { tapped: !active.moved });
      mode = "idle";
    } else if (wasTouch && (mode === "pinch" || mode === "twist")) {
      if (mode === "twist") tool.end(pointOf(event), { tapped: false });
      mode = "spent";
    }
    if (mode === "spent" && touches.size === 0) mode = "idle";
    if (mode === "idle") active = null;
  }
  canvas.addEventListener("pointerup", (event) => lift(event, false), options);
  canvas.addEventListener("pointercancel", (event) => lift(event, true), options);
  canvas.addEventListener("pointerleave", () => { if (mode === "idle") tool.hover?.(null); }, options);

  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    if (mode !== "idle") return;
    // Trackpad pinches arrive as ctrl+wheel with much smaller steps.
    const at = pointOf(event);
    viewport.moveAnchor(at, at, Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.001)));
  }, { ...options, passive: false });

  return { reset };
}

// Stops the browser from zooming the whole page. Safari ignores user-scalable=no, so its
// own gesture events have to be refused as well.
export function guardPageZoom(signal) {
  const options = { signal, passive: false };
  const refuse = (event) => event.preventDefault();
  for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
    document.addEventListener(type, refuse, options);
  }
  document.addEventListener("touchmove", (event) => {
    if (event.touches.length > 1 && event.cancelable) event.preventDefault();
  }, options);
  document.addEventListener("wheel", (event) => {
    if (event.ctrlKey) event.preventDefault();
  }, options);
}

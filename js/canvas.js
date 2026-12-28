export function computeView(width, height, sheet, zoom = 1, panX = 0, panY = 0) {
  const pad = Math.min(48, width / 6, height / 6);
  const pxPerMm = Math.min((width - pad) / sheet.w, (height - pad) / sheet.h) * zoom;
  return {
    pxPerMm,
    x: (width - sheet.w * pxPerMm) / 2 + panX,
    y: (height - sheet.h * pxPerMm) / 2 + panY
  };
}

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

export function createCanvasController(canvas, store, onZoom) {
  const ctx = canvas.getContext("2d");
  const events = new AbortController();
  const options = { signal: events.signal };
  let zoom = 1, panX = 0, panY = 0;
  let drag, frame;

  function getView() {
    return computeView(canvas.clientWidth, canvas.clientHeight, store.getState().sheet, zoom, panX, panY);
  }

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
    if (selected) drawLayer(ctx, selected, 1.5 / view.pxPerMm);
  }

  function invalidate() {
    if (frame == null && !document.hidden) frame = requestAnimationFrame(render);
  }

  function setZoom(value) {
    zoom = Math.min(3.2, Math.max(.55, value));
    onZoom?.(zoom);
    invalidate();
  }

  canvas.addEventListener("pointerdown", event => {
    if (drag || event.button !== 0 || document.hidden) return;
    const view = getView();
    const point = screenToMm(view, event.offsetX, event.offsetY);
    const layer = hitTest(store.getState().layers, point.x, point.y);
    canvas.setPointerCapture(event.pointerId);
    drag = {
      pointer: event.pointerId, id: layer?.id, scale: layer ? view.pxPerMm : 1,
      x: event.clientX, y: event.clientY, startX: layer?.xMm ?? panX, startY: layer?.yMm ?? panY
    };
    store.selectLayer(layer?.id);
  }, options);

  canvas.addEventListener("pointermove", event => {
    if (drag?.pointer !== event.pointerId) return;
    const x = drag.startX + (event.clientX - drag.x) / drag.scale;
    const y = drag.startY + (event.clientY - drag.y) / drag.scale;
    if (drag.id) store.moveLayer(drag.id, x, y);
    else {
      panX = x;
      panY = y;
      invalidate();
    }
  }, options);

  canvas.addEventListener("lostpointercapture", event => {
    if (drag?.pointer === event.pointerId) drag = null;
  }, options);
  canvas.addEventListener("wheel", event => {
    event.preventDefault();
    if (!drag) setZoom(zoom * Math.exp(-event.deltaY * .001));
  }, { ...options, passive: false });

  function pause() {
    cancelAnimationFrame(frame);
    frame = drag = null;
  }
  document.addEventListener("visibilitychange", () => document.hidden ? pause() : invalidate(), options);
  const observer = new ResizeObserver(invalidate);
  observer.observe(canvas);
  const unsubscribe = store.subscribe(invalidate);
  invalidate();
  return {
    getView, invalidate,
    zoomBy(factor) { setZoom(zoom * factor); },
    fit() {
      panX = panY = 0;
      setZoom(1);
    },
    destroy() {
      pause();
      observer.disconnect();
      unsubscribe();
      events.abort();
    }
  };
}

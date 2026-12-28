const SEED_SPECIMEN_DEFS = [
  {
    id: "spec-poppy",
    name: "Crimson Poppy Petal",
    species: "Poppy",
    shape: "poppy",
    widthMm: 42,
    heightMm: 48,
    colors: ["#611622", "#b92b3b", "#de5a4b", "#f08968"]
  },
  {
    id: "spec-cosmos",
    name: "Saffron Cosmos Petal",
    species: "Cosmos",
    shape: "cosmos",
    widthMm: 28,
    heightMm: 36,
    colors: ["#b05818", "#e08e2c", "#f3c15c"]
  },
  {
    id: "spec-pansy",
    name: "Velvet Violet Pansy",
    species: "Pansy",
    shape: "pansy",
    widthMm: 36,
    heightMm: 34,
    colors: ["#351c52", "#5d3b8a", "#8e6cc2", "#c8b3e8"]
  },
  {
    id: "spec-delph",
    name: "Blush Delphinium",
    species: "Delphinium",
    shape: "delphinium",
    widthMm: 22,
    heightMm: 30,
    colors: ["#734966", "#ba7ea2", "#e2b8cf", "#f0d9e6"]
  },
  {
    id: "spec-lavender",
    name: "Dried Lavender Spike",
    species: "Lavender",
    shape: "lavender",
    widthMm: 14,
    heightMm: 56,
    colors: ["#3c2b56", "#68528e", "#9d8bc2"]
  },
  {
    id: "spec-fern",
    name: "Pressed Fern Frond",
    species: "Fern Frond",
    shape: "fern",
    widthMm: 22,
    heightMm: 54,
    colors: ["#354d38", "#507352", "#7da174"]
  }
];

const BUTTERFLY_SCENE_LAYOUT = [
  { specId: "spec-fern", dx: -14, dy: -42, angle: -26, flipX: true, name: "Left Antenna Frond" },
  { specId: "spec-fern", dx: 14, dy: -42, angle: 26, flipX: false, name: "Right Antenna Frond" },
  { specId: "spec-pansy", dx: -22, dy: 22, angle: -138, flipX: true, name: "Lower Left Wing" },
  { specId: "spec-pansy", dx: 22, dy: 22, angle: 138, flipX: false, name: "Lower Right Wing" },
  { specId: "spec-poppy", dx: -28, dy: -14, angle: -56, flipX: true, name: "Upper Left Wing" },
  { specId: "spec-poppy", dx: 28, dy: -14, angle: 56, flipX: false, name: "Upper Right Wing" },
  { specId: "spec-cosmos", dx: -26, dy: -12, angle: -62, flipX: true, name: "Left Gold Accent" },
  { specId: "spec-cosmos", dx: 26, dy: -12, angle: 62, flipX: false, name: "Right Gold Accent" },
  { specId: "spec-delph", dx: -16, dy: 18, angle: -146, flipX: true, name: "Lower Left Inner" },
  { specId: "spec-delph", dx: 16, dy: 18, angle: 146, flipX: false, name: "Lower Right Inner" },
  { specId: "spec-lavender", dx: 0, dy: 2, angle: 0, flipX: false, name: "Butterfly Body" }
];

function drawOrganicPetal(ctx, rx, ry, colors, ruffle, veinCount) {
  ctx.beginPath();
  ctx.moveTo(0, ry * 0.88);
  ctx.bezierCurveTo(-rx * 0.92, ry * 0.55, -rx * 1.08, -ry * 0.35, -rx * 0.42, -ry * 0.88);
  ctx.bezierCurveTo(-rx * 0.12, -ry * (0.98 - ruffle * 0.25), rx * 0.16, -ry * (0.98 + ruffle * 0.15), rx * 0.46, -ry * 0.86);
  ctx.bezierCurveTo(rx * 1.06, -ry * 0.30, rx * 0.88, ry * 0.56, 0, ry * 0.88);
  ctx.closePath();

  const grad = ctx.createRadialGradient(0, ry * 0.48, ry * 0.06, 0, -ry * 0.1, ry * 1.25);
  grad.addColorStop(0, colors[0]);
  grad.addColorStop(0.45, colors[1]);
  grad.addColorStop(0.88, colors[2]);
  grad.addColorStop(1, colors[3] || colors[2]);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.save();
  ctx.clip();

  const sheen = ctx.createLinearGradient(-rx, -ry, rx, ry);
  sheen.addColorStop(0, "rgba(255,255,255,0.16)");
  sheen.addColorStop(0.5, "rgba(255,255,255,0.02)");
  sheen.addColorStop(1, "rgba(0,0,0,0.18)");
  ctx.fillStyle = sheen;
  ctx.fillRect(-rx * 1.2, -ry * 1.2, rx * 2.4, ry * 2.4);

  ctx.strokeStyle = "rgba(255, 248, 238, 0.18)";
  ctx.lineWidth = 1.1;
  for (let i = -veinCount; i <= veinCount; i++) {
    const t = i / veinCount;
    ctx.beginPath();
    ctx.moveTo(0, ry * 0.86);
    ctx.quadraticCurveTo(
      t * rx * 0.65,
      ry * 0.05,
      t * rx * 0.96,
      -ry * (0.86 - Math.abs(t) * 0.28)
    );
    ctx.stroke();
  }

  const baseGrad = ctx.createRadialGradient(0, ry * 0.78, 2, 0, ry * 0.65, ry * 0.52);
  baseGrad.addColorStop(0, "rgba(22, 10, 18, 0.55)");
  baseGrad.addColorStop(1, "rgba(22, 10, 18, 0)");
  ctx.fillStyle = baseGrad;
  ctx.fillRect(-rx, -ry, rx * 2, ry * 2);

  ctx.restore();
}

function drawPansyPetal(ctx, rx, ry, colors) {
  ctx.beginPath();
  ctx.moveTo(0, ry * 0.84);
  ctx.bezierCurveTo(-rx * 0.72, ry * 0.62, -rx * 1.05, -ry * 0.15, -rx * 0.58, -ry * 0.78);
  ctx.bezierCurveTo(-rx * 0.16, -ry * 1.02, rx * 0.16, -ry * 1.02, rx * 0.58, -ry * 0.78);
  ctx.bezierCurveTo(rx * 1.05, -ry * 0.15, rx * 0.72, ry * 0.62, 0, ry * 0.84);
  ctx.closePath();

  const grad = ctx.createRadialGradient(0, ry * 0.35, 6, 0, -ry * 0.1, ry * 1.2);
  grad.addColorStop(0, colors[0]);
  grad.addColorStop(0.42, colors[1]);
  grad.addColorStop(0.82, colors[2]);
  grad.addColorStop(1, colors[3] || colors[2]);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.save();
  ctx.clip();

  const blotch = ctx.createRadialGradient(0, ry * 0.42, 4, 0, ry * 0.28, ry * 0.56);
  blotch.addColorStop(0, "rgba(26, 12, 46, 0.82)");
  blotch.addColorStop(0.62, "rgba(44, 20, 74, 0.42)");
  blotch.addColorStop(1, "rgba(44, 20, 74, 0)");
  ctx.fillStyle = blotch;
  ctx.fillRect(-rx, -ry, rx * 2, ry * 2);

  ctx.strokeStyle = "rgba(250, 232, 178, 0.28)";
  ctx.lineWidth = 1.2;
  for (let i = -7; i <= 7; i++) {
    const t = i / 7;
    ctx.beginPath();
    ctx.moveTo(0, ry * 0.72);
    ctx.quadraticCurveTo(t * rx * 0.35, ry * 0.2, t * rx * 0.72, -ry * 0.35);
    ctx.stroke();
  }
  ctx.restore();
}

function drawCosmosPetal(ctx, rx, ry, colors) {
  ctx.beginPath();
  ctx.moveTo(0, ry * 0.90);
  ctx.bezierCurveTo(-rx * 0.45, ry * 0.35, -rx * 0.95, -ry * 0.35, -rx * 0.62, -ry * 0.82);
  ctx.quadraticCurveTo(-rx * 0.32, -ry * 0.95, -rx * 0.14, -ry * 0.84);
  ctx.quadraticCurveTo(0, -ry * 0.98, rx * 0.14, -ry * 0.84);
  ctx.quadraticCurveTo(rx * 0.32, -ry * 0.95, rx * 0.62, -ry * 0.82);
  ctx.bezierCurveTo(rx * 0.95, -ry * 0.35, rx * 0.45, ry * 0.35, 0, ry * 0.90);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, ry * 0.9, 0, -ry * 0.92);
  grad.addColorStop(0, colors[0]);
  grad.addColorStop(0.45, colors[1]);
  grad.addColorStop(1, colors[2]);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.save();
  ctx.clip();
  ctx.strokeStyle = "rgba(255, 250, 230, 0.22)";
  ctx.lineWidth = 1.1;
  for (let i = -5; i <= 5; i++) {
    const t = i / 5;
    ctx.beginPath();
    ctx.moveTo(t * rx * 0.08, ry * 0.88);
    ctx.lineTo(t * rx * 0.62, -ry * 0.85);
    ctx.stroke();
  }
  ctx.restore();
}

function drawFernFrond(ctx, rx, ry, colors) {
  ctx.strokeStyle = colors[0];
  ctx.lineWidth = 2.4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-rx * 0.12, ry * 0.92);
  ctx.quadraticCurveTo(rx * 0.08, 0, rx * 0.18, -ry * 0.90);
  ctx.stroke();

  const pairs = 11;
  for (let i = 0; i < pairs; i++) {
    const t = i / (pairs - 1);
    const y = ry * (0.76 - t * 1.54);
    const stemX = -rx * 0.12 * (1 - t) * (1 - t) + rx * 0.16 * (1 - t) * t + rx * 0.18 * t * t;
    const len = rx * (0.92 * Math.sin(Math.pow(1 - t, 0.72) * Math.PI * 0.85) + 0.18);
    const leafW = Math.max(3.5, 9.5 * (1 - t * 0.55));

    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(stemX, y);
      ctx.rotate(dir * (0.48 - t * 0.18));
      const g = ctx.createLinearGradient(0, 0, dir * len, 0);
      g.addColorStop(0, colors[0]);
      g.addColorStop(0.6, colors[1]);
      g.addColorStop(1, colors[2]);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(dir * len * 0.45, -leafW, dir * len, -leafW * 0.15);
      ctx.quadraticCurveTo(dir * len * 0.52, leafW * 0.72, 0, 0);
      ctx.fill();
      ctx.restore();
    }
  }
}

function drawLavenderSpike(ctx, rx, ry, colors) {
  ctx.strokeStyle = "#4d5948";
  ctx.lineWidth = 3.2;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, ry * 0.94);
  ctx.lineTo(0, -ry * 0.84);
  ctx.stroke();

  const clusters = 13;
  for (let i = 0; i < clusters; i++) {
    const t = i / (clusters - 1);
    const y = ry * (0.58 - t * 1.42);
    const spread = rx * (0.55 * Math.sin(t * Math.PI * 0.88 + 0.25) + 0.18);
    for (let side = -1; side <= 1; side += 2) {
      ctx.save();
      ctx.translate(side * spread * 0.35, y);
      ctx.rotate(side * 0.28);
      const g = ctx.createLinearGradient(0, 8, 0, -14);
      g.addColorStop(0, colors[0]);
      g.addColorStop(0.6, colors[1]);
      g.addColorStop(1, colors[2]);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(0, 0, spread * 0.44, 10.5 * (1 - t * 0.22), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

export function createPetalCanvas(spec, createCanvas) {
  const factory = createCanvas || (typeof document !== "undefined" ? () => document.createElement("canvas") : null);
  if (!factory) return null;

  const w = spec.pxW || 240;
  const h = spec.pxH || 280;
  const canvas = factory(w, h);
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  const colors = spec.colors || ["#611622", "#b92b3b", "#de5a4b", "#f08968"];

  ctx.save();
  ctx.translate(w / 2, h / 2);

  if (spec.shape === "poppy") {
    drawOrganicPetal(ctx, w * 0.44, h * 0.45, colors, 0.24, 16);
  } else if (spec.shape === "pansy") {
    drawPansyPetal(ctx, w * 0.44, h * 0.44, colors);
  } else if (spec.shape === "cosmos") {
    drawCosmosPetal(ctx, w * 0.40, h * 0.46, colors);
  } else if (spec.shape === "delphinium") {
    drawOrganicPetal(ctx, w * 0.36, h * 0.45, colors, 0.14, 10);
  } else if (spec.shape === "fern") {
    drawFernFrond(ctx, w * 0.42, h * 0.46, colors);
  } else if (spec.shape === "lavender") {
    drawLavenderSpike(ctx, w * 0.32, h * 0.46, colors);
  } else {
    drawOrganicPetal(ctx, w * 0.42, h * 0.44, colors, 0.2, 12);
  }

  ctx.restore();
  return canvas;
}

export function drawThumb(canvasEl, srcCanvas) {
  if (!canvasEl) return;
  const ctx = canvasEl.getContext("2d");
  ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
  if (!srcCanvas || !srcCanvas.width || !srcCanvas.height) return;
  const pad = 4;
  const scale = Math.min(
    (canvasEl.width - pad * 2) / srcCanvas.width,
    (canvasEl.height - pad * 2) / srcCanvas.height
  );
  const dw = srcCanvas.width * scale;
  const dh = srcCanvas.height * scale;
  ctx.drawImage(srcCanvas, (canvasEl.width - dw) / 2, (canvasEl.height - dh) / 2, dw, dh);
}

export function createSeedData({
  withCanvas = typeof document !== "undefined",
  createCanvas
} = {}) {
  const specimens = SEED_SPECIMEN_DEFS.map((def) => {
    const spec = { ...def, colors: [...def.colors] };
    if (withCanvas) {
      spec.canvas = createPetalCanvas(spec, createCanvas);
    }
    return spec;
  });

  const byId = new Map(specimens.map((s) => [s.id, s]));
  const cx = 74;
  const cy = 102;
  let nextId = 1;

  const layers = BUTTERFLY_SCENE_LAYOUT.map((item) => {
    const spec = byId.get(item.specId);
    const layer = {
      id: `layer-${nextId++}`,
      specId: spec.id,
      name: item.name,
      species: spec.species,
      widthMm: spec.widthMm,
      heightMm: spec.heightMm,
      xMm: cx + item.dx,
      yMm: cy + item.dy,
      angle: item.angle,
      flipX: item.flipX,
      visible: true
    };
    if (withCanvas && spec.canvas) {
      layer.canvas = spec.canvas;
    }
    return layer;
  });

  return {
    sheetId: "a5",
    matTone: "obsidian",
    showGrid: true,
    specimens,
    layers,
    selectedId: layers[layers.length - 1].id,
    nextId
  };
}

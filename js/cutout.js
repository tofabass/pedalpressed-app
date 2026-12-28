export const DEFAULT_TOLERANCE = 28;

const COLOR_WEIGHT = 2.5; // A hue shift is stronger evidence of petal than a brightness shift.
const EST_RATE = 0.05; // How fast the local backdrop estimate follows shading.
const BAND = 3; // Edge pixels re-matted on the flower side of the cut.
const CORE_DIST = 2; // Pixels deeper than this count as pure flower color.
const MIN_GAP_PX = 24;
const MIN_CONTRAST = 40; // Below this, flower and backdrop are too alike to solve for alpha.

function borderPixels(data, width, height, bottom) {
  const margin = Math.min(4, Math.floor(Math.min(width, height) / 8));
  const step = Math.max(1, Math.min(4, Math.floor(Math.min(width, height) / 4)));
  const out = [];
  const add = (x, y) => {
    const i = (y * width + x) * 4;
    if (data[i + 3] > 127) out.push([data[i], data[i + 1], data[i + 2]]);
  };
  for (let x = 0; x < width; x += step) add(x, margin);
  for (let y = 0; y < bottom; y += step) {
    add(margin, y);
    add(width - 1 - margin, y);
  }
  return out;
}

function medianColor(pixels) {
  return [0, 1, 2].map((c) => pixels.map((p) => p[c]).sort((a, b) => a - b)[pixels.length >> 1]);
}

// background: "auto", "white", "black", or an exact [r, g, b].
// Photographed white paper is rarely 255, so the presets find the real paper color.
function resolveBackground(background, data, width, height, bottom) {
  if (Array.isArray(background)) return background;
  let pixels = borderPixels(data, width, height, bottom);
  if (!pixels.length) return background === "black" ? [0, 0, 0] : [255, 255, 255];
  if (background === "white" || background === "black") {
    pixels.sort((a, b) => (a[0] + a[1] + a[2]) - (b[0] + b[1] + b[2]));
    const half = Math.ceil(pixels.length / 2);
    pixels = background === "white" ? pixels.slice(-half) : pixels.slice(0, half);
  }
  return medianColor(pixels);
}

function findRulerCut(p1, p2, height) {
  if (!p1 || !p2) return height;
  const minPinY = Math.min(p1.y, p2.y);
  if (minPinY <= 0.62 || Math.abs(p1.y - p2.y) >= 0.14) return height;
  return Math.max(Math.floor(height * 0.62), Math.floor(minPinY * height - 18));
}

// Splits a color difference into shading (along the backdrop's own hue) and color shift.
function makeMeter(bg) {
  const len = Math.hypot(...bg);
  const axis = len > 150 ? bg.map((v) => v / len) : [0.57735, 0.57735, 0.57735];
  return (r, g, b, br, bgG, bb) => {
    const dr = r - br;
    const dg = g - bgG;
    const db = b - bb;
    const shade = dr * axis[0] + dg * axis[1] + db * axis[2];
    const color2 = Math.max(0, dr * dr + dg * dg + db * db - shade * shade);
    return { shade: Math.abs(shade), color2, d2: shade * shade + COLOR_WEIGHT * color2 };
  };
}

function floodBackground(data, width, bottom, bg, tolerance, clearGaps) {
  const total = width * bottom;
  const brightness = Math.hypot(...bg);
  // Dark stems sit very close to a black backdrop, so be stricter there.
  const limit = tolerance * (brightness > 150 ? 1.6733 : 1.1);
  const shadeMax = Math.max(limit * 3, brightness * 0.42);
  const limit2 = limit * limit;
  const local2 = limit2 * 0.36;
  const color2Max = limit2 * 0.25;
  const measure = makeMeter(bg);
  const isBg = new Uint8Array(total);
  const est = new Float32Array(total * 3);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const globalD2 = (p) => {
    const i = p * 4;
    if (data[i + 3] < 10) return 0;
    return measure(data[i], data[i + 1], data[i + 2], bg[0], bg[1], bg[2]).d2;
  };
  const accept = (p, r, g, b, rate) => {
    const i = p * 4;
    const k = data[i + 3] < 10 ? 0 : rate;
    est[p * 3] = r + (data[i] - r) * k;
    est[p * 3 + 1] = g + (data[i + 1] - g) * k;
    est[p * 3 + 2] = b + (data[i + 2] - b) * k;
    isBg[p] = 1;
    queue[tail++] = p;
  };
  const seed = (p) => {
    if (!isBg[p] && globalD2(p) <= limit2) accept(p, bg[0], bg[1], bg[2], 0.5);
  };
  const spread = (p, from) => {
    if (isBg[p]) return;
    const r = est[from * 3];
    const g = est[from * 3 + 1];
    const b = est[from * 3 + 2];
    let ok = globalD2(p) <= limit2;
    if (!ok) {
      // Follow gentle shading and vignettes, but stop at a real edge or a change of hue.
      const i = p * 4;
      const far = measure(data[i], data[i + 1], data[i + 2], bg[0], bg[1], bg[2]);
      ok = far.shade <= shadeMax && far.color2 <= color2Max &&
        measure(data[i], data[i + 1], data[i + 2], r, g, b).d2 <= local2;
    }
    if (ok) accept(p, r, g, b, EST_RATE);
  };
  const drain = () => {
    while (head < tail) {
      const p = queue[head++];
      const x = p % width;
      if (x > 0) spread(p - 1, p);
      if (x < width - 1) spread(p + 1, p);
      if (p >= width) spread(p - width, p);
      if (p + width < total) spread(p + width, p);
    }
  };

  for (let x = 0; x < width; x++) {
    seed(x);
    seed(total - width + x);
  }
  for (let p = 0; p < total; p += width) {
    seed(p);
    seed(p + width - 1);
  }
  drain();

  if (clearGaps) {
    const gap = new Uint8Array(total);
    for (let p = 0; p < total; p++) gap[p] = !isBg[p] && globalD2(p) <= local2 ? 1 : 0;
    for (const region of connectedRegions(gap, width)) {
      if (region.length >= MIN_GAP_PX) region.forEach(seed);
    }
    drain();
  }
  return { isBg, est };
}

function connectedRegions(mask, width) {
  const todo = mask.slice();
  const queue = new Int32Array(mask.length);
  const regions = [];
  for (let start = 0; start < todo.length; start++) {
    if (!todo[start]) continue;
    let head = 0;
    let tail = 0;
    const add = (p) => {
      if (todo[p]) {
        todo[p] = 0;
        queue[tail++] = p;
      }
    };
    add(start);
    while (head < tail) {
      const p = queue[head++];
      const x = p % width;
      if (x > 0) add(p - 1);
      if (x < width - 1) add(p + 1);
      if (p >= width) add(p - width);
      if (p + width < todo.length) add(p + width);
    }
    regions.push(queue.slice(0, tail));
  }
  return regions;
}

// Dust would leave dots behind and also stretch the measured millimeter size.
function dropSpecks(isBg, est, bg, width) {
  const regions = connectedRegions(isBg.map((v) => 1 - v), width);
  const largest = regions.reduce((max, r) => Math.max(max, r.length), 0);
  const minSize = Math.max(6, largest * 0.002);
  for (const region of regions) {
    if (region.length >= minSize) continue;
    for (const p of region) {
      isBg[p] = 1;
      est.set(bg, p * 3);
    }
  }
}

// Distance from the backdrop into the flower, remembering the nearest backdrop pixel.
function edgeBand(isBg, width) {
  const total = isBg.length;
  const dist = new Uint8Array(total).fill(255);
  const nearest = new Int32Array(total);
  const queue = new Int32Array(total);
  let tail = 0;
  for (let p = 0; p < total; p++) {
    if (!isBg[p]) continue;
    dist[p] = 0;
    nearest[p] = p;
    queue[tail++] = p;
  }
  for (let head = 0; head < tail; head++) {
    const p = queue[head];
    if (dist[p] >= BAND) continue;
    const x = p % width;
    const visit = (n) => {
      if (dist[n] !== 255) return;
      dist[n] = dist[p] + 1;
      nearest[n] = nearest[p];
      queue[tail++] = n;
    };
    if (x > 0) visit(p - 1);
    if (x < width - 1) visit(p + 1);
    if (p >= width) visit(p - width);
    if (p + width < total) visit(p + width);
  }
  return { dist, nearest };
}

// Average nearby pure flower color; thin stems have none, so use their most distinct pixel.
function flowerColorNear(src, dist, width, p, br, bgG, bb) {
  const height = dist.length / width;
  const px = p % width;
  const py = (p - px) / width;
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  let best = -1;
  let bestD = 0;
  for (let y = Math.max(0, py - BAND); y <= Math.min(height - 1, py + BAND); y++) {
    for (let x = Math.max(0, px - BAND); x <= Math.min(width - 1, px + BAND); x++) {
      const n = y * width + x;
      if (dist[n] === 0) continue;
      const i = n * 4;
      if (dist[n] > CORE_DIST) {
        r += src[i];
        g += src[i + 1];
        b += src[i + 2];
        count++;
      } else if (!count) {
        const d = (src[i] - br) ** 2 + (src[i + 1] - bgG) ** 2 + (src[i + 2] - bb) ** 2;
        if (d > bestD) {
          bestD = d;
          best = i;
        }
      }
    }
  }
  if (count) return [r / count, g / count, b / count];
  return best < 0 ? null : [src[best], src[best + 1], src[best + 2]];
}

// Solves pixel = flower * a + backdrop * (1 - a) along the edge, then removes the
// backdrop's share of the color so no white or black rim is left behind.
function matteEdges(src, out, isBg, est, width) {
  const { dist, nearest } = edgeBand(isBg, width);
  const total = isBg.length;
  const touchesFlower = (p) => {
    const x = p % width;
    return (x > 0 && !isBg[p - 1]) || (x < width - 1 && !isBg[p + 1]) ||
      (p >= width && !isBg[p - width]) || (p + width < total && !isBg[p + width]);
  };
  for (let p = 0; p < total; p++) {
    const i = p * 4;
    if (isBg[p]) {
      out[i + 3] = 0;
      if (src[i + 3] < 10 || !touchesFlower(p)) continue;
    } else if (dist[p] > CORE_DIST) {
      continue;
    }
    const e = nearest[p] * 3;
    const back = [est[e], est[e + 1], est[e + 2]];
    const flower = flowerColorNear(src, dist, width, p, ...back);
    if (!flower) continue;
    let dot = 0;
    let len2 = 0;
    for (let c = 0; c < 3; c++) {
      const span = flower[c] - back[c];
      dot += (src[i + c] - back[c]) * span;
      len2 += span * span;
    }
    if (len2 < MIN_CONTRAST * MIN_CONTRAST) continue;
    const a = Math.max(0, Math.min(1, dot / len2));
    // Trim the faint end so paper grain and contact shadows do not leave a haze.
    out[i + 3] = Math.round(src[i + 3] * Math.max(0, Math.min(1, (a - 0.12) / 0.78)));
    for (let c = 0; c < 3; c++) {
      out[i + c] = a < 0.3 ? flower[c] : (src[i + c] - (1 - a) * back[c]) / a;
    }
  }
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
  const rulerCutY = findRulerCut(options.p1, options.p2, height);
  const bgColor = resolveBackground(options.background || "auto", rgba, width, height, rulerCutY);

  const { isBg, est } = floodBackground(rgba, width, rulerCutY, bgColor, tolerance, !!options.clearGaps);
  dropSpecks(isBg, est, bgColor, width);

  const data = new Uint8ClampedArray(rgba);
  matteEdges(rgba, data, isBg, est, width);
  data.fill(0, rulerCutY * width * 4);

  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < rulerCutY; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] <= 28) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX <= minX + 4 || maxY <= minY + 4) {
    return { data, bounds: null, empty: true, rulerCutY, bgColor };
  }
  const x = Math.max(0, minX - pad);
  const y = Math.max(0, minY - pad);
  const bounds = {
    x,
    y,
    width: Math.min(width - x, maxX - minX + 1 + pad * 2),
    height: Math.min(height - y, maxY - minY + 1 + pad * 2)
  };
  return { data, bounds, empty: false, rulerCutY, bgColor };
}

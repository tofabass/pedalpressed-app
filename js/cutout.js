// Background removal for flowers on plain paper.
//
// 1. Model the paper's color and lighting (cutout-paper.js).
// 2. Score each pixel: a color shift, a hard edge or a thin dark line means flower;
//    a smooth, colorless darkening means shadow.
// 3. Let "flower" and "paper" grow from the obvious pixels into the doubtful ones. Crossing
//    a sharp edge is expensive and a soft shadow ramp is cheap, so they meet at the petal.
//    Unlike graph cuts (GrabCut), this has no bias toward trimming thin stems.
// 4. Soften the outline and take the paper's color out of it (cutout-matte.js).

import { modelPaper, paperRow } from "./cutout-paper.js";
import { matteEdges, shiftEdge } from "./cutout-matte.js";

export const DEFAULT_STRENGTH = 50;
export const DEFAULT_SHADOWS = 50;

// Brush map values. Areas marked EDGE are decided again around the brushed middle.
export const BRUSH = Object.freeze({ NONE: 0, KEEP: 1, ERASE: 2, EDGE: 3 });

const UNKNOWN = 0;
const PAPER = 1;
const FLOWER = 2;
const MAX_STEP = 1000;
const BUCKETS = 1024;
const MIN_GAP_PX = 12;

// 3x3 weighted average; steadies the signal without moving edges.
function soften(src, width, height) {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < height; y++) {
    const o = y * width;
    for (let x = 0; x < width; x++) {
      const l = src[o + (x ? x - 1 : 0)];
      const r = src[o + (x < width - 1 ? x + 1 : x)];
      tmp[o + x] = (l + 2 * src[o + x] + r) * 0.25;
    }
  }
  for (let y = 0; y < height; y++) {
    const o = y * width;
    const up = y ? o - width : o;
    const down = y < height - 1 ? o + width : o;
    for (let x = 0; x < width; x++) out[o + x] = (tmp[up + x] + 2 * tmp[o + x] + tmp[down + x]) * 0.25;
  }
  return out;
}

// Sliding max (sign 1) or min (sign -1) over a (2r+1) square.
function extreme(src, width, height, r, sign) {
  const pass = (input, count, length, stride, lineStride) => {
    const out = new Float32Array(input.length);
    const deque = new Int32Array(length + r);
    for (let line = 0; line < count; line++) {
      const o = line * lineStride;
      let head = 0;
      let tail = 0;
      for (let i = 0; i < length + r; i++) {
        if (i < length) {
          const v = input[o + i * stride] * sign;
          while (tail > head && input[o + deque[tail - 1] * stride] * sign <= v) tail--;
          deque[tail++] = i;
        }
        const at = i - r;
        if (at < 0) continue;
        while (deque[head] < at - r) head++;
        out[o + at * stride] = input[o + deque[head] * stride];
      }
    }
    return out;
  };
  return pass(pass(src, height, width, 1, width), width, height, width, 1);
}

// The slow part, done once per photo. Sliders and brushes only re-run solveCutout.
export function analyzePhoto(rgba, width, height, { background = "auto" } = {}) {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new Error("Width and height must be positive integers");
  }
  if (!rgba || rgba.length < width * height * 4) {
    throw new Error("RGBA buffer is too small for the given dimensions");
  }
  const total = width * height;
  const paper = modelPaper(rgba, width, height, background);
  const { toLog, noise, isDark } = paper;
  const shadeRaw = new Float32Array(total);
  const warmRaw = new Float32Array(total);
  const blueRaw = new Float32Array(total);
  const row = new Float32Array(width * 3);
  for (let y = 0; y < height; y++) {
    paperRow(paper, y, width, height, row);
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (rgba[p * 4 + 3] < 10) continue;
      const r = toLog[rgba[p * 4]] - row[x * 3];
      const g = toLog[rgba[p * 4 + 1]] - row[x * 3 + 1];
      const b = toLog[rgba[p * 4 + 2]] - row[x * 3 + 2];
      shadeRaw[p] = (r + g + b) / 3;
      warmRaw[p] = r - g;
      blueRaw[p] = b - (r + g) / 2;
    }
  }
  const shade = soften(shadeRaw, width, height);
  const warm = soften(warmRaw, width, height);
  const blue = soften(blueRaw, width, height);

  // Fill in narrow dark lines, then see what got filled: stems, hairs and fern tips.
  const r = Math.max(2, Math.min(7, Math.round(Math.max(width, height) / 220)));
  const filled = extreme(extreme(shadeRaw, width, height, r, 1), width, height, r, -1);

  const colorUnit = Math.max(isDark ? 0.09 : 0.045, noise.color * 4.5);
  const lineUnit = Math.max(0.12, noise.shade * 6);
  const brightUnit = Math.max(isDark ? 0.12 : 0.055, noise.shade * 5);
  const slope = new Float32Array(total);
  // In both of these, 1 means "probably flower" at the default strength.
  const tint = new Float32Array(total); // Color or brightness that no shadow could cause.
  const line = new Float32Array(total); // Narrow, sharp and dark: a stem, or a crisp shadow.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const dx = shade[x < width - 1 ? p + 1 : p] - shade[x ? p - 1 : p];
      const dy = shade[y < height - 1 ? p + width : p] - shade[y ? p - width : p];
      slope[p] = Math.hypot(dx, dy) * 0.5;
    }
  }
  const sharp = extreme(slope, width, height, 2, 1);
  for (let p = 0; p < total; p++) {
    const dark = Math.max(0, -shade[p]);
    // Shadows on paper are lit by blue sky or white walls, so they lean slightly cool.
    // Dried plants lean warm, so a warm shift counts for more once a pixel is dark.
    const cool = isDark ? 0 : dark * 0.22;
    const b = blue[p] > 0 ? Math.max(0, blue[p] - cool) : blue[p] * (isDark ? 1 : 1 + Math.min(0.6, dark * 2));
    const w = warm[p] < 0 ? Math.min(0, warm[p] + cool * 0.5) : warm[p];
    const bright = isDark ? shade[p] / brightUnit : Math.max(0, shade[p]) / brightUnit;
    tint[p] = Math.hypot(w / colorUnit, b / colorUnit, Math.max(0, bright));
    const warmth = isDark ? 1 : Math.max(0.35, Math.min(1, 0.35 - blue[p] * 25));
    line[p] = Math.max(0, Math.min((filled[p] - shadeRaw[p]) / lineUnit, sharp[p] / 0.045)) * warmth;
  }
  const photo = { rgba, width, height, paper, shade, warm, blue, tint, line, slope, cast: null };
  // Found once at default settings, so moving a slider can never turn a stem into a shadow.
  if (!isDark) photo.cast = findCastShadows(photo);
  return photo;
}

function looksLikePaper({ rgba, paper, shade, tint, line, slope }, p, ease) {
  if (rgba[p * 4 + 3] < 10) return true;
  const slack = Math.max(0.045, paper.noise.shade * 3.5) * Math.min(1.5, Math.sqrt(ease));
  return Math.max(tint[p], line[p]) < 0.5 * ease && Math.abs(shade[p]) < slack && slope[p] < 0.02;
}

// Sum over a (2r+1) square.
function boxSum(src, width, height, r) {
  const sums = new Int32Array((width + 1) * (height + 1));
  const w1 = width + 1;
  for (let y = 0; y < height; y++) {
    let run = 0;
    for (let x = 0; x < width; x++) {
      run += src[y * width + x];
      sums[(y + 1) * w1 + x + 1] = sums[y * w1 + x + 1] + run;
    }
  }
  return (x, y) => {
    const x0 = Math.max(0, x - r);
    const x1 = Math.min(width, x + r + 1);
    const y0 = Math.max(0, y - r) * w1;
    const y1 = Math.min(height, y + r + 1) * w1;
    return sums[y1 + x1] - sums[y0 + x1] - sums[y1 + x0] + sums[y0 + x0];
  };
}

// A cast shadow lies between flower and paper, so it touches both along its length.
// A gray stem or petal touches flower only where it joins on. That tells them apart even
// when the shadow is crisp. Returns 1 where a doubtful dark pixel is really a cast shadow.
function findCastShadows(photo) {
  const { tint, line, shade, blue, width, height } = photo;
  const total = tint.length;
  const isPaper = new Uint8Array(total);
  // Judged by color alone: right beside a crisp shadow, even bare paper has a steep slope.
  for (let p = 0; p < total; p++) isPaper[p] = tint[p] < 0.5 && Math.abs(shade[p]) < 0.04 ? 1 : 0;
  const doubtful = new Uint8Array(total);
  const onFlower = new Uint8Array(total);
  const onPaper = new Uint8Array(total);
  for (let p = 0; p < total; p++) {
    if (isPaper[p] || tint[p] >= 1.1 || shade[p] > -0.04) continue;
    // Shadows never lean warm the way a dried stem does.
    if (blue[p] < -0.02 && line[p] > 1.2) continue;
    doubtful[p] = 1;
    const x = p % width;
    for (const n of [x ? p - 1 : p, x < width - 1 ? p + 1 : p, p >= width ? p - width : p, p + width < total ? p + width : p]) {
      if (isPaper[n]) onPaper[p] = 1;
      else if (tint[n] >= 1.1) onFlower[p] = 1;
    }
  }
  const r = Math.max(12, Math.round(Math.max(width, height) / 55));
  const flowerContact = boxSum(onFlower, width, height, r);
  const paperContact = boxSum(onPaper, width, height, r);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (!doubtful[p]) continue;
      const f = flowerContact(x, y);
      doubtful[p] = f > 3 && f > 0.25 * (f + paperContact(x, y)) ? 1 : 0;
    }
  }
  return doubtful;
}

function seedLabels(photo, { ease, shadowLimit, clearGaps, brush }) {
  const { width, height, shade, tint, line, cast } = photo;
  const total = width * height;
  const label = new Uint8Array(total);
  for (let p = 0; p < total; p++) {
    if (looksLikePaper(photo, p, ease)) label[p] = PAPER;
    else if (-shade[p] >= shadowLimit || tint[p] >= 1.5 * ease) label[p] = FLOWER;
    else if (line[p] >= 1.5 * ease && !(cast && cast[p])) label[p] = FLOWER;
  }

  // Paper-colored spots inside the flower are highlights unless they truly match the paper.
  const paperMask = label.map((v) => (v === PAPER ? 1 : 0));
  const bigEnough = total * 0.04;
  for (const region of connectedRegions(paperMask, width)) {
    if (region.touchesBorder || region.pixels.length > bigEnough) continue;
    if (clearGaps && isTrueGap(photo, region.pixels)) continue;
    for (const p of region.pixels) label[p] = UNKNOWN;
  }

  if (brush) {
    for (let p = 0; p < total; p++) {
      if (brush[p] === BRUSH.KEEP) label[p] = FLOWER;
      else if (brush[p] === BRUSH.ERASE) label[p] = PAPER;
      else if (brush[p] === BRUSH.EDGE) label[p] = UNKNOWN;
    }
  }
  return label;
}

function isTrueGap({ shade, warm, blue, paper }, pixels) {
  if (pixels.length < MIN_GAP_PX) return false;
  let s = 0;
  let w = 0;
  let b = 0;
  let s2 = 0;
  for (const p of pixels) {
    s += shade[p];
    w += warm[p];
    b += blue[p];
    s2 += shade[p] * shade[p];
  }
  const n = pixels.length;
  const spread = Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2));
  return Math.abs(s / n) < 0.035 && Math.hypot(w / n, b / n) < Math.max(0.018, paper.noise.color) &&
    spread < Math.max(0.02, paper.noise.shade * 1.6);
}

// Grows both labels outward, cheapest step first (Dijkstra with a bucket queue).
function growLabels(photo, label, { ease, shadowLimit, shadowEase }) {
  const { width, shade, warm, blue, tint, line, cast } = photo;
  const total = label.length;
  const cost = new Int32Array(total).fill(0x7fffffff);
  const next = new Int32Array(total);
  const prev = new Int32Array(total);
  const heads = new Int32Array(BUCKETS).fill(-1);
  const done = new Uint8Array(total);
  const edgeUnit = 0.05 * Math.sqrt(ease);
  const paperReach = Math.round(520 * ease);
  let queued = 0;

  const push = (p, c) => {
    const b = c & (BUCKETS - 1);
    cost[p] = c;
    prev[p] = -1;
    next[p] = heads[b];
    if (heads[b] >= 0) prev[heads[b]] = p;
    heads[b] = p;
    queued++;
  };
  const pull = (p) => {
    if (prev[p] >= 0) next[prev[p]] = next[p];
    else heads[cost[p] & (BUCKETS - 1)] = next[p];
    if (next[p] >= 0) prev[next[p]] = prev[p];
    queued--;
  };
  const visit = (from, to) => {
    if (done[to]) return;
    const own = label[from];
    const edge = (Math.abs(shade[from] - shade[to]) +
      1.5 * (Math.abs(warm[from] - warm[to]) + Math.abs(blue[from] - blue[to]))) / edgeUnit;
    const inShadow = cast !== null && cast[to] === 1;
    const e = Math.min(2, Math.max(tint[to] / ease, inShadow ? 0 : line[to] / ease, -shade[to] / shadowLimit));
    // The fourth power is what separates a soft shadow ramp from a faint but real edge.
    let wall = 40 * edge ** 4;
    let against;
    if (own === PAPER) {
      against = 8 * e * e * e;
      if (inShadow) wall *= 0.02;
      else if (tint[to] < ease) wall /= shadowEase;
    } else {
      against = 7 * Math.max(0, 1.2 - e);
      // Veins and markings inside a petal are not walls.
      wall *= Math.max(0.03, Math.min(1, 1.6 - 1.2 * e));
    }
    const step = 1 + Math.min(MAX_STEP - 20, Math.round(against + wall));
    const c = cost[from] + step;
    if (c >= cost[to]) return;
    if (own === PAPER && c > paperReach) return;
    if (cost[to] !== 0x7fffffff) pull(to);
    label[to] = own;
    push(to, c);
  };
  const spread = (p) => {
    const x = p % width;
    if (x > 0) visit(p, p - 1);
    if (x < width - 1) visit(p, p + 1);
    if (p >= width) visit(p, p - width);
    if (p + width < total) visit(p, p + width);
  };

  for (let p = 0; p < total; p++) {
    if (label[p] === UNKNOWN) continue;
    cost[p] = 0;
    done[p] = 1;
  }
  for (let p = 0; p < total; p++) if (cost[p] === 0) spread(p);
  for (let level = 0; queued > 0; level++) {
    let p = heads[level & (BUCKETS - 1)];
    while (p >= 0) {
      pull(p);
      done[p] = 1;
      spread(p);
      p = heads[level & (BUCKETS - 1)];
    }
  }
  // Anything paper could not reach is walled off by real edges, so it is flower.
  return label.map((v) => (v === PAPER ? 0 : 1));
}

function connectedRegions(mask, width) {
  const todo = mask.slice();
  const total = mask.length;
  const queue = new Int32Array(total);
  const regions = [];
  for (let start = 0; start < total; start++) {
    if (!todo[start]) continue;
    let tail = 0;
    let borderPixels = 0;
    const add = (p) => {
      if (!todo[p]) return;
      todo[p] = 0;
      queue[tail++] = p;
    };
    add(start);
    for (let head = 0; head < tail; head++) {
      const p = queue[head];
      const x = p % width;
      if (x === 0 || x === width - 1 || p < width || p + width >= total) borderPixels++;
      if (x > 0) add(p - 1);
      if (x < width - 1) add(p + 1);
      if (p >= width) add(p - width);
      if (p + width < total) add(p + width);
    }
    regions.push({ pixels: queue.slice(0, tail), touchesBorder: borderPixels > 0, borderPixels });
  }
  return regions;
}

function findRulerCut(p1, p2, height) {
  if (!p1 || !p2) return height;
  const minPinY = Math.min(p1.y, p2.y);
  if (minPinY <= 0.62 || Math.abs(p1.y - p2.y) >= 0.14) return height;
  return Math.max(Math.floor(height * 0.62), Math.floor(minPinY * height - 18));
}

// Drops dust, the ruler, and table edges. Nothing the user brushed "keep" is ever dropped.
function dropClutter(isFlower, { width, height }, { p1, p2, brush }) {
  const rulerCutY = findRulerCut(p1, p2, height);
  const regions = connectedRegions(isFlower, width);
  const owner = new Int32Array(isFlower.length).fill(-1);
  regions.forEach((region, i) => {
    region.kept = brush ? region.pixels.some((p) => brush[p] === BRUSH.KEEP) : false;
    for (const p of region.pixels) owner[p] = i;
  });
  if (p1 && p2) {
    const steps = Math.ceil(Math.hypot((p2.x - p1.x) * width, (p2.y - p1.y) * height));
    for (let s = 0; s <= steps; s++) {
      const x = Math.round((p1.x + ((p2.x - p1.x) * s) / steps) * (width - 1));
      const y = Math.round((p1.y + ((p2.y - p1.y) * s) / steps) * (height - 1));
      const region = regions[owner[y * width + x]];
      if (region) region.onRuler = true;
    }
  }
  const area = (list) => list.reduce((max, r) => Math.max(max, r.pixels.length), 0);
  const inner = regions.filter((r) => r.borderPixels < (width + height) * 0.3);
  const hasInner = area(inner) > isFlower.length * 0.002;
  const largest = area(hasInner ? inner : regions);
  const minSize = Math.max(36, largest * 0.002);

  for (const region of regions) {
    if (region.kept) continue;
    const { pixels } = region;
    const top = pixels[0]; // Regions are found top row first.
    const drop = pixels.length < minSize || top >= rulerCutY * width ||
      (hasInner && region.borderPixels >= (width + height) * 0.3);
    for (const p of pixels) {
      // A stem may hang past the ruler line; only cut there if it runs into the ruler.
      if (drop || (region.onRuler && p >= rulerCutY * width)) isFlower[p] = 0;
    }
  }
  return rulerCutY;
}

function findBounds(data, width, height, pad) {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] <= 28) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX <= minX + 4 || maxY <= minY + 4) return null;
  const x = Math.max(0, minX - pad);
  const y = Math.max(0, minY - pad);
  return {
    x,
    y,
    width: Math.min(width - x, maxX - minX + 1 + pad * 2),
    height: Math.min(height - y, maxY - minY + 1 + pad * 2)
  };
}

// strength and shadows run 0-100. edge is -3 (tighter) to 3 (fuller), in pixels.
export function solveCutout(photo, options = {}) {
  const number = (value, fallback) => (Number.isFinite(value) ? value : fallback);
  const ease = 2 ** ((number(options.strength, DEFAULT_STRENGTH) - 50) / 25);
  const shadows = number(options.shadows, DEFAULT_SHADOWS) / 100;
  // On black paper there are no visible shadows to forgive.
  const shadowLimit = photo.paper.isDark ? 0.3 * ease : 0.12 + 1.3 * shadows;
  const pad = Number.isInteger(options.pad) && options.pad >= 0 ? options.pad : 4;
  const shadowEase = 2 ** ((shadows - 0.5) * 8);
  const settings = { ...options, ease, shadowLimit, shadowEase };

  const grown = growLabels(photo, seedLabels(photo, settings), settings);
  const rulerCutY = dropClutter(grown, photo, settings);
  const isFlower = shiftEdge(grown, photo.width, Math.round(number(options.edge, 0)));
  const data = matteEdges(photo, isFlower);
  const bounds = findBounds(data, photo.width, photo.height, pad);
  return { data, bounds, empty: !bounds, rulerCutY, bgColor: photo.paper.color };
}

export function removeBackgroundPixels(rgba, width, height, options = {}) {
  return solveCutout(analyzePhoto(rgba, width, height, options), options);
}

// Adds one brush dab to the map. With smart on, only the part of the middle that looks
// like the spot under the brush is fixed; the rest is left for the edge finder.
export function brushDab(photo, brush, cx, cy, radius, mode, smart = true) {
  const { width, height, shade, warm, blue } = photo;
  const x0 = Math.max(0, Math.floor(cx - radius));
  const x1 = Math.min(width - 1, Math.ceil(cx + radius));
  const y0 = Math.max(0, Math.floor(cy - radius));
  const y1 = Math.min(height - 1, Math.ceil(cy + radius));
  const mid = Math.min(height - 1, Math.max(0, Math.round(cy))) * width +
    Math.min(width - 1, Math.max(0, Math.round(cx)));
  const core2 = Math.max(1.5, radius * 0.5) ** 2;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d2 = (x - cx) ** 2 + (y - cy) ** 2;
      if (d2 > radius * radius) continue;
      const p = y * width + x;
      if (!smart) {
        brush[p] = mode;
        continue;
      }
      const alike = Math.abs(shade[p] - shade[mid]) + 1.5 * Math.hypot(warm[p] - warm[mid], blue[p] - blue[mid]) < 0.14;
      if (d2 <= core2 && alike) brush[p] = mode;
      else if (brush[p] !== mode) brush[p] = BRUSH.EDGE;
    }
  }
}

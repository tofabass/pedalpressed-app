// Turns the hard flower/paper decision into soft, clean edges with no paper-colored rim.

import { paperRow } from "./cutout-paper.js";

const BAND = 3; // Edge depth, in pixels, that gets re-matted.
const REACH = 5; // How far to look for pure flower and pure paper colors.
const MIN_CONTRAST = 34; // Below this, color cannot tell flower from paper: use the outline shape.

// Steps from the nearest pixel where mask === value, up to max.
export function depthFrom(mask, value, width, max) {
  const total = mask.length;
  const depth = new Uint8Array(total).fill(255);
  const queue = new Int32Array(total);
  let tail = 0;
  for (let p = 0; p < total; p++) {
    if (mask[p] !== value) continue;
    depth[p] = 0;
    queue[tail++] = p;
  }
  for (let head = 0; head < tail; head++) {
    const p = queue[head];
    const next = depth[p] + 1;
    if (next > max) continue;
    const x = p % width;
    if (x > 0 && depth[p - 1] === 255) { depth[p - 1] = next; queue[tail++] = p - 1; }
    if (x < width - 1 && depth[p + 1] === 255) { depth[p + 1] = next; queue[tail++] = p + 1; }
    if (p >= width && depth[p - width] === 255) { depth[p - width] = next; queue[tail++] = p - width; }
    if (p + width < total && depth[p + width] === 255) { depth[p + width] = next; queue[tail++] = p + width; }
  }
  return depth;
}

// Grows or shrinks the outline. Shrinking skips anything thin, so stems survive.
export function shiftEdge(isFlower, width, amount) {
  if (!amount) return isFlower;
  const out = isFlower.slice();
  if (amount > 0) {
    const away = depthFrom(isFlower, 1, width, amount);
    for (let p = 0; p < out.length; p++) if (away[p] <= amount) out[p] = 1;
    return out;
  }
  const n = -amount;
  const depth = depthFrom(isFlower, 0, width, n + 4);
  const core = isFlower.map((v, p) => (v && depth[p] > n + 3 ? 1 : 0));
  const fromCore = depthFrom(core, 1, width, n + 4);
  for (let p = 0; p < out.length; p++) {
    if (out[p] && depth[p] <= n && fromCore[p] <= n + 4) out[p] = 0;
  }
  return out;
}

export function matteEdges(photo, isFlower) {
  const { rgba, width, height, paper } = photo;
  const out = new Uint8ClampedArray(rgba);
  const inside = depthFrom(isFlower, 0, width, BAND + 2);
  const outside = depthFrom(isFlower, 1, width, REACH);
  const row = new Float32Array(width * 3);
  const flower = [0, 0, 0];
  const back = [0, 0, 0];

  for (let y = 0; y < height; y++) {
    let rowReady = false;
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const i = p * 4;
      const inFlower = isFlower[p] === 1;
      if (!inFlower && outside[p] > 1) {
        out[i + 3] = 0;
        continue;
      }
      if (inFlower && inside[p] > BAND) continue;

      let fn = 0;
      let bn = 0;
      let covered = 0;
      let around = 0;
      flower[0] = flower[1] = flower[2] = back[0] = back[1] = back[2] = 0;
      const x0 = Math.max(0, x - REACH);
      const x1 = Math.min(width - 1, x + REACH);
      const y1 = Math.min(height - 1, y + REACH);
      for (let yy = Math.max(0, y - REACH); yy <= y1; yy++) {
        for (let xx = x0; xx <= x1; xx++) {
          const n = yy * width + xx;
          const j = n * 4;
          if (Math.abs(xx - x) <= 1 && Math.abs(yy - y) <= 1) {
            around++;
            covered += isFlower[n];
          }
          if (isFlower[n]) {
            // Only the nearest solid petal: a pale rim must not be compared to a dark center.
            if (inside[n] <= BAND || inside[n] === 255) continue;
            flower[0] += rgba[j];
            flower[1] += rgba[j + 1];
            flower[2] += rgba[j + 2];
            fn++;
          } else if (outside[n] >= 2) {
            back[0] += rgba[j];
            back[1] += rgba[j + 1];
            back[2] += rgba[j + 2];
            bn++;
          }
        }
      }
      if (bn) {
        for (let c = 0; c < 3; c++) back[c] /= bn;
      } else {
        if (!rowReady) paperRow(paper, y, width, height, row);
        rowReady = true;
        for (let c = 0; c < 3; c++) back[c] = Math.exp(row[x * 3 + c]) - paper.offset;
      }
      if (fn) {
        for (let c = 0; c < 3; c++) flower[c] /= fn;
      } else {
        // Thin stems have no pure middle, so trust their most distinct pixel nearby.
        let best = -1;
        for (let yy = Math.max(0, y - 2); yy <= Math.min(height - 1, y + 2); yy++) {
          for (let xx = Math.max(0, x - 2); xx <= Math.min(width - 1, x + 2); xx++) {
            const n = yy * width + xx;
            if (!isFlower[n]) continue;
            const j = n * 4;
            const d = (rgba[j] - back[0]) ** 2 + (rgba[j + 1] - back[1]) ** 2 + (rgba[j + 2] - back[2]) ** 2;
            if (d <= best) continue;
            best = d;
            for (let c = 0; c < 3; c++) flower[c] = rgba[j + c];
          }
        }
      }

      let dot = 0;
      let len2 = 0;
      for (let c = 0; c < 3; c++) {
        const span = flower[c] - back[c];
        dot += (rgba[i + c] - back[c]) * span;
        len2 += span * span;
      }
      const shape = covered / around;
      let alpha = shape;
      if (len2 >= MIN_CONTRAST * MIN_CONTRAST) {
        const mix = dot / len2;
        alpha = Math.max(0, Math.min(1, (mix - 0.06) / 0.88));
        if (inFlower) {
          // A true edge pixel is a blend of the two colors. One that is not (a rim, a marking,
          // a hair) is flower in its own right and must not be faded.
          let off2 = 0;
          for (let c = 0; c < 3; c++) off2 += (rgba[i + c] - back[c] - mix * (flower[c] - back[c])) ** 2;
          const own = Math.min(1, Math.max(0, Math.sqrt(off2 / len2) - 0.2) * 4);
          alpha = Math.max(alpha, own * (inside[p] > 1 ? 1 : 0.6));
        }
      }
      if (!inFlower) alpha = Math.min(alpha, shape);
      if (alpha < 0.12) alpha = 0;
      out[i + 3] = Math.round(rgba[i + 3] * alpha);
      if (alpha <= 0 || alpha >= 1 || len2 < MIN_CONTRAST * MIN_CONTRAST) continue;
      for (let c = 0; c < 3; c++) {
        out[i + c] = alpha < 0.35 ? flower[c] : (rgba[i + c] - (1 - alpha) * back[c]) / alpha;
      }
    }
  }
  return out;
}

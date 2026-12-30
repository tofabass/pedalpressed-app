// Touch-up brushes. A brush only changes pixels under it, and only in its own direction:
// Erase can never bring anything back, and Bring Back can never remove anything.

import { connectedRegions, largestArea, takeRegion } from "./cutout-regions.js";

export const BRUSH = Object.freeze({ KEEP: 1, ERASE: 2 });

const TAP_LIMIT = 0.03; // The most of the photo one tap may clear.
const TAP_REACH = 7;

// Paper, or a shadow on paper: no color of its own, and not a warm dark stem.
function looksEmpty({ tint, line, shade, blue }, p) {
  return tint[p] < 0.85 && shade[p] > -0.75 && !(line[p] > 1.2 && blue[p] < -0.02);
}

const looksSolid = ({ tint, line, shade }, p) => tint[p] >= 0.6 || line[p] >= 1 || shade[p] < -0.4;

// Follows paper and soft shadow from the starting pixels, stopping at edges and color.
function floodEmpty(photo, starts, inside) {
  const { width, height, shade } = photo;
  const total = width * height;
  const seen = new Set();
  const queue = [];
  const add = (p) => {
    seen.add(p);
    queue.push(p);
  };
  for (const p of starts) if (!seen.has(p)) add(p);
  for (let head = 0; head < queue.length; head++) {
    const p = queue[head];
    const x = p % width;
    const near = [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, p - width, p + width];
    for (const n of near) {
      if (n < 0 || n >= total || seen.has(n) || !inside(n) || !looksEmpty(photo, n)) continue;
      if (Math.abs(shade[n] - shade[p]) < 0.09) add(n);
    }
  }
  return queue;
}

function discPixels({ width, height }, [cx, cy], radius) {
  const out = [];
  const r2 = radius * radius;
  for (let y = Math.max(0, Math.floor(cy - radius)); y <= Math.min(height - 1, Math.ceil(cy + radius)); y++) {
    for (let x = Math.max(0, Math.floor(cx - radius)); x <= Math.min(width - 1, Math.ceil(cx + radius)); x++) {
      const d2 = (x - cx) ** 2 + (y - cy) ** 2;
      if (d2 <= r2) out.push({ p: y * width + x, d2 });
    }
  }
  return out;
}

const nearestPixel = ({ width, height }, [x, y]) =>
  Math.min(height - 1, Math.max(0, Math.round(y))) * width + Math.min(width - 1, Math.max(0, Math.round(x)));

const difference = ({ shade, warm, blue }, a, b) =>
  Math.abs(shade[a] - shade[b]) + 1.5 * Math.hypot(warm[a] - warm[b], blue[a] - blue[b]);

// A single tap clears a whole loose piece, or a whole patch of leftover background.
function tapToErase(photo, mask, point) {
  const { width } = photo;
  const under = discPixels(photo, point, TAP_REACH).filter(({ p }) => mask[p]).sort((a, b) => a.d2 - b.d2)[0];
  if (!under) return [];
  const regions = connectedRegions(mask, width);
  const piece = takeRegion(mask.slice(), under.p, width, new Int32Array(mask.length)).pixels;
  if (piece.length < largestArea(regions)) return piece;
  if (!looksEmpty(photo, under.p)) return null;
  const patch = floodEmpty(photo, [under.p], (n) => mask[n] === 1);
  return patch.length < mask.length * TAP_LIMIT ? patch : null;
}

function smartErase(photo, point, radius, onEmpty) {
  const disc = discPixels(photo, point, radius);
  if (onEmpty) {
    // The stroke began on background, so petals it brushes against are protected.
    const members = new Set(disc.map(({ p }) => p));
    const starts = disc.filter(({ p, d2 }) => d2 <= (radius * 0.6) ** 2 && looksEmpty(photo, p)).map(({ p }) => p);
    return floodEmpty(photo, starts, (n) => members.has(n));
  }
  const mid = nearestPixel(photo, point);
  return disc.filter(({ p, d2 }) => d2 <= (radius * 0.75) ** 2 || difference(photo, p, mid) < 0.2).map(({ p }) => p);
}

function smartKeep(photo, point, radius, onEmpty) {
  const disc = discPixels(photo, point, radius);
  if (!onEmpty) return disc.filter(({ p }) => looksSolid(photo, p)).map(({ p }) => p);
  // Starting on something paper-pale means a white petal: take what matches it.
  const mid = nearestPixel(photo, point);
  return disc.filter(({ p }) => difference(photo, p, mid) < 0.08).map(({ p }) => p);
}

function strokePixels(photo, mask, stroke) {
  const { mode, smart, radius, points } = stroke;
  if (!smart) return points.flatMap((point) => discPixels(photo, point, radius).map(({ p }) => p));
  if (mode === BRUSH.ERASE && points.length === 1) {
    const piece = tapToErase(photo, mask, points[0]);
    if (piece) return piece;
  }
  const first = nearestPixel(photo, points[0]);
  const onEmpty = mode === BRUSH.ERASE ? looksEmpty(photo, first) : !looksSolid(photo, first);
  const dab = mode === BRUSH.ERASE ? smartErase : smartKeep;
  return points.flatMap((point) => dab(photo, point, radius, onEmpty));
}

// Changes mask in place. minSize drops the crumbs an eraser leaves behind.
export function applyStrokes(photo, mask, strokes, minSize) {
  if (!strokes.length) return;
  const kept = new Uint8Array(mask.length);
  for (const stroke of strokes) {
    const value = stroke.mode === BRUSH.KEEP ? 1 : 0;
    for (const p of strokePixels(photo, mask, stroke)) mask[p] = kept[p] = value;
  }
  if (!strokes.some((s) => s.mode === BRUSH.ERASE)) return;
  for (const { pixels } of connectedRegions(mask, photo.width)) {
    if (pixels.length < minSize && !pixels.some((p) => kept[p])) for (const p of pixels) mask[p] = 0;
  }
}

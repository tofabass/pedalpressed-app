// Finds the ruler and takes it out of the flower mask, at any angle.
// The brackets say exactly where it is. Without them, look for its evenly spaced marks.

import { connectedRegions } from "./cutout-regions.js";

const MAX_RULER_MM = 48;
const MARK_MM = 13; // Printed marks and numbers are smaller than this.
const DEFAULT_SPAN_MM = 50;

function makeAxis(a, b, pxPerMm) {
  const span = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
  return { x: a.x, y: a.y, dx: (b.x - a.x) / span, dy: (b.y - a.y) / span, span, pxPerMm };
}

// Position along the ruler (u) and across it (v).
const alongOf = (axis, x, y) => (x - axis.x) * axis.dx + (y - axis.y) * axis.dy;
const acrossOf = (axis, x, y) => (y - axis.y) * axis.dx - (x - axis.x) * axis.dy;

function measure(region, axis, width) {
  const box = { u0: Infinity, u1: -Infinity, v0: Infinity, v1: -Infinity };
  for (const p of region.pixels) {
    const x = p % width;
    const y = (p - x) / width;
    const u = alongOf(axis, x, y);
    const v = acrossOf(axis, x, y);
    if (u < box.u0) box.u0 = u;
    if (u > box.u1) box.u1 = u;
    if (v < box.v0) box.v0 = v;
    if (v > box.v1) box.v1 = v;
  }
  return box;
}

// A solid ruler fills nearly every step between the brackets, from one edge to the other.
function findBody(mask, width, axis) {
  const height = mask.length / width;
  const reach = Math.round(MAX_RULER_MM * axis.pxPerMm);
  const filled = (u, v) => {
    const x = Math.round(axis.x + axis.dx * u - axis.dy * v);
    const y = Math.round(axis.y + axis.dy * u + axis.dx * v);
    return x >= 0 && y >= 0 && x < width && y < height ? mask[y * width + x] : -1;
  };
  const share = (cells) => {
    let on = 0;
    let seen = 0;
    for (const cell of cells) {
      if (cell < 0) continue;
      seen++;
      on += cell;
    }
    return seen ? on / seen : 0;
  };
  const step = Math.max(1, axis.span / 160);
  const steps = Array.from({ length: Math.floor(axis.span / step) + 1 }, (_, i) => i * step);
  const across = (v) => share(steps.map((u) => filled(u, v)));

  let start = null;
  const near = Math.round(5 * axis.pxPerMm);
  for (let d = 0; d <= near && start === null; d++) {
    if (across(d) > 0.85) start = d;
    else if (across(-d) > 0.85) start = -d;
  }
  if (start === null) return null;
  let v0 = start;
  let v1 = start;
  while (v1 - v0 < reach && across(v1 + 1) > 0.6) v1++;
  while (v1 - v0 < reach && across(v0 - 1) > 0.6) v0--;

  const rows = Array.from({ length: 25 }, (_, i) => v0 + ((v1 - v0) * i) / 24);
  const isRuler = (u) => share(rows.map((v) => filled(u, v))) > 0.6;
  let u0 = 0;
  let u1 = axis.span;
  const limit = width + height;
  while (u0 > -limit && isRuler(u0 - 2)) u0 -= 2;
  while (u1 < limit && isRuler(u1 + 2)) u1 += 2;
  const edge = Math.max(2, axis.pxPerMm * 0.5);
  return { u0: u0 - edge * 2, u1: u1 + edge * 2, v0: v0 - edge, v1: v1 + edge };
}

// Takes out the ruler's body, but spares a petal lying across it: anything joined to the
// flower outside that is not the color of ruler, paper, or the blurred edge between them.
function removeBody(mask, { width, warm, blue }, axis, body) {
  const inBody = [];
  const isBody = new Uint8Array(mask.length);
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p]) continue;
    const x = p % width;
    const y = (p - x) / width;
    const v = acrossOf(axis, x, y);
    if (v < body.v0 || v > body.v1) continue;
    const u = alongOf(axis, x, y);
    if (u < body.u0 || u > body.u1) continue;
    isBody[p] = 1;
    inBody.push(p);
  }
  const middle = (field) => inBody.map((p) => field[p]).sort((a, b) => a - b)[inBody.length >> 1];
  const rulerWarm = middle(warm);
  const rulerBlue = middle(blue);
  const rulerColor2 = rulerWarm ** 2 + rulerBlue ** 2;
  const isPetal = (p) => {
    if (!isBody[p]) return false;
    // Paper sits at 0, 0, so blends lie on the line from there to the ruler's color.
    const mix = rulerColor2 ? Math.max(0, Math.min(1.15, (warm[p] * rulerWarm + blue[p] * rulerBlue) / rulerColor2)) : 0;
    return Math.hypot(warm[p] - mix * rulerWarm, blue[p] - mix * rulerBlue) > 0.16;
  };
  const spared = [];
  const spare = (p) => {
    if (!isPetal(p)) return;
    isBody[p] = 0;
    spared.push(p);
  };
  const around = (p) => [p - 1, p + 1, p - width, p + width];
  for (const p of inBody) {
    if (around(p).some((n) => mask[n] && !isBody[n])) spare(p);
  }
  for (let head = 0; head < spared.length; head++) around(spared[head]).forEach(spare);
  for (const p of inBody) if (isBody[p]) mask[p] = 0;
}

function removeAlong(mask, photo, axis) {
  const { width } = photo;
  const mm = axis.pxPerMm;
  const body = findBody(mask, width, axis);
  if (body) removeBody(mask, photo, axis, body);

  // White and clear rulers leave only their marks behind. Starting at the brackets, collect
  // marks that sit side by side, and stop at the first wide blank or anything too big.
  let v0 = body ? body.v0 : -8 * mm;
  let v1 = body ? body.v1 : 8 * mm;
  const pieces = connectedRegions(mask, width).map((region) => ({ region, box: measure(region, axis, width) }));
  const isMark = ({ box }) => {
    const wide = box.v1 - box.v0;
    return wide < 3 * mm || (wide < MARK_MM * mm && box.u1 - box.u0 < MARK_MM * mm);
  };
  const onRuler = ({ region, box }) => {
    if (box.v1 - box.v0 > MAX_RULER_MM * mm || body) return false;
    const inside = region.pixels.filter((p) => {
      const x = p % width;
      const y = (p - x) / width;
      const u = alongOf(axis, x, y);
      return Math.abs(acrossOf(axis, x, y)) < 8 * mm && u > -5 * mm && u < axis.span + 5 * mm;
    });
    return inside.length > region.pixels.length * 0.15;
  };
  const gap = 6 * mm;
  for (let grew = true; grew;) {
    grew = false;
    for (const piece of pieces) {
      const { box, region } = piece;
      if (piece.gone || box.v1 < v0 - gap || box.v0 > v1 + gap) continue;
      if (!isMark(piece) && !onRuler(piece)) continue;
      const next0 = Math.min(v0, box.v0);
      const next1 = Math.max(v1, box.v1);
      if (next1 - next0 > MAX_RULER_MM * mm) continue;
      if (next0 < v0 || next1 > v1) grew = true;
      v0 = next0;
      v1 = next1;
      piece.gone = true;
      for (const p of region.pixels) mask[p] = 0;
    }
  }
  // Blank stretches of a white ruler can survive between its marks.
  for (const { region, box } of pieces) {
    const middle = (box.v0 + box.v1) / 2;
    if (middle < v0 || middle > v1 || box.v1 - box.v0 > (v1 - v0) * 1.3) continue;
    for (const p of region.pixels) mask[p] = 0;
  }
}

// Reads the dark marks along one line. Ruler marks repeat at an even pace; stems, veins and
// petals do not, and give null.
function readMarks(shade, width, height, axis, v) {
  const values = new Float32Array(Math.ceil(axis.span) + 1);
  let count = 0;
  let offset = 0;
  for (let u = 0; u <= axis.span; u++) {
    const x = Math.round(axis.x + axis.dx * u - axis.dy * v);
    const y = Math.round(axis.y + axis.dy * u + axis.dx * v);
    if (x < 0 || y < 0 || x >= width || y >= height) {
      if (count) break;
      offset = u + 1;
    } else {
      values[count++] = shade[y * width + x];
    }
  }
  if (count < 60) return null;
  const sample = Float32Array.from({ length: Math.floor(count / 7) }, (_, i) => values[i * 7]).sort();
  const light = sample[Math.floor(sample.length * 0.7)];
  const marks = [];
  let wasDark = false;
  for (let i = 0; i < count; i++) {
    const dark = values[i] < light - (wasDark ? 0.06 : 0.12);
    if (dark && !wasDark) marks.push(i + offset);
    wasDark = dark;
  }
  if (marks.length < 16) return null;
  const steps = marks.slice(1).map((m, i) => m - marks[i]);
  const pace = [...steps].sort((a, b) => a - b)[steps.length >> 1];
  const even = steps.filter((s) => Math.abs(s - pace) <= Math.max(1.5, pace * 0.2)).length;
  if (even < steps.length * 0.7) return null;
  const first = marks[0];
  const last = marks.at(-1);
  return { marks, count: marks.length, first, last, pace: (last - first) / Math.max(1, Math.round((last - first) / pace)) };
}

function solidRulerAxis(region, shade, width, height) {
  const { pixels } = region;
  if (pixels.length < width * height * 0.008) return null;
  let sx = 0;
  let sy = 0;
  for (const p of pixels) {
    sx += p % width;
    sy += Math.floor(p / width);
  }
  const cx = sx / pixels.length;
  const cy = sy / pixels.length;
  let xx = 0;
  let xy = 0;
  let yy = 0;
  for (const p of pixels) {
    const dx = (p % width) - cx;
    const dy = Math.floor(p / width) - cy;
    xx += dx * dx;
    xy += dx * dy;
    yy += dy * dy;
  }
  const angle = Math.atan2(2 * xy, xx - yy) / 2;
  const center = makeAxis({ x: cx, y: cy }, { x: cx + Math.cos(angle), y: cy + Math.sin(angle) }, 1);
  const box = measure(region, center, width);
  const long = box.u1 - box.u0;
  const wide = box.v1 - box.v0;
  if (long < Math.max(width, height) * 0.35 || long < wide * 2.5) return null;
  if (pixels.length < long * wide * 0.82) return null;
  const point = (u) => ({ x: cx + center.dx * u, y: cy + center.dy * u });
  const axis = makeAxis(point(box.u0), point(box.u1), wide / 30); // Rulers are about 30 mm wide.
  for (let v = box.v0 + 3; v < box.v1 - 2; v += 2) {
    const row = readMarks(shade, width, height, axis, v);
    if (row && row.last - row.first > axis.span * 0.4) return axis;
  }
  return null;
}

// When the ruler is white, clear or touching the flower it has no shape of its own to find, so
// scan the photo for a long, even row of ink marks. Ink is never more colorful than
// what it is printed on, while the leaflets of a fern are. Covers rulers lying roughly along or up
// the photo.
function printedRulerAxis(photo) {
  const { width, height, shade, warm, blue } = photo;
  const reach = Math.hypot(width, height) / 2;
  const stepV = Math.max(3, Math.round(Math.max(width, height) / 260));
  let best = null;
  for (const base of [0, 90]) {
    for (let tilt = -8; tilt <= 8; tilt++) {
      const angle = ((base + tilt) * Math.PI) / 180;
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      const start = { x: width / 2 - dx * reach, y: height / 2 - dy * reach };
      const axis = makeAxis(start, { x: start.x + dx * reach * 2, y: start.y + dy * reach * 2 }, 1);
      for (let v = -reach; v < reach; v += stepV) {
        const row = readMarks(shade, width, height, axis, v);
        if (!row || row.count <= (best?.count ?? 0)) continue;
        const point = (u) => ({ x: axis.x + dx * u - dy * v, y: axis.y + dy * u + dx * v });
        const pixel = (u) => {
          const { x, y } = point(u);
          return Math.min(height - 1, Math.max(0, Math.round(y))) * width + Math.min(width - 1, Math.max(0, Math.round(x)));
        };
        const plain = row.marks.filter((u) => {
          const cells = Array.from({ length: Math.ceil(row.pace) + 1 }, (_, i) => pixel(u + i));
          const ink = cells.reduce((a, b) => (shade[b] < shade[a] ? b : a));
          const bare = cells.reduce((a, b) => (shade[b] > shade[a] ? b : a));
          const added = Math.hypot(warm[ink], blue[ink]) - Math.hypot(warm[bare], blue[bare]);
          return added < 0.3 * (shade[bare] - shade[ink]);
        }).length;
        if (plain < row.count * 0.7 || row.last - row.first < Math.max(width, height) * 0.3) continue;
        best = { count: row.count, a: point(row.first), b: point(row.last), pace: row.pace };
      }
    }
  }
  if (!best) return null;
  // The marks are either 1 mm ticks or 10 mm numbers.
  const isTicks = best.pace < Math.max(width, height) * 0.015;
  return makeAxis(best.a, best.b, isTicks ? best.pace : best.pace / 10);
}

export function removeRuler(mask, photo, { p1, p2, pxPerMm }) {
  const { width, height, shade } = photo;
  if (p1 && p2) {
    const a = { x: p1.x * width, y: p1.y * height };
    const b = { x: p2.x * width, y: p2.y * height };
    const span = Math.hypot(b.x - a.x, b.y - a.y);
    removeAlong(mask, photo, makeAxis(a, b, pxPerMm > 0 ? pxPerMm : span / DEFAULT_SPAN_MM));
    return;
  }
  const regions = connectedRegions(mask, width);
  const solid = regions.map((r) => solidRulerAxis(r, shade, width, height)).find(Boolean);
  // The scan reads only the photo, so one look is enough however many sliders move.
  if (!solid && photo.printedRuler === undefined) photo.printedRuler = printedRulerAxis(photo);
  const axis = solid || photo.printedRuler;
  if (axis) removeAlong(mask, photo, axis);
}

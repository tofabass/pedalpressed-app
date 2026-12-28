// Works out what the bare paper looks like at every pixel, then measures how far each
// pixel is from it. Everything is in log space, where a shadow only shifts brightness.

const DARK_PAPER = 70;
const BASIS = 6;
const HIST_SIDE = 16;

export const makeToLog = (offset) => Float32Array.from({ length: 256 }, (_, v) => Math.log(v + offset));

function samplePixels(rgba, width, height) {
  const step = Math.max(1, Math.round(Math.sqrt((width * height) / 14000)));
  const margin = Math.max(1, Math.round(Math.min(width, height) * 0.06));
  const samples = [];
  for (let y = step >> 1; y < height; y += step) {
    for (let x = step >> 1; x < width; x += step) {
      const i = (y * width + x) * 4;
      if (rgba[i + 3] < 128) continue;
      const border = x < margin || y < margin || x >= width - margin || y >= height - margin;
      samples.push({ x, y, r: rgba[i], g: rgba[i + 1], b: rgba[i + 2], weight: border ? 3 : 1 });
    }
  }
  return samples;
}

// The paper is the most common color, counting the photo's border extra.
function findPaperColor(samples, background) {
  if (Array.isArray(background)) return background;
  if (!samples.length) return background === "black" ? [0, 0, 0] : [255, 255, 255];
  let pool = samples;
  if (background === "white" || background === "black") {
    const sorted = [...samples].sort((a, b) => a.r + a.g + a.b - b.r - b.g - b.b);
    const half = Math.ceil(sorted.length / 2);
    pool = background === "white" ? sorted.slice(-half) : sorted.slice(0, half);
  }
  const hist = new Float32Array(HIST_SIDE ** 3);
  const cell = (s) => ((s.r >> 4) * HIST_SIDE + (s.g >> 4)) * HIST_SIDE + (s.b >> 4);
  for (const s of pool) hist[cell(s)] += s.weight;

  let best = 0;
  let bestCount = -1;
  for (let c = 0; c < hist.length; c++) {
    if (!hist[c]) continue;
    const r = Math.floor(c / 256);
    const g = (c >> 4) & 15;
    const b = c & 15;
    let count = 0;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dg = -1; dg <= 1; dg++) {
        for (let db = -1; db <= 1; db++) {
          const R = r + dr;
          const G = g + dg;
          const B = b + db;
          if (R < 0 || G < 0 || B < 0 || R > 15 || G > 15 || B > 15) continue;
          count += hist[(R * HIST_SIDE + G) * HIST_SIDE + B];
        }
      }
    }
    if (count > bestCount) {
      bestCount = count;
      best = c;
    }
  }
  const center = [Math.floor(best / 256) * 16 + 8, ((best >> 4) & 15) * 16 + 8, (best & 15) * 16 + 8];
  const near = pool.filter((s) =>
    Math.abs(s.r - center[0]) <= 24 && Math.abs(s.g - center[1]) <= 24 && Math.abs(s.b - center[2]) <= 24);
  return ["r", "g", "b"].map((k) => {
    const sorted = near.map((s) => s[k]).sort((a, b) => a - b);
    return sorted[sorted.length >> 1];
  });
}

function solveLinear(matrix, rhs) {
  const n = rhs.length;
  const m = matrix.map((row, i) => [...row, rhs[i]]);
  for (let c = 0; c < n; c++) {
    let pivot = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[pivot][c])) pivot = r;
    if (Math.abs(m[pivot][c]) < 1e-9) return null;
    [m[c], m[pivot]] = [m[pivot], m[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

// Fits a smooth lighting surface to the paper, repeatedly dropping pixels that do not
// belong. Dark misfits (shadows, flowers) are dropped sooner than bright ones.
function fitLighting(samples, paper, toLog, width, height) {
  const points = samples.map((s) => {
    const u = (s.x / width) * 2 - 1;
    const v = (s.y / height) * 2 - 1;
    return { basis: [1, u, v, u * u, u * v, v * v], log: [toLog[s.r], toLog[s.g], toLog[s.b]], weight: s.weight };
  });
  let coef = paper.map((v) => [toLog[Math.round(v)], 0, 0, 0, 0, 0]);
  const residual = (pt) => pt.log.map((v, c) => v - pt.basis.reduce((sum, b, k) => sum + b * coef[c][k], 0));
  let noise = { shade: 0.01, color: 0.01 };

  for (const reach of [0.3, 0.2, 0.12, 0.08, 0.05, 0.05]) {
    const inliers = [];
    for (const pt of points) {
      const [r, g, b] = residual(pt);
      const shade = (r + g + b) / 3;
      const color = Math.hypot(r - g, b - (r + g) / 2);
      if (color > Math.max(0.04, reach * 0.45) || shade > reach * 1.4 || shade < -reach) continue;
      inliers.push({ pt, shade: Math.abs(shade), color });
    }
    if (inliers.length < 60) break;
    const matrix = Array.from({ length: BASIS }, () => new Array(BASIS).fill(0));
    const rhs = [0, 1, 2].map(() => new Array(BASIS).fill(0));
    for (const { pt, shade } of inliers) {
      const w = pt.weight / (1 + (shade / (reach * 0.35)) ** 2);
      for (let i = 0; i < BASIS; i++) {
        for (let j = 0; j < BASIS; j++) matrix[i][j] += w * pt.basis[i] * pt.basis[j];
        for (let c = 0; c < 3; c++) rhs[c][i] += w * pt.basis[i] * pt.log[c];
      }
    }
    // A whisper of smoothing keeps the surface flat where the paper is mostly covered.
    for (let i = 1; i < BASIS; i++) matrix[i][i] += inliers.length * 0.002;
    const next = rhs.map((row) => solveLinear(matrix, row));
    if (next.some((row) => !row)) break;
    coef = next;
    const median = (k) => inliers.map((p) => p[k]).sort((a, b) => a - b)[inliers.length >> 1];
    noise = { shade: median("shade") * 1.48, color: median("color") * 0.85 };
  }
  return { coef, noise };
}

export function modelPaper(rgba, width, height, background = "auto") {
  const samples = samplePixels(rgba, width, height);
  const color = findPaperColor(samples, background).map(Math.round);
  const isDark = (color[0] + color[1] + color[2]) / 3 < DARK_PAPER;
  // The larger offset stops sensor noise on black paper from looking like detail.
  const offset = isDark ? 40 : 10;
  const toLog = makeToLog(offset);
  const { coef, noise } = fitLighting(samples, color, toLog, width, height);
  return { color, isDark, offset, toLog, coef, noise };
}

// Expected paper color (log) along one row, written to out as r, g, b triples.
export function paperRow(paper, y, width, height, out) {
  const v = (y / height) * 2 - 1;
  for (let c = 0; c < 3; c++) {
    const k = paper.coef[c];
    const a0 = k[0] + k[2] * v + k[5] * v * v;
    const a1 = k[1] + k[4] * v;
    for (let x = 0; x < width; x++) {
      const u = (x / width) * 2 - 1;
      out[x * 3 + c] = a0 + a1 * u + k[3] * u * u;
    }
  }
}

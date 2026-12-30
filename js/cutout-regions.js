// Connected pieces of a mask, in top-to-bottom order.

// Collects every pixel joined to start. Pixels are cleared from todo as they are taken.
export function takeRegion(todo, start, width, queue) {
  const total = todo.length;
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
  return { pixels: queue.slice(0, tail), touchesBorder: borderPixels > 0, borderPixels };
}

export function connectedRegions(mask, width) {
  const todo = mask.slice();
  const queue = new Int32Array(mask.length);
  const regions = [];
  for (let start = 0; start < todo.length; start++) {
    if (todo[start]) regions.push(takeRegion(todo, start, width, queue));
  }
  return regions;
}

export const largestArea = (regions) => regions.reduce((max, r) => Math.max(max, r.pixels.length), 0);

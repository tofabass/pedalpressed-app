// Runs the cutout off the main thread so sliders and brushes stay smooth.
import { analyzePhoto, brushDab, solveCutout } from "./cutout.js";

let photo = null;
let brush = null;
let applied = 0;

function applyStrokes(strokes) {
  if (!strokes.length) {
    brush = null;
    applied = 0;
    return;
  }
  if (!brush || strokes.length < applied) {
    brush = new Uint8Array(photo.width * photo.height);
    applied = 0;
  }
  for (; applied < strokes.length; applied++) {
    const { mode, smart, radius, points } = strokes[applied];
    for (const [x, y] of points) brushDab(photo, brush, x, y, radius, mode, smart);
  }
}

self.onmessage = ({ data: message }) => {
  try {
    if (message.type === "load") {
      photo = analyzePhoto(new Uint8ClampedArray(message.buffer), message.width, message.height, {
        background: message.background
      });
      brush = null;
      applied = 0;
      return;
    }
    applyStrokes(message.strokes);
    const { data, bounds, empty, bgColor } = solveCutout(photo, { ...message.settings, brush });
    self.postMessage({ id: message.id, buffer: data.buffer, bounds, empty, bgColor }, [data.buffer]);
  } catch (error) {
    self.postMessage({ id: message.id, error: error.message });
  }
};

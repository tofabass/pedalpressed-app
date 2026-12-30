// Runs the cutout off the main thread so sliders and brushes stay smooth.
import { analyzePhoto, solveCutout } from "./cutout.js";

let photo = null;

self.onmessage = ({ data: message }) => {
  try {
    if (message.type === "load") {
      photo = analyzePhoto(new Uint8ClampedArray(message.buffer), message.width, message.height, {
        background: message.background
      });
      return;
    }
    const { data, bounds, empty, bgColor } = solveCutout(photo, { ...message.settings, strokes: message.strokes });
    self.postMessage({ id: message.id, buffer: data.buffer, bounds, empty, bgColor }, [data.buffer]);
  } catch (error) {
    self.postMessage({ id: message.id, error: error.message });
  }
};

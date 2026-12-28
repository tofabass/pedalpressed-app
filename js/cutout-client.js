// Talks to the cutout worker. Only the newest request matters: while one is running, later
// ones replace each other instead of piling up, so dragging a slider never lags behind.
export function createCutoutClient() {
  let worker = null;
  let nextId = 1;
  let running = null;
  let waiting = null;

  function send(job) {
    running = job;
    worker.postMessage({ type: "solve", id: job.id, settings: job.settings, strokes: job.strokes });
  }

  function finish(result) {
    const job = running;
    running = null;
    if (waiting) {
      const next = waiting;
      waiting = null;
      send(next);
    }
    job?.resolve(result);
  }

  function release() {
    worker?.terminate();
    worker = null;
    for (const job of [running, waiting]) job?.resolve(null);
    running = waiting = null;
  }

  function load(imageData, background) {
    release();
    worker = new Worker(new URL("./cutout-worker.js", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => {
      if (running && data.id === running.id) finish(data);
    };
    worker.onerror = () => finish({ error: "The cutout tool could not start" });
    const { buffer } = imageData.data;
    worker.postMessage({
      type: "load", buffer, width: imageData.width, height: imageData.height, background
    }, [buffer]);
  }

  // Resolves with the result, or null when a newer request replaced this one.
  function solve(settings, strokes) {
    return new Promise((resolve) => {
      const job = { id: nextId++, settings, strokes, resolve };
      if (!running) {
        send(job);
        return;
      }
      waiting?.resolve(null);
      waiting = job;
    });
  }

  return { load, solve, release, isLoaded: () => worker !== null };
}

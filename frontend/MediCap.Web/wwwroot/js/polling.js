export function createPoller(fn, intervalMs, { onData, onError } = {}) {
  let timerId = null;
  let running = false;
  let inFlight = false;

  async function runOnce() {
    if (inFlight || document.visibilityState === 'hidden') return;
    inFlight = true;
    try {
      const data = await fn();
      if (onData) onData(data);
    } catch (err) {
      if (onError) onError(err);
    } finally {
      inFlight = false;
    }
  }

  function handleVisibility() {
    if (running && document.visibilityState === 'visible') {
      runOnce();
    }
  }

  function start() {
    if (running) return;
    running = true;
    document.addEventListener('visibilitychange', handleVisibility);
    runOnce();
    timerId = setInterval(() => {
      if (running && document.visibilityState === 'visible') {
        runOnce();
      }
    }, intervalMs);
  }

  function stop() {
    running = false;
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
    document.removeEventListener('visibilitychange', handleVisibility);
  }

  function refresh() {
    return runOnce();
  }

  return { start, stop, refresh };
}

export default createPoller;

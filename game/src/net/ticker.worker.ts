// Steady timer in a worker: dedicated workers are not throttled like
// background-tab timers, so a hosting player's tab keeps the match running.
let timer: ReturnType<typeof setInterval> | null = null;
self.onmessage = (e: MessageEvent<{ hz?: number; stop?: boolean }>) => {
  if (timer) clearInterval(timer);
  timer = null;
  if (e.data.stop) return;
  const hz = e.data.hz || 20;
  timer = setInterval(() => (self as unknown as Worker).postMessage(0), 1000 / hz);
};

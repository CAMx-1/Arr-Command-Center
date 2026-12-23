// Background refreshes and page visibility. While the page is hidden (another
// tab, the app in the background, the phone locked) timers skip their work, so
// a page nobody is looking at stops polling the server and the apps behind it.
// When the page is shown again, a timer that skipped a tick runs once straight
// away, so the screen is current without waiting for the next tick.

export function pageHidden(doc = globalThis.document) {
  return !!doc && doc.visibilityState === 'hidden';
}

// setInterval that skips ticks while the page is hidden and catches up once
// when it's visible again. Returns a function that stops it.
export function visibleInterval(fn, ms, { doc = globalThis.document } = {}) {
  let missed = false;
  const id = setInterval(() => {
    if (pageHidden(doc)) { missed = true; return; }
    fn();
  }, ms);
  const onVisible = () => {
    if (pageHidden(doc) || !missed) return;
    missed = false;
    fn();
  };
  doc?.addEventListener?.('visibilitychange', onVisible);
  return () => { clearInterval(id); doc?.removeEventListener?.('visibilitychange', onVisible); };
}

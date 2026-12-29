import type { Book, Reading } from "./books";

const idleLimit = 120_000;

export function trackReading(
  current: () => Book,
  save: (patch: Reading) => void,
  signal: AbortSignal,
) {
  let since = 0;
  let deadline = 0;
  let from = 0;
  let continuing = false;
  let timer: number | undefined;

  function flush(now = Date.now()) {
    const end = Math.min(now, deadline);
    if (!deadline || end <= since) return;
    const book = current();
    const sessions = [...(book.sessions ?? [])];
    const to = book.progress ?? from;
    while (since < end) {
      const midnight = new Date(since);
      midnight.setHours(24, 0, 0, 0);
      const stop = Math.min(end, midnight.getTime());
      const ms = stop - since;
      const last = sessions[sessions.length - 1];
      if (continuing && last)
        sessions[sessions.length - 1] = { ...last, ms: last.ms + ms, to };
      else sessions.push({ start: since, ms, from, to });
      since = stop;
      from = to;
      continuing = stop < midnight.getTime();
    }
    save({ sessions });
  }

  function pause() {
    flush();
    deadline = 0;
    continuing = false;
  }
  function activity() {
    if (timer === undefined || !document.hasFocus() || document.hidden) return;
    const now = Date.now();
    if (now >= deadline || now < since) {
      pause();
      since = now;
      from = current().progress ?? 0;
    }
    deadline = now + idleLimit;
  }
  function bind(doc: Document) {
    for (const name of ["keydown", "pointerdown", "wheel", "touchmove"])
      doc.addEventListener(name, activity, {
        signal,
        passive: true,
        capture: true,
      });
  }
  function focusChanged() {
    if (document.hidden || !document.hasFocus()) pause();
    else activity();
  }
  function start() {
    bind(document);
    window.addEventListener("blur", focusChanged, { signal });
    window.addEventListener("focus", focusChanged, { signal });
    window.addEventListener("pagehide", pause, { signal });
    document.addEventListener("visibilitychange", focusChanged, { signal });
    timer = window.setInterval(() => {
      if (document.hidden || !document.hasFocus()) pause();
      else flush();
    }, 15_000);
    activity();
  }
  signal.addEventListener("abort", () => {
    clearInterval(timer);
    pause();
  });
  return { bind, start };
}

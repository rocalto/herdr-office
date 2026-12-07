// Keep the last good data, back off after a failure, and say how old the data is. The quota source
// (usage.js) keeps its last good data with keepLastGood; the Board sync (sync.js) keeps its own
// record and uses only the backoff. Pure and import-free, so rules.js can use it too and Node tests
// it (test/lastgood.test.mjs).

// The first retry comes a minute after a failure; each failure in a row doubles the wait.
export const RETRY_BASE_MS = 60_000;

// How long to wait after `failures` failures in a row: 0 with none, then 1, 2, 4 … min, never past `maxMs`.
export function backoffMs(failures, maxMs = Infinity) {
  if (!(failures > 0)) return 0;
  return Math.min(RETRY_BASE_MS * 2 ** (failures - 1), maxMs);
}

// A fetch record: { good, goodAt, tried, failures, error }. `good` is the last good data and `goodAt`
// when it came; `tried` the last try; `failures` how many failed in a row; `error` why the last failed.

// The record after good data came: it replaces the old, and the failures are over.
export const freshGood = (good, now) => ({ good, goodAt: now, tried: now, failures: 0, error: null });

// The record after a failed fetch: the last good data and its time stay, one more failure, and why.
export const keepLastGood = (prev, now, error) => ({ good: prev?.good ?? null, goodAt: prev?.goodAt ?? null, tried: now,
  failures: (prev?.failures ?? 0) + 1, error });

// How old data is, in the words the Board header and the Whiteboard both use: "just now",
// "12 min ago", "3 h ago" (under two days), "4 d ago". A wait or a time on a desk is not an age of
// data, and keeps its compact form (rules.js formatAge: "12m").
export function ageWords(ms) {
  const m = Math.max(0, Math.floor(ms / 60_000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 2880) return `${Math.floor(m / 60)} h ago`;
  return `${Math.floor(m / 1440)} d ago`;
}

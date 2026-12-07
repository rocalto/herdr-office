// Model quota, provider-agnostic: a usage snapshot is the remaining share of each model group's
// weekly and five-hour allowance. Pure: no Herdr, no GPUI, never throws (test/usage.test.mjs).

import { backoffMs, keepLastGood, freshGood, ageWords } from "./lastgood.js";

// Remaining percentage at or below which a bar is low, and critical.
export const LOW_PCT = 25, CRITICAL_PCT = 10;

// "ok", "low" or "critical" by the remaining percentage (clamped first); "unknown" when there is none.
export function severity(value) {
  const pct = clampPct(value);
  if (pct == null) return "unknown";
  return pct <= CRITICAL_PCT ? "critical" : pct <= LOW_PCT ? "low" : "ok";
}

// Time until a bar refills: "162h 27m", "4h 27m", "27m" (a last few seconds count as 1m), or
// "Quota available" when there is nothing to wait for or the time is unknown.
export function formatCountdown(sec) {
  if (typeof sec !== "number" || !Number.isFinite(sec) || sec <= 0) return "Quota available";
  const minutes = Math.max(1, Math.floor(sec / 60)), h = Math.floor(minutes / 60), m = minutes % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}

// A remaining percentage held to 0-100; a numeric string counts. null when it is not a number.
export function clampPct(v) {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  return Math.min(100, Math.max(0, n));
}

const str = (v) => (typeof v === "string" && v ? v : null);
const seconds = (v) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : null);
const windowOf = (w) => (w && typeof w === "object" && !Array.isArray(w)
  ? { remainingPct: clampPct(w.remainingPct), resetsInSec: seconds(w.resetsInSec) } : null);

// A usage snapshot from an object or its JSON text:
// { groups: [{ id, label, models, weekly, fiveHour }], updatedAt, error }, each window
// { remainingPct, resetsInSec } or null. Whatever it cannot read it drops; it never throws, and input
// with no readable groups list gives no groups and an error to show.
export function parseUsage(raw) {
  let data = raw;
  if (typeof raw === "string") {
    try { data = JSON.parse(raw); } catch { return { groups: [], updatedAt: null, error: "usage is not valid JSON" }; }
  }
  if (!data || typeof data !== "object" || Array.isArray(data) || !Array.isArray(data.groups))
    return { groups: [], updatedAt: null, error: str(data?.error) ?? "usage has no groups list" };
  const groups = data.groups.flatMap((g, i) => {
    if (!g || typeof g !== "object" || Array.isArray(g)) return [];
    const id = str(g.id) ?? `group-${i + 1}`;
    return [{ id, label: str(g.label) ?? id, models: Array.isArray(g.models) ? g.models.filter((m) => str(m)) : [],
      weekly: windowOf(g.weekly), fiveHour: windowOf(g.fiveHour) }];
  });
  if (!groups.length && data.groups.length) return { groups, updatedAt: str(data.updatedAt), error: str(data.error) ?? "usage groups are unreadable" };
  return { groups, updatedAt: str(data.updatedAt), error: str(data.error) };
}

// The Whiteboard's colours in each of the room's lights (scene.js MOODS): its face, the empty track
// a bar runs in, and a bar's fill by severity. Green, amber and red are DESIGN.md's ok, the screens'
// amber, darkened with the light so they sit in the room; critical is a deep crimson, never the
// needs-you red-orange (DESIGN.md, the One Alarm Rule). Each is at least 3:1 on its track.
export const BOARD_LOOK = {
  day: { face: "#eee8da", track: "#d8cfbd", bar: { ok: "#2f6e47", low: "#94570c", critical: "#9b1f3a", unknown: "#a59c8c" } },
  dusk: { face: "#e8d9c8", track: "#d2c0ad", bar: { ok: "#2b6342", low: "#874e0e", critical: "#8a1c35", unknown: "#9c8f80" } },
  night: { face: "#c9c0b6", track: "#b3a99f", bar: { ok: "#1f4d33", low: "#6a3d0b", critical: "#6e1629", unknown: "#8a8178" } },
};

const BARS = [["weekly", "Weekly", "Weekly"], ["fiveHour", "Five-Hour", "5h"]];

// What the Whiteboard shows for a snapshot: per group a row { id, label, bars, text }, its bars a
// Weekly and a Five-Hour { key, name, pct, fill 0-1, severity, warn, resets }; warn is true when low or
// critical, resets null when the refill time is unknown. text is the line beside the board: low or
// critical said in words with when the bar refills, so it reads without the colour.
export function wallBars(snapshot) {
  const groups = Array.isArray(snapshot?.groups) ? snapshot.groups : [];
  return groups.map((g) => {
    const bars = BARS.map(([key, name, short]) => {
      const pct = clampPct(g?.[key]?.remainingPct), sev = severity(pct), sec = seconds(g?.[key]?.resetsInSec);
      return { key, name, short, pct, fill: pct == null ? 0 : pct / 100, severity: sev, warn: sev === "low" || sev === "critical",
        resets: sec == null ? null : formatCountdown(sec) };
    });
    const said = bars.map((b) => {
      if (b.pct == null) return `${b.short} –`;
      const pct = `${b.short} ${Math.round(b.pct)}%`;
      return !b.warn ? pct : b.resets ? `${pct} ${b.severity}, ${b.resets}` : `${pct} ${b.severity}`;
    });
    return { id: g?.id ?? "", label: g?.label ?? "", bars: bars.map(({ short, ...b }) => b), text: [g?.label ?? "", ...said].join(" · ") };
  });
}

// The snapshot `elapsed` seconds after it was taken: each countdown runs down, to zero at the least;
// the percentages stay until a new snapshot says otherwise.
export function usageAt(snapshot, elapsed) {
  const groups = Array.isArray(snapshot?.groups) ? snapshot.groups : [];
  const by = typeof elapsed === "number" && Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0;
  const run = (w) => (w && typeof w.resetsInSec === "number" ? { ...w, resetsInSec: Math.max(0, w.resetsInSec - by) } : w);
  return { ...snapshot, groups: groups.map((g) => (g && typeof g === "object" ? { ...g, weekly: run(g.weekly), fiveHour: run(g.fiveHour) } : g)) };
}

// A bracketed text bar for the detail card, BAR_CELLS wide: "[███████████░] 95.65%". Filled cells
// round to the nearest, but a bar with anything left shows one and a bar short of full leaves one.
export const BAR_CELLS = 12;
export function bracketBar(value) {
  const pct = clampPct(value);
  if (pct == null) return `[${"░".repeat(BAR_CELLS)}] no data`;
  let cells = Math.round((pct / 100) * BAR_CELLS);
  if (pct > 0) cells = Math.max(1, cells);
  if (pct < 100) cells = Math.min(BAR_CELLS - 1, cells);
  return `[${"█".repeat(cells)}${"░".repeat(BAR_CELLS - cells)}] ${pct.toFixed(2)}%`;
}

// A window's status line: when it refreshes, or "Quota available" when it is full or its refresh
// has come; a window short of full with no known refresh time says so rather than "available".
function refreshLine(w) {
  const pct = clampPct(w?.remainingPct), sec = seconds(w?.resetsInSec);
  if (sec == null) return pct === 100 ? "Quota available" : pct == null ? "No quota data" : "Refresh time unknown";
  const left = formatCountdown(sec);
  return left === "Quota available" ? left : `Refreshes in ${left}`;
}

// What the detail card shows for a snapshot: per group an uppercase title, its models as one muted
// line, and a Weekly and a Five-Hour line, each a bracketed bar and its status. note is usageView's
// (stale, how old and why) shown over the groups; empty is the line to show instead when there are no
// groups: the note (offline), the snapshot's error, or that there is no quota yet.
export function quotaCard(snapshot, note = null) {
  const groups = (Array.isArray(snapshot?.groups) ? snapshot.groups : []).filter((g) => g && typeof g === "object").map((g) => ({
    id: g.id ?? "", title: String(g.label ?? g.id ?? "").toUpperCase(), models: (Array.isArray(g.models) ? g.models : []).join(", "),
    lines: BARS.map(([key, name]) => ({ key, name, bar: bracketBar(g[key]?.remainingPct), status: refreshLine(g[key]) })),
  }));
  if (!groups.length) return { empty: str(note) ?? str(snapshot?.error) ?? "No model quota yet", note: null, groups };
  return { empty: null, note: str(note), groups };
}

// ---- A real usage source (office.json `usage`): what each fetch leaves, and what the Whiteboard shows ----

// The usage record kept between fetches: { good, goodAt, tried, failures, error }. `good` is the last
// good snapshot (parseUsage) and `goodAt` when it came; a failed or partial fetch keeps both and says
// why in `error`. `answer` is what one fetch gave: { text } (the command's stdout or the file), or
// { error } when it failed (didn't start, exited non-zero, timed out, no file).
export function settleUsage(prev, answer, now) {
  const keep = (error) => keepLastGood(prev, now, error);
  if (answer?.error != null || typeof answer?.text !== "string") return keep(String(answer?.error ?? "no usage came back"));
  const parsed = parseUsage(answer.text);
  if (!parsed.groups.length) return keep(parsed.error ?? "usage has no groups");
  const lost = missingFrom(prev?.good, parsed).join(", ");
  // The same thing missing twice in a row is the source's new shape (a plan changed, a group went),
  // not a hiccup; an error the source reports itself never is.
  const partial = parsed.error ?? (lost && lost !== prev?.lost ? `no data for ${lost}` : null);
  const snapshot = { groups: parsed.groups, updatedAt: parsed.updatedAt, error: null };
  if (partial == null) return freshGood(snapshot, now);
  const error = `partial usage: ${partial}`;
  // With nothing better on hand, what did come is shown, still marked stale: it stands in as the
  // last good data, and this answer is its first failure.
  return { ...keepLastGood(prev?.good ? prev : { good: snapshot, goodAt: now }, now, error), lost };
}

// The record's tie to its source: what is read, not how often or how long it may take, so changing
// the refresh or the timeout keeps the last good data.
export const usageSourceKey = (source) => JSON.stringify([source?.command ?? null, source?.args ?? [], source?.file ?? null]);

// What the last good snapshot had that this answer lacks: a whole group, or a readable bar.
function missingFrom(before, after) {
  const byId = new Map(after.groups.map((g) => [g.id, g]));
  return (before?.groups ?? []).flatMap((g) => {
    const fresh = byId.get(g.id);
    if (!fresh) return [g.label];
    const gone = BARS.filter(([key]) => g[key]?.remainingPct != null && fresh[key]?.remainingPct == null);
    return gone.map(([, name]) => `${g.label} ${name}`);
  });
}

// Good data older than this many refreshes is stale even with no failure on record (a source that
// keeps answering the same old file, say).
export const STALE_AFTER = 3;

// What the Whiteboard shows for a usage record: { state, rows, note, usage }; usage is the snapshot
// behind rows (countdowns run down the same), for the Quota Card, or null with no rows.
//   loading  no fetch has finished yet: no rows
//   live     the last fetch was good and recent: its rows, countdowns run down since it came
//   stale    the last good rows, kept after a failed or partial fetch or gone old; note says how old
//            (lastgood.js ageWords, as the Board says it) and why
//   offline  nothing good ever came: no rows, note says why
// rows are wallBars'; countdowns move a whole minute at a time.
export function usageView(record, now, refreshMs) {
  if (!record) return { state: "loading", rows: [], note: null, usage: null };
  if (!record.good) return { state: "offline", rows: [], note: `Model quota offline · ${record.error ?? "no data"}`, usage: null };
  const age = Math.max(0, now - (record.goodAt ?? now));
  const usage = usageAt(record.good, Math.floor(age / 60_000) * 60), rows = wallBars(usage);
  const old = age > STALE_AFTER * refreshMs;
  if (!record.error && !old) return { state: "live", rows, note: null, usage };
  return { state: "stale", rows, note: ["Stale", `from ${ageWords(age)}`, record.error].filter(Boolean).join(" · "), usage };
}

// When the next fetch is due: at once with no record, then every refresh; after failures sooner, a
// minute doubling per failure in a row (lastgood.js backoffMs), never past the refresh. Never while
// one is running.
export function usageDue({ record, now, running, refreshMs }) {
  if (running) return false;
  if (!record) return true;
  const wait = record.failures ? backoffMs(record.failures, refreshMs) : refreshMs;
  return now - (record.tried ?? 0) >= wait;
}

// One fetch from the source (office.json `usage`, rules.js parseUsageSource): { text } or { error }.
// Never throws, and never takes longer than the source's timeout, even if the command or the file
// read hangs. `io` is Herdr's exec, readTextFile and home, and `sleep` (cx.sleep: Herdr has no
// setTimeout), passed in so this module reads no clock and tests can stand in for them.
export async function readUsage(source, io) {
  const late = io.sleep(source.timeoutMs).then(() => ({ error: `timed out after ${source.timeoutMs / 1000}s` }));
  try {
    return await Promise.race([late, fetchOnce(source, io)]);
  } catch (e) {
    return { error: firstLine(e?.message ?? e) || "usage fetch failed" };
  }
}

async function fetchOnce(source, { exec, readTextFile, home }) {
  if (source.command) {
    const res = await exec(source.command, source.args, { timeout: source.timeoutMs });
    if (res.code === 0) return { text: res.stdout };
    return { error: firstLine(res.stderr) || `${source.command} exited with ${res.code}` };
  }
  const path = source.file.startsWith("~/") ? home() + source.file.slice(1) : source.file;
  const text = await readTextFile(path);
  return text == null ? { error: `no file at ${source.file}` } : { text };
}

const firstLine = (s) => String(s ?? "").split("\n").map((l) => l.trim()).find(Boolean) ?? "";

// The board panel's filter tabs and its jump to the next urgent row. Pure, so Node tests it; board.js
// draws the tabs and main.js's keys call filterKey and nextUrgent. Row ids are boardTargets' own.

export const FILTERS = [
  { key: "all", label: "All", hotkey: "1" },
  { key: "needs", label: "Needs you", hotkey: "2" },
  { key: "prs", label: "PRs", hotkey: "3" },
];
export const URGENT_REASONS = new Set(["ready to merge", "checks failing", "conflicts", "waiting on you"]);

// The board model as one tab shows it. Needs you: only that section. PRs: pull requests only (the
// waiting agents and issues go), and a space with none is left out. Anything else is All.
export function filterModel(model, filter) {
  if (filter === "needs") return { ...model, spaces: [] };
  if (filter !== "prs") return model;
  const isPr = (x) => x.kind === "pr";
  const spaces = model.spaces.map((p) => ({ ...p, issues: [], issuesMore: 0 }))
    .filter((p) => p.inflight.length || p.inflightMore > 0 || p.bots.length || p.notFound.length);
  return { ...model, needsYou: model.needsYou.filter(isPr), ...(model.triage ? { triage: model.triage.filter(isPr) } : {}), spaces };
}

// The number beside each tab; All has none.
export function filterCounts(model) {
  // totals.inflight counts a PR once even when its repo is in two spaces.
  const prs = model.needsYou.filter((x) => x.kind === "pr").length + (model.totals?.inflight ?? 0);
  return { all: null, needs: model.needsYou.length, prs };
}

// The filter a key picks: 1 2 3 a tab, ] the next and [ the one before (wrapping); null for other keys.
export function filterKey(key, current) {
  const direct = FILTERS.find((f) => f.hotkey === key);
  if (direct) return direct.key;
  const step = { "]": 1, "[": -1 }[key];
  if (!step) return null;
  const at = Math.max(0, FILTERS.findIndex((f) => f.key === current));
  return FILTERS[(at + step + FILTERS.length) % FILTERS.length].key;
}

// The rows that want you now: everything in Needs you, and any other non-bot row whose reason is
// urgent (a failing check, a conflict). Ids as boardTargets gives them.
export function urgentIds(model) {
  const out = (model.triage ?? model.needsYou).map((_, i) => `needs-${i}`);
  model.spaces.forEach((p, pi) => {
    p.inflight.forEach((x, i) => { if (URGENT_REASONS.has(x.reason)) out.push(`pr-${pi}-${i}`); });
    p.issues.forEach((x, i) => { if (URGENT_REASONS.has(x.reason)) out.push(`issue-${pi}-${i}`); });
  });
  return out;
}

// The selection after n (dir 1) or shift-n (dir -1): the next urgent row after the current one in list
// order, wrapping round; with none urgent the selection stays.
export function nextUrgent(ids, urgent, current, dir = 1) {
  const marks = new Set(urgent), hits = ids.filter((id) => marks.has(id));
  if (!hits.length) return current;
  const at = ids.indexOf(current);
  if (at < 0) return dir > 0 ? hits[0] : hits.at(-1);
  for (let k = 1; k <= ids.length; k++) {
    const id = ids[(at + dir * k + ids.length * k) % ids.length];
    if (marks.has(id)) return id;
  }
  return current;
}

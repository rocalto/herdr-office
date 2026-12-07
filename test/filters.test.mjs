import { test } from "node:test";
import assert from "node:assert/strict";
import { boardModel, boardTargets, parseOffice } from "../mods/office/rules.js";
import { FILTERS, filterModel, filterCounts, filterKey, urgentIds, nextUrgent } from "../mods/office/filters.js";

// Two spaces: Shop with a failing PR, a PR an agent is on, an issue and a bot PR; Docs with a
// conflicting PR. A blocked agent waits in Shop.
const office = { ...parseOffice("{}"), spaces: [
  { key: "s1", name: "Shop", short: "Shop", space: "s1", repos: ["a/shop"] },
  { key: "s2", name: "Docs", short: "Docs", space: "s2", repos: ["a/docs"] }] };
const pr = (repo, number, o = {}) => ({ number, title: `PR ${number}`, url: `https://github.com/${repo}/pull/${number}`, draft: false,
  branch: `b${number}`, mergeable: "MERGEABLE", checks: "PENDING", updatedAt: `2026-12-0${number % 9 + 1}T00:00:00Z`, ...o });
const board = { at: 0, ok: true, repos: {
  "a/shop": { found: true, name: "a/shop", prCount: 3, issueCount: 1,
    prs: [pr("a/shop", 1, { checks: "FAILURE" }), pr("a/shop", 2), pr("a/shop", 3, { bot: true, checks: "FAILURE" })],
    issues: [{ number: 9, title: "Bug", url: "https://github.com/a/shop/issues/9", updatedAt: "2026-12-01T00:00:00Z" }] },
  "a/docs": { found: true, name: "a/docs", prCount: 1, issueCount: 0, prs: [pr("a/docs", 4, { mergeable: "CONFLICTING", checks: "SUCCESS" })], issues: [] } } };
const places = [{ address: "t1", status: "blocked", name: "agent", space: "s1", repo: "a/shop", branch: "x", since: 0 }];
const model = boardModel({ office, board, places, now: 0 });
const ids = (m) => boardTargets(m).map((t) => t.id);

test("filterModel: All lists every row", () => {
  assert.deepEqual(ids(filterModel(model, "all")), ids(model));
  assert.deepEqual(ids(model), ["needs-0", "needs-1", "needs-2", "pr-0-0", "issue-0-0", "bot-0-0"]);
});

test("filterModel: Needs you keeps only what needs you", () => {
  assert.deepEqual(ids(filterModel(model, "needs")), ["needs-0", "needs-1", "needs-2"]);
  assert.deepEqual(filterModel(model, "needs").spaces, []);
});

test("filterModel: PRs drops issues and waiting agents, and spaces with no PRs", () => {
  const m = filterModel(model, "prs");
  assert.deepEqual(m.needsYou.map((x) => x.kind), ["pr", "pr"]);
  assert.deepEqual(ids(m), ["needs-0", "needs-1", "pr-0-0", "bot-0-0"]);
  assert.deepEqual(m.spaces.map((p) => p.name), ["Shop"]);
  // An unknown filter is All.
  assert.equal(filterModel(model, "nope"), model);
});

test("filterCounts: tab counts", () => {
  assert.deepEqual(filterCounts(model), { all: null, needs: 3, prs: 3 });
  // A repo in two spaces counts its PRs once.
  const twice = { ...office, spaces: [...office.spaces, { key: "s3", name: "Shop again", short: "Shop2", space: "s3", repos: ["a/shop"] }] };
  assert.equal(filterCounts(boardModel({ office: twice, board, places, now: 0 })).prs, 3);
});

test("filterKey: 1 2 3 pick a tab, [ and ] step through them, wrapping", () => {
  assert.deepEqual(FILTERS.map((f) => f.key), ["all", "needs", "prs"]);
  assert.equal(filterKey("2", "all"), "needs");
  assert.equal(filterKey("3", "all"), "prs");
  assert.equal(filterKey("]", "prs"), "all");
  assert.equal(filterKey("[", "all"), "prs");
  assert.equal(filterKey("]", undefined), "needs");
  assert.equal(filterKey("x", "all"), null);
});

test("nextUrgent: n walks needs-you, failing and conflicting rows, wrapping; shift goes back", () => {
  const list = ids(model), urgent = urgentIds(model);
  assert.deepEqual(urgent, ["needs-0", "needs-1", "needs-2"]);
  assert.equal(nextUrgent(list, urgent, null), "needs-0");
  assert.equal(nextUrgent(list, urgent, "needs-0"), "needs-1");
  assert.equal(nextUrgent(list, urgent, "pr-0-0"), "needs-0");      // past the last: back to the top
  assert.equal(nextUrgent(list, urgent, "needs-0", -1), "needs-2");
  assert.equal(nextUrgent(list, urgent, null, -1), "needs-2");
  assert.equal(nextUrgent(list, [], "pr-0-0"), "pr-0-0");             // nothing urgent: stay
  // Under a filter the ids are that filter's.
  const prs = filterModel(model, "prs");
  assert.equal(nextUrgent(ids(prs), urgentIds(prs), "needs-1"), "needs-0");
});

test("urgentIds: a space's own failing or conflicting row counts, a bot's never", () => {
  const m = { needsYou: [], spaces: [{ inflight: [{ reason: "checks failing" }, { reason: "draft" }], issues: [], bots: [{ reason: "checks failing", bot: true }] }] };
  assert.deepEqual(urgentIds(m), ["pr-0-0"]);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { panelState, findNode, IDS, firstLine, wallSummary, wallLayout, WALL_WIDTHS } from "../mods/office/rules.js";

const tree = (hidden, active) => ({ id: "office-root", type: "row", children: [
  { id: "office-main", type: "column", children: [] },
  { id: "office-panel", type: "column", hidden, children: [
    { id: "panel-header", type: "block" },
    { id: "office-panel-body", type: "stack", active, children: [] } ] } ] });

test("panelState reads hidden and the stack child", () => {
  assert.deepEqual(panelState(tree(true, "panel-terminal")), { open: false, view: "terminal" });
  assert.deepEqual(panelState(tree(false, "panel-board")), { open: true, view: "board" });
  assert.deepEqual(panelState(tree(false, undefined)), { open: true, view: "terminal" });
  // Herdr omits `hidden` on a shown node (spike S5).
  assert.deepEqual(panelState(tree(undefined, "panel-board")), { open: true, view: "board" });
  assert.deepEqual(panelState(null), { open: false, view: "terminal" });
  assert.deepEqual(panelState(tree(false, "panel-tab")), { open: true, view: "tab" });
  assert.deepEqual(panelState(tree(true, "panel-tab")), { open: false, view: "tab" });
  assert.equal(findNode(tree(false, "x"), IDS.body).type, "stack");
});

import { jumpAction } from "../mods/office/rules.js";
test("jumpAction opens only on a real jump", () => {
  assert.equal(jumpAction(undefined, "t2", ["t1", "t2"]), "none");  // first render
  assert.equal(jumpAction("t1", "t1", ["t1", "t2"]), "none");       // no change
  assert.equal(jumpAction("t1", null, ["t2"]), "none");             // nothing focused
  assert.equal(jumpAction("t1", "t2", ["t2"]), "none");             // t1 ended, Herdr fell back
  assert.equal(jumpAction("t1", "t2", ["t1", "t2"]), "open");       // Stream Deck / cmd-] jump
  assert.equal(jumpAction(null, "t3", ["t3"], { now: 5, deskStartAt: 1 }), "open"); // new agent from an empty desk
});

import { parseOffice, officeSpaces, repoFromRemote, cwdKey, isGithubUrl, placeAgents, classifyPr, boardModel, wallRows,
  formatAge, updatedLabel, fetchDue, buildQuery, parseGraphql } from "../mods/office/rules.js";

const R = "northwind/rowan-desktop";
const pr = (o = {}) => ({ number: 1, title: "t", url: `https://github.com/${R}/pull/1`, draft: false, branch: "feat/a",
  mergeable: "MERGEABLE", checks: "SUCCESS", updatedAt: "2026-12-01T00:00:00Z", ...o });
const place = (o = {}) => ({ address: "t1", status: "working", name: "x", space: "sA", spaceName: "Rowan", cwd: "/w/rd",
  branch: "feat/a", machine: null, repo: R, since: null, ...o });
const repo = (o = {}) => ({ found: true, name: null, prCount: 0, prs: [], issueCount: 0, issues: [], ...o });
const space = (id, index, name, folder, o = {}) => ({ id, index, name, named: true, folder, machine: null, tabs: [], ...o });
const office = { ...parseOffice(JSON.stringify({ name: "Northwind Inc." })), spaces: officeSpaces({
  spaces: [space("sA", 0, "Rowan", "/w/rd"), space("sB", 1, "Nook", "/w/nook")], repoOf: { "/w/rd": R, "/w/nook": "tessa/nook" } }) };
const NOW = Date.parse("2026-12-02T12:00:00Z");

test("green PR, nobody on it: ready; working agent on its branch: in flight; on another branch: ready", () => {
  assert.deepEqual(classifyPr(pr(), [R], []), { group: "ready", reason: "ready to merge" });
  assert.deepEqual(classifyPr(pr(), [R], [place()]), { group: "inflight", reason: "agent on it" });
  assert.equal(classifyPr(pr(), [R], [place({ branch: "other" })]).group, "ready");
  assert.equal(classifyPr(pr(), [R], [place({ status: "idle" })]).group, "ready");
  assert.equal(classifyPr(pr(), [R], [place({ status: "blocked" })]).group, "inflight");
});

test("failing checks or conflicts with nobody on it: stuck, drafts too; UNKNOWN is no conflict; running is in flight", () => {
  assert.deepEqual(classifyPr(pr({ checks: "FAILURE" }), [R], []), { group: "stuck", reason: "checks failing" });
  assert.deepEqual(classifyPr(pr({ checks: "ERROR" }), [R], []), { group: "stuck", reason: "checks failing" });
  assert.deepEqual(classifyPr(pr({ mergeable: "CONFLICTING" }), [R], []), { group: "stuck", reason: "conflicts" });
  assert.deepEqual(classifyPr(pr({ draft: true, checks: "FAILURE" }), [R], []), { group: "stuck", reason: "checks failing" });
  assert.deepEqual(classifyPr(pr({ mergeable: "UNKNOWN" }), [R], []), { group: "ready", reason: "ready to merge" });
  assert.deepEqual(classifyPr(pr({ checks: "PENDING" }), [R], []), { group: "inflight", reason: "checks running" });
  assert.deepEqual(classifyPr(pr({ draft: true }), [R], []), { group: "inflight", reason: "draft" });
  assert.deepEqual(classifyPr(pr({ checks: null }), [R], []), { group: "ready", reason: "ready to merge" });
});

test("an agent with no branch counts for every PR in its repo", () => {
  assert.equal(classifyPr(pr({ branch: "x" }), [R], [place({ branch: null })]).group, "inflight");
  assert.equal(classifyPr(pr({ branch: "y" }), [R], [place({ branch: null })]).group, "inflight");
  assert.equal(classifyPr(pr(), [R], [place({ branch: null, repo: "tessa/nook" })]).group, "ready");
});

test("remote URL forms map to the same repo; non-GitHub maps to nothing", () => {
  for (const u of ["git@github.com:Northwind/Rowan-Desktop.git", "git@github.com:northwind/rowan-desktop",
    "https://github.com/northwind/rowan-desktop", "https://github.com/NORTHWIND/rowan-desktop.git",
    "ssh://git@github.com/northwind/rowan-desktop", "ssh://git@github.com/northwind/rowan-desktop.git",
    "https://github.com/northwind/rowan-desktop/\n"])
    assert.equal(repoFromRemote(u), R, u);
  assert.equal(repoFromRemote("git@gitlab.com:northwind/rowan-desktop.git"), null);
  assert.equal(repoFromRemote("https://example.com/northwind/rowan-desktop"), null);
  assert.equal(repoFromRemote(""), null);
});

test("an agent in no listed space lands on Other; a sub-agent counts with its parent", () => {
  const places = placeAgents({
    agents: [{ address: "t1", pane: "p1", space: "sA", tab: "a", tab_name: "main", space_name: "S", status: "working" },
             { address: "t9", pane: "", space: "sA", tab: "a", tab_name: "sub", space_name: "S", status: "working" },
             { address: "t5", pane: "p5", space: "s9", tab: "b", tab_name: "elsewhere", space_name: "S", status: "idle" }],
    panes: [{ pane: "p1", terminal: "t1", cwd: "/w/rd", branch: "feat/a" }, { pane: "p5", terminal: "t5", cwd: "/tmp", branch: null }],
    terminals: [{ address: "t9", parent: "t1" }],
    spaces: [{ id: "sA", machine: null, tabs: [{ id: "a", changed_at: 5 }] }, { id: "s9", machine: null, tabs: [{ id: "b", changed_at: null }] }],
    repoOf: { "/w/rd": R, "/tmp": null } });
  assert.equal(places.find(p => p.address === "t9").repo, R);
  assert.equal(places.find(p => p.address === "t9").branch, "feat/a");
  assert.equal(places.find(p => p.address === "t1").since, 5);
  const m = boardModel({ office, board: undefined, places, now: NOW });
  assert.deepEqual(m.rows.find(r => r.name === "Rowan").dots.map(d => d.address), ["t1", "t9"]);
  const other = m.rows.at(-1);
  assert.equal(other.other, true);
  assert.deepEqual(other.dots.map(d => d.address), ["t5"]);
});

test("unplaceable agents land on Other", () => {   // Review Focus 3
  const places = placeAgents({
    agents: [{ address: "t2", pane: "p2", space: null, tab: "a", tab_name: "a", space_name: "S", status: "idle" },
             { address: "t3", pane: "", space: "s1", tab: "a", tab_name: "b", space_name: "S", status: "idle" }],
    panes: [{ pane: "p2", terminal: "t2", cwd: null, branch: null }], terminals: [], spaces: [], repoOf: {} });
  assert.deepEqual(places.map(p => p.repo), [null, null]);
  assert.deepEqual(boardModel({ office, board: undefined, places, now: NOW }).rows.at(-1).dots.length, 2);
});

test("eleven spaces on ten slots: the dimmed, last-listed one is dropped; one with a count is kept", () => {
  const rows = Array.from({ length: 11 }, (_, i) => ({ name: `P${i + 1}`, short: `P${i + 1}`, other: false, dots: [],
    needs: 0, inflight: 0, backlog: i === 10 ? 3 : 0, dim: i !== 10, notFound: [] }));
  rows.push({ name: "Other", short: "Other", other: true, dots: [], needs: 0, inflight: 0, backlog: 0, dim: true, notFound: [] });
  assert.deepEqual(wallRows(rows, 10).map(r => r.name), ["P1","P2","P3","P4","P5","P6","P7","P8","P9","P11"]);
  rows.at(-1).dots = [{ address: "t1", status: "idle" }];
  assert.deepEqual(wallRows(rows, 10).map(r => r.name), ["P1","P2","P3","P4","P5","P6","P7","P8","P11","Other"]);
});

test("a repo marked not found gives 'not found', and the other spaces are unaffected", () => {
  const board = { at: NOW, ok: true, error: null, repos: {
    [R]: repo({ prCount: 2, prs: [pr(), pr({ number: 2, checks: "PENDING" })], issueCount: 3,
      issues: [{ number: 7, title: "i", url: `https://github.com/${R}/issues/7`, updatedAt: "2026-11-30T00:00:00Z" }] }),
    "tessa/nook": repo({ found: false }) } };
  const m = boardModel({ office, board, places: [], now: NOW });
  const rowan = m.rows.find(r => r.name === "Rowan"), nook = m.rows.find(r => r.name === "Nook");
  assert.deepEqual([rowan.needs, rowan.inflight, rowan.backlog, rowan.notFound], [1, 1, 3, []]);
  assert.deepEqual([nook.needs, nook.inflight, nook.backlog, nook.notFound], [0, 0, 0, ["tessa/nook"]]);
  assert.deepEqual(m.spaces.find(p => p.name === "Nook").notFound, ["tessa/nook"]);
  assert.deepEqual(m.needsYou.map(i => [i.repo, i.number, i.reason]), [[R, 1, "ready to merge"]]);
});

test("blocked agents count as needing you", () => {
  const m = boardModel({ office, board: undefined, places: [place({ status: "blocked", since: 9, name: "deploy" })], now: NOW });
  assert.equal(m.rows.find(r => r.name === "Rowan").needs, 1);
  assert.deepEqual(m.needsYou.map(i => [i.kind, i.reason, i.title, i.address]), [["agent", "waiting on you", "deploy", "t1"]]);
});

test("renamed repo still matches", () => {   // Review Focus 2
  const board = { at: NOW, ok: true, error: null, repos: { [R]: repo({ name: "northwind/rowan", prs: [pr()], prCount: 1 }), "tessa/nook": repo() } };
  const m = boardModel({ office, board, places: [place({ repo: "northwind/rowan" })], now: NOW });
  const rowan = m.rows.find(r => r.name === "Rowan");
  assert.equal(rowan.dots.length, 1);
  assert.equal(rowan.inflight, 1);
});

test("more than fetched", () => {   // Review Focus 5
  const prs = Array.from({ length: 20 }, (_, i) => pr({ number: i + 1, draft: true }));
  const board = { at: NOW, ok: true, error: null, repos: { [R]: repo({ prCount: 26, prs }), "tessa/nook": repo() } };
  const p = boardModel({ office, board, places: [], now: NOW }).spaces.find(p => p.name === "Rowan");
  assert.equal(p.inflight.length, 5);
  assert.equal(p.inflightMore, 21);
  assert.ok(p.moreUrl.startsWith("https://github.com/pulls?q="));
  assert.equal(p.issuesMoreUrl, "https://github.com/issues?q=" + encodeURIComponent("is:open is:issue " + p.repos.map(r => "repo:" + r).join(" ")));
});

test("a broken office.json gives the fallback sign and an error line, no throw", () => {
  for (const text of ["{ not json", null, JSON.stringify({ refreshMinutes: 0 })]) {
    const o = parseOffice(text);
    assert.equal(o.ok, false);
    assert.equal(o.sign, "THE OFFICE");
    assert.match(o.error, /^office\.json: /);
    assert.deepEqual(o.spaces, []);
  }
  const ok = parseOffice(JSON.stringify({ name: "Northwind Inc.", sign: "NORTHWIND INC.", owners: ["Northwind"] }));
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.spaces, []);
  assert.deepEqual(ok.owners, ["northwind"]);
  assert.equal(parseOffice(JSON.stringify({ owners: ["a/b"] })).ok, false);
  assert.equal(ok.refreshMinutes, 5);
  assert.deepEqual(ok.colors, { accent: "#e2a465", board: "#fbfbf6", frame: "#6b3f1f" });
});

test("GitHub output: partial data parses, nothing parses as offline", () => {   // Review Focus 1
  const out = JSON.stringify({ data: { r0: { nameWithOwner: "Northwind/Rowan-Desktop",
    pullRequests: { totalCount: 1, nodes: [{ number: 4, title: "x".repeat(100), url: "https://github.com/northwind/rowan-desktop/pull/4",
      isDraft: false, headRefName: "b", mergeable: "UNKNOWN", updatedAt: "2026-12-01T00:00:00Z",
      commits: { nodes: [{ commit: { statusCheckRollup: null } }] } }] },
    issues: { totalCount: 0, nodes: [] } }, r1: null }, errors: [{ message: "Could not resolve to a Repository" }] });
  const g = parseGraphql(out, [R, "tessa/nook"]);
  assert.equal(g.ok, true);
  assert.equal(g.repos[R].prs[0].title.length, 80);
  assert.equal(g.repos[R].prs[0].checks, null);
  assert.equal(g.repos[R].name, R);
  assert.equal(g.repos["tessa/nook"].found, false);
  assert.deepEqual(parseGraphql("", [R]), { ok: false, error: "no data from GitHub" });
  assert.deepEqual(parseGraphql("gh: not logged in", [R]), { ok: false, error: "no data from GitHub" });
  assert.match(buildQuery([R, "tessa/nook"]), /r1: repository\(owner: "tessa", name: "nook"\) \{ \.\.\.repo \}/);
});

test("fetching: never while running or hidden, never faster than refreshMinutes after a failure", () => {
  const base = { now: NOW, lastAttempt: NOW - 60_000, at: NOW - 600_000, running: false, visible: true, refreshMinutes: 5 };
  assert.equal(fetchDue({ ...base, reason: "timer" }), false);                          // failed 1 min ago: wait
  assert.equal(fetchDue({ ...base, lastAttempt: NOW - 300_000, reason: "timer" }), true);
  assert.equal(fetchDue({ ...base, lastAttempt: NOW - 300_000, visible: false, reason: "timer" }), false);
  assert.equal(fetchDue({ ...base, running: true, reason: "manual" }), false);
  assert.equal(fetchDue({ ...base, reason: "manual" }), true);
  assert.equal(fetchDue({ ...base, lastAttempt: NOW - 30_000, reason: "board" }), false);
  assert.equal(fetchDue({ ...base, reason: "board" }), true);
  assert.equal(fetchDue({ ...base, at: NOW - 30_000, reason: "board" }), false);
  assert.equal(fetchDue({ ...base, lastAttempt: null, at: null, reason: "timer" }), true);
});

test("labels and small helpers", () => {
  assert.equal(formatAge(5 * 60_000), "5m");
  assert.equal(formatAge(2 * 3_600_000), "2h");
  assert.equal(formatAge(3 * 86_400_000 + 5), "3d");
  assert.equal(updatedLabel(undefined, NOW), "loading");
  assert.equal(updatedLabel({ at: NOW, ok: false, error: "x", repos: {} }, NOW), "offline");
  assert.equal(updatedLabel({ at: NOW - 10_000, ok: true, error: null, repos: {} }, NOW), "updated just now");
  assert.equal(updatedLabel({ at: NOW - 3 * 60_000, ok: true, error: null, repos: {} }, NOW), "updated 3 min ago");
  assert.equal(updatedLabel({ at: NOW - 60 * 60_000, ok: true, error: null, repos: {} }, NOW), "updated 1 h ago");
  assert.equal(updatedLabel({ at: NOW - 48 * 60 * 60_000, ok: true, error: null, repos: {} }, NOW), "updated 2 d ago");
  assert.equal(cwdKey("/w", null), "/w");
  assert.equal(cwdKey("/w", "vps"), "vps:/w");
  assert.equal(isGithubUrl("https://github.com/a/b/pull/1"), true);
  assert.equal(isGithubUrl("http://github.com/a"), false);
  assert.equal(isGithubUrl("https://github.com.evil.io/a"), false);
});

test("placeAgents tolerates missing inputs (shared values undefined at first start)", () => {
  assert.deepEqual(placeAgents({}), []);
  const places = placeAgents({ agents: [{ address: "t1", space: "s1", tab: "a", tab_name: "x", space_name: "S", status: "idle" }] });
  assert.deepEqual(places.map(p => [p.address, p.cwd, p.repo]), [["t1", null, null]]);
  const withPane = placeAgents({ agents: [{ address: "t1", space: "s1", tab: "a", tab_name: "x", space_name: "S", status: "idle" }],
    panes: [{ pane: "p1", terminal: "t1", cwd: "/w/rd", branch: null }] });
  assert.equal(withPane[0].repo, null);
});

test("a blocked agent on Other needs you but counts on no space row", () => {
  const m = boardModel({ office, board: undefined, places: [place({ status: "blocked", space: null, repo: null, since: 3, name: "loose" })], now: NOW });
  assert.deepEqual(m.needsYou.map(i => [i.kind, i.reason, i.title, i.address, i.repo]), [["agent", "waiting on you", "loose", "t1", null]]);
  assert.ok(m.rows.every(r => r.needs === 0));
  assert.equal(m.totals.needs, 1);                                  // still in the wall's "N need you"
  assert.deepEqual(m.rows.at(-1).dots, [{ address: "t1", status: "blocked" }]);
});


test("firstLine takes the first non-blank line, trimmed", () => {
  assert.equal(firstLine("\n  gh: not logged in \nmore"), "gh: not logged in");
  assert.equal(firstLine(""), "");
  assert.equal(firstLine(null), "");
  assert.equal(firstLine(new Error("boom\nstack")), "Error: boom");
});

test("wallSummary pluralises", () => {
  assert.equal(wallSummary({ needs: 1, inflight: 1 }), "1 needs you · 1 PR");
  assert.equal(wallSummary({ needs: 0, inflight: 2 }), "0 need you · 2 PRs");
  assert.equal(wallSummary({ needs: 3, inflight: 0 }), "3 need you · 0 PRs");
});

test("wall items never overlap the board, each other or the right edge", () => {
  // boardRight as the room computes it: 84 + compact (240) below 760 px, else 84 + full (385).
  for (const w of [500, 560, 640, 720, 820, 1100, 1331]) {
    const boardRight = 84 + (w < 760 ? 240 : 385), L = wallLayout(w, boardRight);
    const shown = Object.entries(L).filter(([, x]) => x != null).map(([k, x]) => ({ k, x, r: x + WALL_WIDTHS[k] }));
    for (const a of shown) {
      assert.ok(a.x >= boardRight + 8, `${w}: ${a.k} under the board`);
      assert.ok(a.r <= w - 8, `${w}: ${a.k} past the right edge`);
      for (const b of shown) if (a !== b) assert.ok(a.r <= b.x || b.r <= a.x, `${w}: ${a.k} overlaps ${b.k}`);
    }
    assert.notEqual(L.door, null, `${w}: the door is always there`);
  }
  // A wide room keeps everything but the left shelf (under the board), the door in the middle.
  const wide = wallLayout(1331, 84 + 385);
  assert.deepEqual(Object.keys(wide).filter((k) => wide[k] == null), ["shelfL"]);
  assert.equal(wide.door, 666 - 40);
  // The door gives way to the compact board, and what it would hit is hidden.
  const narrow = wallLayout(670, 84 + 240);
  assert.equal(narrow.door, 332);
});

import { panelEdges, repoLookupDue, remoteResult } from "../mods/office/rules.js";
test("panelEdges: keyboard follows the panel on edges only", () => {
  const closed = { open: false, view: "terminal" }, term = { open: true, view: "terminal" }, board = { open: true, view: "board" };
  const none = { focusAgent: false, focusTab: false, focusRoom: false, boardOpened: false };
  assert.deepEqual(panelEdges(undefined, closed), { ...none, focusRoom: true });           // first look, closed
  assert.deepEqual(panelEdges(undefined, term), none);                                     // first look, open
  assert.deepEqual(panelEdges(undefined, board), none);
  assert.deepEqual(panelEdges(closed, term), { ...none, focusAgent: true });               // opened on the terminal
  assert.deepEqual(panelEdges(term, board), { ...none, focusRoom: true, boardOpened: true });
  assert.deepEqual(panelEdges(board, term), { ...none, focusAgent: true });                // board -> terminal
  assert.deepEqual(panelEdges(closed, board), { ...none, focusRoom: true, boardOpened: true });
  assert.deepEqual(panelEdges(term, closed), { ...none, focusRoom: true });                // closed
  assert.deepEqual(panelEdges(board, closed), { ...none, focusRoom: true });
  for (const s of [closed, term, board]) assert.deepEqual(panelEdges(s, { ...s }), none); // unchanged
  assert.deepEqual(panelEdges({ open: false, view: "board" }, { open: false, view: "terminal" }), none); // hidden view swap
});

test("panelEdges: a panel revealed by focus loss never sends agent.focus", () => {
  const closed = { open: false, view: "terminal" }, term = { open: true, view: "terminal" }, board = { open: true, view: "board" };
  const none = { focusAgent: false, focusTab: false, focusRoom: false, boardOpened: false };
  // Revealed (deck jump already gave the agent the keyboard; a palette keeps its own; cmd-t's shell tab keeps it).
  assert.deepEqual(panelEdges(closed, term, { revealed: true }), none);
  // Every other route still focuses the agent: cmd-shift-o, rail, Terminal tab.
  assert.deepEqual(panelEdges(closed, term, { revealed: false }), { ...none, focusAgent: true });
  assert.deepEqual(panelEdges(closed, term, {}), { ...none, focusAgent: true });
  assert.deepEqual(panelEdges(board, term, { revealed: false }), { ...none, focusAgent: true });
  // revealed only touches focusAgent: closing and the board keep their edges.
  assert.deepEqual(panelEdges(term, closed, { revealed: true }), { ...none, focusRoom: true });
  assert.deepEqual(panelEdges(closed, board, { revealed: true }), { ...none, focusRoom: true, boardOpened: true });
});

test("repoLookupDue: failures retry after 2 min, no-origin re-checks after 10 min", () => {
  const now = 10_000_000;
  assert.equal(repoLookupDue({ stored: undefined, now }), true);                           // never asked
  assert.equal(repoLookupDue({ stored: undefined, now, failedAt: now - 60_000 }), false);  // failed a minute ago
  assert.equal(repoLookupDue({ stored: undefined, now, failedAt: now - 120_000 }), true);
  assert.equal(repoLookupDue({ stored: "a/b", now }), false);                              // a repo is final
  assert.equal(repoLookupDue({ stored: "a/b", now, checkedAt: now - 3_600_000 }), false);
  assert.equal(repoLookupDue({ stored: null, now, checkedAt: now - 300_000 }), false);     // no origin, checked 5 min ago
  assert.equal(repoLookupDue({ stored: null, now, checkedAt: now - 600_000 }), true);
  assert.equal(repoLookupDue({ stored: null, now }), true);                                // persisted from an earlier run
  assert.equal(repoLookupDue({ stored: null, now, checkedAt: now - 900_000, failedAt: now - 30_000 }), false);
});

test("remoteResult: no GitHub origin is null, a failed lookup is undefined", () => {
  assert.equal(remoteResult({ code: 0, stdout: "git@github.com:Northwind/Rowan.git\n", stderr: "" }), "northwind/rowan");
  assert.equal(remoteResult({ code: 0, stdout: "https://gitlab.com/a/b.git\n", stderr: "" }), null);
  assert.equal(remoteResult({ code: 2, stdout: "", stderr: "error: No such remote 'origin'" }), null);
  assert.equal(remoteResult({ code: 128, stdout: "", stderr: "fatal: not a git repository" }), null);
  assert.equal(remoteResult({ code: -1, stdout: "", stderr: "timed out" }), undefined);
  assert.equal(remoteResult(undefined), undefined);
});

test("a repo not yet in the fetched data is due on the timer, still not while running or hidden", () => {
  const base = { now: NOW, lastAttempt: NOW - 60_000, at: NOW - 60_000, running: false, visible: true, refreshMinutes: 5,
    reason: "timer", repos: [R, "tessa/nook"], fetched: { [R]: repo() } };
  assert.equal(fetchDue(base), true);                                                      // nook just added to office.json
  assert.equal(fetchDue({ ...base, fetched: { [R]: repo(), "tessa/nook": repo({ found: false }) } }), false);
  assert.equal(fetchDue({ ...base, running: true }), false);
  assert.equal(fetchDue({ ...base, visible: false }), false);
  assert.equal(fetchDue({ ...base, lastAttempt: NOW - 20_000 }), false);                   // tried 20 s ago: wait a minute
});

import { focusLossAction, DESK_START_MS } from "../mods/office/rules.js";
test("jumpAction: nothing -> an agent opens only for the room's own desk start in the last 15 s", () => {
  const now = 1_000_000;
  assert.equal(DESK_START_MS, 15_000);
  assert.equal(jumpAction(null, "t3", ["t3"]), "none");                                         // background start
  assert.equal(jumpAction(null, "t3", ["t3"], { now, deskStartAt: null }), "none");
  assert.equal(jumpAction(null, "t3", ["t3"], { now, deskStartAt: now - 3_000 }), "open");      // empty-desk click
  assert.equal(jumpAction(null, "t3", ["t3"], { now, deskStartAt: now - 15_000 }), "open");
  assert.equal(jumpAction(null, "t3", ["t3"], { now, deskStartAt: now - 15_001 }), "none");     // too long ago
  assert.equal(jumpAction("t1", "t2", ["t1", "t2"], { now, deskStartAt: null }), "open");       // jumps are unchanged
  assert.equal(jumpAction(undefined, "t2", ["t2"], { now, deskStartAt: now }), "none");         // first look
});

test("focusLossAction: the room losing the keyboard with the panel closed opens it on the focused agent", () => {
  const base = { prevRoomFocused: true, roomFocused: false, panelOpen: false, agent: "t1" };
  assert.equal(focusLossAction(base), "terminal");                                   // same-agent jump, palette
  assert.equal(focusLossAction({ ...base, agent: null }), "none");                   // no agent to show
  assert.equal(focusLossAction({ ...base, panelOpen: true }), "none");               // the panel took it
  assert.equal(focusLossAction({ ...base, prevRoomFocused: undefined }), "none");    // first look (start, reload)
  assert.equal(focusLossAction({ ...base, prevRoomFocused: false }), "none");        // never had it
  assert.equal(focusLossAction({ ...base, roomFocused: true }), "none");             // still has it
  assert.equal(focusLossAction({ ...base, prevRoomFocused: false, roomFocused: true }), "none"); // got it (close -> focusRoom)
  assert.equal(focusLossAction({ ...base, jumped: true }), "none");                  // already opened this tick
});

import { isBotAuthor, spaceCounts } from "../mods/office/rules.js";
test("bot authors: a Bot account or a [bot] login", () => {
  assert.equal(isBotAuthor({ login: "dependabot", __typename: "Bot" }), true);
  assert.equal(isBotAuthor({ login: "renovate[bot]", __typename: "User" }), true);
  assert.equal(isBotAuthor({ login: "sam", __typename: "User" }), false);
  assert.equal(isBotAuthor(null), false);
  assert.match(buildQuery([R]), /author \{ login __typename \}/);
  const node = (number, author) => ({ number, title: "t", url: "u", isDraft: false, headRefName: "b", mergeable: "MERGEABLE",
    updatedAt: "2026-12-01T00:00:00Z", author, commits: { nodes: [] } });
  const out = JSON.stringify({ data: { r0: { nameWithOwner: R, pullRequests: { totalCount: 3, nodes: [
    node(1, { login: "dependabot", __typename: "Bot" }), node(2, { login: "sam", __typename: "User" }), node(3, null)] },
    issues: { totalCount: 0, nodes: [] } } } });
  assert.deepEqual(parseGraphql(out, [R]).repos[R].prs.map(p => [p.number, p.bot]), [[1, true], [2, false], [3, false]]);
});

test("bot PRs get their own quiet list: never in needs you, in flight or the counts", () => {
  const bots = [pr({ number: 5, bot: true }), pr({ number: 6, bot: true, checks: "FAILURE" }),
    ...Array.from({ length: 5 }, (_, i) => pr({ number: 10 + i, bot: true, checks: "PENDING" }))];
  const board = { at: NOW, ok: true, error: null, repos: { [R]: repo({ prCount: 8, prs: [...bots, pr({ number: 7, draft: true })] }), "tessa/nook": repo() } };
  const m = boardModel({ office, board, places: [], now: NOW });
  assert.deepEqual(m.needsYou, []);
  const row = m.rows.find(r => r.name === "Rowan");
  assert.deepEqual([row.needs, row.inflight], [0, 1]);
  assert.deepEqual(m.totals, { needs: 0, inflight: 1 });
  const p = m.spaces.find(p => p.name === "Rowan");
  assert.deepEqual(p.inflight.map(i => i.number), [7]);
  assert.equal(p.bots.length, 5);
  assert.equal(p.botsMore, 2);
  assert.deepEqual(p.bots.slice(0, 2).map(i => [i.number, i.reason, i.bot]), [[5, "ready to merge", true], [6, "checks failing", true]]);
  assert.deepEqual(m.spaces.find(p => p.name === "Nook").bots, []);
});

test("spaceCounts: what sits beside a space heading, zeros marked", () => {
  assert.deepEqual(spaceCounts({ needs: 2, inflightCount: 0, issueCount: 3 }),
    [{ text: "2 need you", zero: false }, { text: "0 in flight", zero: true }, { text: "3 issues", zero: false }]);
  assert.deepEqual(spaceCounts({ needs: 1, inflightCount: 1, issueCount: 1 }).map(c => c.text), ["1 needs you", "1 in flight", "1 issue"]);
  const board = { at: NOW, ok: true, error: null, repos: { [R]: repo({ prCount: 2, prs: [pr(), pr({ number: 2 })], issueCount: 4 }), "tessa/nook": repo() } };
  const p = boardModel({ office, board, places: [], now: NOW }).spaces.find(p => p.name === "Rowan");
  assert.deepEqual([p.needs, p.inflightCount, p.issueCount], [2, 0, 4]);
});

// The repo's layout folder must match the live files (skipped where they don't exist, e.g. CI).
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
const LIVE = join(homedir(), ".config/herdr-app");
const REPO = new URL("../", import.meta.url);
const liveFiles = ["layouts/office.json", "layouts/office.svg", "keys.json"].map((f) => join(LIVE, f));
test("the repo's layout and keys match the live copies", { skip: !liveFiles.every(existsSync) && "no live Herdr config" }, () => {
  for (const f of ["layouts/office.json", "layouts/office.svg"])
    assert.ok(readFileSync(new URL(f, REPO)).equals(readFileSync(join(LIVE, f))), `${f} differs from the live copy`);
  const live = JSON.parse(readFileSync(join(LIVE, "keys.json"), "utf8"))["layout:office"];
  // Herdr's keys are per machine, as in Herdr's own defaults: keys.macos.json on a Mac, keys.json on Linux and Windows.
  const file = process.platform === "darwin" ? "keys.macos.json" : "keys.json";
  const raw = JSON.parse(readFileSync(new URL(file, REPO), "utf8"));
  assert.deepEqual(raw["layout:office"], live);
});

// ---- The tab block: a shell that holds the keyboard is shown ----
import { shellFollowAction, isShellPane, revealStep, REVEAL_MS } from "../mods/office/rules.js";

test("isShellPane: a terminal pane that is not an agent", () => {
  assert.equal(isShellPane({ pane: "p1", terminal: "t1", status: null, program: { agent: false } }), true);
  assert.equal(isShellPane({ pane: "p1", terminal: "t1", status: "idle", program: { agent: true } }), false);
  assert.equal(isShellPane({ pane: "p1", terminal: "t1", status: null, program: { agent: true } }), false); // an agent still starting
  assert.equal(isShellPane({ pane: "p1", terminal: null, mod: "files" }), false);                          // a mod pane
  assert.equal(isShellPane(undefined), false);
});

test("focusLossAction: with a shell holding the keyboard it reveals the tab block, agent or not", () => {
  const base = { prevRoomFocused: true, roomFocused: false, panelOpen: false, agent: "t1", shell: true };
  assert.equal(focusLossAction(base), "tab");
  assert.equal(focusLossAction({ ...base, agent: null }), "tab");            // no agent at all: the shell is still shown
  assert.equal(focusLossAction({ ...base, panelOpen: true }), "none");
  assert.equal(focusLossAction({ ...base, prevRoomFocused: undefined }), "none");
  assert.equal(focusLossAction({ ...base, jumped: true }), "none");
});

test("shellFollowAction: the keyboard moving to a shell shows its tab", () => {
  const base = { prevTerminal: "t1", terminal: "t9", shell: true, open: true, view: "terminal" };
  assert.equal(shellFollowAction(base), "tab");                                   // cmd-t with the panel on an agent
  assert.equal(shellFollowAction({ ...base, view: "board" }), "tab");             // or on the board
  assert.equal(shellFollowAction({ ...base, open: false }), "tab");               // or closed
  assert.equal(shellFollowAction({ ...base, open: false, view: "tab" }), "tab");  // closed with the tab block selected
  assert.equal(shellFollowAction({ ...base, view: "tab" }), "none");              // already showing the tab
  assert.equal(shellFollowAction({ ...base, shell: false }), "none");             // moved to an agent: the jump rule's job
  assert.equal(shellFollowAction({ ...base, terminal: "t1" }), "none");           // nothing moved
  assert.equal(shellFollowAction({ ...base, terminal: null }), "none");
  assert.equal(shellFollowAction({ ...base, prevTerminal: undefined }), "none");  // first look (start, reload)
  assert.equal(shellFollowAction({ ...base, prevTerminal: null }), "tab");        // from a mod pane or nothing
});

test("panelEdges: the tab block gets the keyboard when the user opens it, not when a rule revealed it", () => {
  const closed = { open: false, view: "tab" }, tab = { open: true, view: "tab" }, term = { open: true, view: "terminal" }, board = { open: true, view: "board" };
  const none = { focusAgent: false, focusTab: false, focusRoom: false, boardOpened: false };
  assert.deepEqual(panelEdges(term, tab), { ...none, focusTab: true });           // the header's Tab tab
  assert.deepEqual(panelEdges(board, tab), { ...none, focusTab: true });
  assert.deepEqual(panelEdges(closed, tab), { ...none, focusTab: true });         // cmd-shift-o reopening on it
  assert.deepEqual(panelEdges(term, tab, { revealed: true }), none);              // cmd-t: the shell already has the keyboard
  assert.deepEqual(panelEdges(closed, tab, { revealed: true }), none);
  assert.deepEqual(panelEdges(tab, term), { ...none, focusAgent: true });         // back to the agent
  assert.deepEqual(panelEdges(tab, closed), { ...none, focusRoom: true });        // closing takes the keyboard
  assert.deepEqual(panelEdges(tab, board), { ...none, focusRoom: true, boardOpened: true });
  assert.deepEqual(panelEdges(tab, { ...tab }), none);
  assert.deepEqual(panelEdges(undefined, tab), none);                             // first look, open
});

test("revealStep: a reveal stays marked until its view shows or REVEAL_MS passes", () => {
  const at = 1_000, term = { open: true, view: "terminal" }, tab = { open: true, view: "tab" }, closed = { open: false, view: "terminal" };
  assert.deepEqual(revealStep(null, term, at), { revealed: false, keep: false });
  assert.deepEqual(revealStep({ at, view: "terminal" }, closed, at), { revealed: true, keep: true });        // layout not applied yet
  assert.deepEqual(revealStep({ at, view: "terminal" }, term, at + 250), { revealed: true, keep: false });   // shown: this edge consumes it
  assert.deepEqual(revealStep({ at, view: "tab" }, term, at), { revealed: true, keep: true });               // panel open on another view: wait for the switch
  assert.deepEqual(revealStep({ at, view: "tab" }, tab, at + 250), { revealed: true, keep: false });
  assert.deepEqual(revealStep({ at, view: "tab" }, term, at + REVEAL_MS + 1), { revealed: false, keep: false });
});

import { shellMoved } from "../mods/office/rules.js";
test("shellMoved: Herdr's focus really moved to a shell, so it is handed the keyboard (a palette moves nothing)", () => {
  assert.equal(shellMoved({ prevTerminal: "t1", terminal: "t9", shell: true }), true);    // cmd-t, a split
  assert.equal(shellMoved({ prevTerminal: null, terminal: "t9", shell: true }), true);
  assert.equal(shellMoved({ prevTerminal: "t9", terminal: "t9", shell: true }), false);   // palette over a shell: nothing moved
  assert.equal(shellMoved({ prevTerminal: "t1", terminal: "t2", shell: false }), false);  // moved to an agent
  assert.equal(shellMoved({ prevTerminal: "t1", terminal: null, shell: false }), false);
  assert.equal(shellMoved({ prevTerminal: undefined, terminal: "t9", shell: true }), false); // first look
});

test("jumpAction: with a shell focused, the agent changing is Herdr's fallback to the first agent, not a jump", () => {
  assert.equal(jumpAction("t28", "t1", ["t1", "t28"], { shell: true }), "none");   // cmd-t while on t28: Herdr reports t1
  assert.equal(jumpAction("t28", "t1", ["t1", "t28"], { shell: false }), "open");  // a real jump lands on the agent
  assert.equal(jumpAction(null, "t3", ["t3"], { now: 5, deskStartAt: 1, shell: true }), "none");
});

import { overlaysFromStatus, revealFocusAction } from "../mods/office/rules.js";
test("overlaysFromStatus: the overlays `herdr-app status` lists, null when it can't be read", () => {
  assert.deepEqual(overlaysFromStatus('{"agent":"t1","overlays":[]}'), []);
  assert.deepEqual(overlaysFromStatus('{"agent":"t1","overlays":["frame-palette"]}'), ["frame-palette"]);
  assert.equal(overlaysFromStatus('{"agent":"t1"}'), null);          // no such field: don't guess
  assert.equal(overlaysFromStatus("not json"), null);
  assert.equal(overlaysFromStatus(""), null);
  assert.equal(overlaysFromStatus(undefined), null);
});

test("revealFocusAction: after a reveal, what it shows gets the keyboard only when no overlay is up", () => {
  assert.equal(revealFocusAction({ overlays: [], view: "terminal" }), "terminal");            // a deck jump to the same agent
  assert.equal(revealFocusAction({ overlays: [], view: "tab" }), "tab");
  assert.equal(revealFocusAction({ overlays: ["frame-palette"], view: "terminal" }), "none"); // the palette keeps the keyboard
  assert.equal(revealFocusAction({ overlays: null, view: "terminal" }), "none");              // status unreadable: touch nothing
});

import { boardTargets, moveSelection, parseOffice as parse } from "../mods/office/rules.js";

test("boardTargets lists what the board panel opens, in its order, under its row ids", () => {
  const item = (kind, n) => ({ kind, url: `u${n}`, address: kind === "agent" ? `t${n}` : undefined });
  const model = { needsYou: [item("agent", 1), item("pr", 2)], spaces: [
    { inflight: [item("pr", 3)], inflightMore: 2, moreUrl: "more0", issues: [item("issue", 4)], issuesMore: 0, issuesMoreUrl: "im0",
      bots: [item("pr", 5)], botsMore: 1 },
    { inflight: [], inflightMore: 0, moreUrl: "more1", issues: [], issuesMore: 3, issuesMoreUrl: "im1", bots: [], botsMore: 0 } ] };
  assert.deepEqual(boardTargets(model), [
    { id: "needs-0", address: "t1", url: null }, { id: "needs-1", address: null, url: "u2" },
    { id: "pr-0-0", address: null, url: "u3" }, { id: "pr-more-0", address: null, url: "more0" },
    { id: "issue-0-0", address: null, url: "u4" }, { id: "bot-0-0", address: null, url: "u5" },
    { id: "bot-more-0", address: null, url: "more0" }, { id: "issue-more-1", address: null, url: "im1" } ]);
});

test("moveSelection steps and stops at the ends, and restarts when the selection is gone", () => {
  const ids = ["a", "b", "c"];
  assert.equal(moveSelection(ids, "a", 1), "b");
  assert.equal(moveSelection(ids, "c", 1), "c");
  assert.equal(moveSelection(ids, "a", -1), "a");
  assert.equal(moveSelection(ids, null, 1), "a");
  assert.equal(moveSelection(ids, "gone", -1), "c");
  assert.equal(moveSelection([], "a", 1), null);
});

test("parseOffice reads motion: full by default, reduced on request, anything else is an error", () => {
  const base = {};
  assert.equal(parse(JSON.stringify(base)).motion, "full");
  assert.equal(parse(JSON.stringify({ ...base, motion: "reduced" })).motion, "reduced");
  const bad = parse(JSON.stringify({ ...base, motion: "slow" }));
  assert.equal(bad.ok, false);
  assert.equal(bad.motion, "full");
});

import { spaceIndex, topicSlug, topicSearches, buildTopicQuery, parseTopics, SEARCH_MAX } from "../mods/office/rules.js";
test("spaceIndex is the agent's space, or nothing", () => {
  const office = { spaces: [{ name: "A", space: "s1", repos: [] }, { name: "B", space: "s2", repos: ["o/b"] }] };
  assert.equal(spaceIndex({ space: "s2", repo: "o/zzz" }, office), 1);
  assert.equal(spaceIndex({ space: "s3", repo: "o/b" }, office), null);
  assert.equal(spaceIndex({ space: null }, office), null);
});

test("officeSpaces: Herdr order, repos from folder, terminals and topics (named spaces only)", () => {
  const ps = officeSpaces({
    spaces: [space("s2", 1, "Tall Pines", "/w/tn", { tabs: [{ id: "a" }, { id: "b" }] }),
             space("s1", 0, "nook", "/w/nook", { named: false, tabs: [{ id: "c" }] }),
             space("s3", 2, "Remote", "/r/x", { machine: "box", tabs: [{ id: "d" }] })],
    panes: [{ tab: "a", cwd: "/w/tn-api" }, { tab: "b", cwd: "/w/tn" }, { tab: "c", cwd: "/tmp" }, { tab: "d", cwd: "/r/y" }],
    repoOf: { "/w/tn": "r/tn", "/w/tn-api": "R/TN-API", "/w/nook": "t/nook", "/tmp": null, "box:/r/y": "r/y", "/r/y": "wrong/y" },
    topicRepos: { "tall-pines": ["r/tn-site", "r/tn"], nook: ["t/other"] } });
  assert.deepEqual(ps.map(p => [p.key, p.name, p.repos]), [
    ["s:s1", "nook", ["t/nook"]],
    ["s:s2", "Tall Pines", ["r/tn", "r/tn-api", "r/tn-site"]],
    ["s:s3", "Remote", ["r/y"]]]);
  assert.equal(ps[2].machine, "box");
});

test("topics: slug, query and parse; a refused search is left out", () => {
  assert.equal(topicSlug("Tall Pines"), "tall-pines");
  assert.equal(topicSlug("  Northwind site!! "), "northwind-site");
  assert.equal(topicSlug("***"), "");
  const q = buildTopicQuery([{ slug: "nook", owners: ["northwind", "tessa"] }, { slug: "tall-pines", owners: ["northwind"] }]);
  assert.match(q, /t0: search\(query: "topic:nook user:northwind user:tessa fork:true", type: REPOSITORY/);
  assert.match(q, /t1: search\(query: "topic:tall-pines user:northwind fork:true"/);
  const out = JSON.stringify({ data: { t0: { nodes: [{ nameWithOwner: "Tessa/Nook" }, {}] }, t1: null } });
  assert.deepEqual(parseTopics(out, ["nook", "tall-pines"]), { nook: ["tessa/nook"] });
  assert.equal(parseTopics("nope", ["nook"]), null);
});

test("topicSearches: office owners plus the space's own repo owners, never other spaces', within GitHub's length", () => {
  const list = [
    { topic: "docs", repos: ["acme/site"] },
    { topic: null, repos: ["vercel/next.js"] },          // an unnamed space: no search, and its owner stays out
    { topic: "rowan", repos: ["northwind/a", "tessa/b", "northwind/c"] },
    { topic: "empty", repos: [] }];
  assert.deepEqual(topicSearches({ owners: [] }, list), [
    { slug: "docs", owners: ["acme"] }, { slug: "rowan", owners: ["northwind", "tessa"] }]);
  assert.deepEqual(topicSearches({ owners: ["me"] }, list).map(x => [x.slug, x.owners]),
    [["docs", ["me", "acme"]], ["rowan", ["me", "northwind", "tessa"]], ["empty", ["me"]]]);
  const many = Array.from({ length: 40 }, (_, i) => `owner-number-${i}/x`);
  const [big] = topicSearches({ owners: ["first"] }, [{ topic: "big", repos: many }]);
  assert.equal(big.owners[0], "first");
  assert.ok(big.owners.length < 40);
  assert.ok(`topic:big ${big.owners.map(o => "user:" + o).join(" ")} fork:true`.length <= SEARCH_MAX);
});

test("a repo in two spaces counts on both rows but needs you once", () => {
  const two = { ...office, spaces: officeSpaces({ spaces: [space("sA", 0, "Rowan", "/w/rd"), space("sC", 1, "Ops", "/w/rd")], repoOf: { "/w/rd": R } }) };
  const board = { at: NOW, ok: true, error: null, repos: { [R]: repo({ prCount: 2, prs: [pr(), pr({ number: 2, checks: "PENDING" })] }) } };
  const m = boardModel({ office: two, board, places: [], now: NOW });
  assert.deepEqual(m.rows.filter(r => !r.other).map(r => [r.name, r.needs, r.inflight]), [["Rowan", 1, 1], ["Ops", 1, 1]]);
  assert.equal(m.needsYou.length, 1);
  assert.deepEqual(m.totals, { needs: 1, inflight: 1 });
});

import { spaceZones, zoneFolder } from "../mods/office/rules.js";
const zOffice = { spaces: officeSpaces({ spaces: [space("sN", 0, "Nook", "/home/nook"), space("sA", 1, "Alder", ""), space("sQ", 2, "Quiet", "")] }) };
const pl = (address, sp, cwd = null, machine = null) => ({ address, space: sp, repo: null, cwd, machine, status: "idle" });

test("spaceZones: one per space in order, empty ones too, keyed by space, Other last", () => {
  const z = spaceZones({ office: zOffice,
    places: [pl("t1", "sA"), pl("t2", "sN"), pl("t3", null), pl("t4", "sA"), pl("t5", "sN")] });
  assert.deepEqual(z.map(x => [x.key, x.name, x.index, x.addresses]), [
    ["s:sN", "Nook", 0, ["t2", "t5"]], ["s:sA", "Alder", 1, ["t1", "t4"]], ["s:sQ", "Quiet", 2, []], ["other", "Other", null, ["t3"]]]);
  assert.equal(z[0].space, "sN");
});

test("spaceZones: no spaces and no agents still gives one nameless zone", () => {
  assert.deepEqual(spaceZones({ office: { spaces: [] }, places: [] }).map(x => [x.key, x.name, x.addresses]), [["other", "", []]]);
});

test("zoneFolder: focused first, then first with a cwd, the space's machine only, else the space folder; none for Other", () => {
  const places = [pl("t1", "sN", null), pl("t2", "sN", "/s/nook"), pl("t3", "sN", "/s/nook-wt")];
  const [nook, aur] = spaceZones({ office: zOffice, places });
  assert.equal(zoneFolder(nook, places), "/s/nook");
  assert.equal(zoneFolder(nook, places, { focused: "t3" }), "/s/nook-wt");
  assert.equal(zoneFolder(nook, places, { focused: "t9" }), "/s/nook");
  assert.equal(zoneFolder(nook, places, { machine: "box" }), "/s/nook");   // the space's machine, not the active one
  assert.equal(zoneFolder(nook, []), "/home/nook");                          // an empty space: its own folder
  assert.equal(zoneFolder(aur, []), null);
  const remote = { key: "x", index: 0, space: "s", machine: "box", folder: null, addresses: ["t4", "t5"] };
  assert.equal(zoneFolder(remote, [pl("t5", "s", "/here", null), pl("t4", "s", "/r/nook", "box")]), "/r/nook");
  assert.equal(zoneFolder({ key: "other", index: null, addresses: ["t2"] }, places), null);
});

import { agentContext } from "../mods/office/rules.js";
test("agentContext names the space, Other, or nothing", () => {
  const office = { spaces: [{ name: "Nook", space: "sN", repos: [] }] };
  const places = [{ address: "t1", space: "sN", repo: null, name: "#1 kit", status: "working", branch: "feat/kit" },
                  { address: "t2", space: "s9", repo: null, name: "2", status: "idle", branch: null }];
  assert.deepEqual(agentContext({ office, places, address: "t1" }), { space: "Nook", name: "#1 kit", status: "working", branch: "feat/kit" });
  assert.equal(agentContext({ office, places, address: "t2" }).space, "Other");
  assert.equal(agentContext({ office, places, address: "t9" }), null);
});

import { officeLook } from "../mods/office/rules.js";

test("officeLook follows the clock unless the room light is set to day", () => {
  assert.equal(officeLook({ hour: 12 }).mood, "day");
  assert.equal(officeLook({ hour: 17 }).mood, "dusk");
  assert.equal(officeLook({ hour: 19 }).mood, "night");
  assert.equal(officeLook({ hour: 3 }).mood, "night");
  assert.equal(officeLook({ hour: 6 }).mood, "day");
  assert.equal(officeLook({ hour: 22, options: { room_light: "clock" } }).mood, "night");
  assert.equal(officeLook({ hour: 22, options: { room_light: "day" } }).mood, "day");
});

test("officeLook is calm when the layout option or office.json asks for reduced motion", () => {
  assert.equal(officeLook({}).calm, false);
  assert.equal(officeLook({ options: { motion: "reduced" } }).calm, true);
  assert.equal(officeLook({ motion: "reduced" }).calm, true);
  assert.equal(officeLook({ options: { motion: "full" }, motion: "reduced" }).calm, true);
});

test("officeLook is dark unless Herdr says the appearance is light", () => {
  assert.equal(officeLook({}).dark, true);
  assert.equal(officeLook({ dark: true }).dark, true);
  assert.equal(officeLook({ dark: false }).dark, false);
});

import { folderName } from "../mods/office/rules.js";
test("folderName: the last part of a folder, for a new space's name", () => {
  assert.equal(folderName("/Users/t/SRC/nook"), "nook");
  assert.equal(folderName("/Users/t/SRC/5-a-side/"), "5-a-side");
  assert.equal(folderName("C:\\work\\alder"), "alder");
  assert.equal(folderName("/"), "");
  assert.equal(folderName(null), "");
});

import { agentName } from "../mods/office/rules.js";
test("agentName: a named tab, else the pane's name, else repo (and branch off main), else the folder", () => {
  assert.equal(agentName({ tabName: "kit", tabNamed: true, repo: "tessa/nook", branch: "feat/x" }), "kit");
  assert.equal(agentName({ tabName: "2", tabNamed: false, paneName: "reviewer", repo: "tessa/nook" }), "reviewer");
  assert.equal(agentName({ tabName: "2", tabNamed: false, repo: "tessa/nook", branch: "main" }), "nook");
  assert.equal(agentName({ tabName: "2", tabNamed: false, repo: "tessa/nook", branch: "feat/kit" }), "nook · feat/kit");
  assert.equal(agentName({ tabName: "2", tabNamed: false, cwd: "/Users/t/SRC/5-a-side", branch: "master" }), "5-a-side");
  assert.equal(agentName({ tabName: "3", tabNamed: false }), "Tab 3");
  // Older Herdr without `named`: a tab called by its number counts as unnamed.
  assert.equal(agentName({ tabName: "4", repo: "o/r" }), "r");
  assert.equal(agentName({ tabName: "deploy", repo: "o/r" }), "deploy");
});

test("placeAgents names each agent, numbering repeats so no two read the same", () => {
  const spaces = [{ id: "s1", machine: null, tabs: [{ id: "a", named: false }, { id: "b", named: false }, { id: "c", named: true }] }];
  const panes = [{ terminal: "t1", tab: "a", cwd: "/w/nook", branch: "main" }, { terminal: "t2", tab: "b", cwd: "/w/nook", branch: "main" },
    { terminal: "t3", tab: "c", cwd: "/w/nook", branch: "main" }];
  const agents = [{ address: "t1", tab: "a", tab_name: "1", space: "s1" }, { address: "t2", tab: "b", tab_name: "2", space: "s1" },
    { address: "t3", tab: "c", tab_name: "nook", space: "s1" }];
  const names = placeAgents({ agents, panes, spaces, repoOf: { "/w/nook": "tessa/nook" } }).map(p => p.name);
  assert.deepEqual(names, ["nook", "nook 2", "nook"]);
});

// ---- Fleet triage, stalled agents, sub-agent rollups ----
import { rankNeedsYou, TRIAGE_WEIGHTS } from "../mods/office/rules.js";

const MIN = 60_000;
const agentItem = (address, ts, space = null) => ({ kind: "agent", repo: null, number: null, title: address, url: null, ts,
  reason: "waiting on you", address, space });
const prItem = (n, ts) => ({ kind: "pr", repo: R, number: n, title: "t", url: `https://github.com/${R}/pull/${n}`, ts, reason: "ready to merge" });

test("rankNeedsYou puts the longest-blocked agent first when no space has signals", () => {
  const T = 1_000 * MIN;
  const out = rankNeedsYou([agentItem("t1", T - 5 * MIN), agentItem("t2", T - 20 * MIN)], { now: T });
  assert.deepEqual(out.map(i => i.address), ["t2", "t1"]);
  assert.deepEqual(out.map(i => i.urgency), [20 * MIN, 5 * MIN]);
});

test("rankNeedsYou lifts an agent whose space has failing checks or conflicts, then ready PRs", () => {
  const T = 1_000 * MIN;
  const signals = { "s:stuck": { stuck: 1, ready: 0 }, "s:ready": { stuck: 0, ready: 2 } };
  const out = rankNeedsYou([agentItem("calm", T - 25 * MIN, "s:calm"), agentItem("ready", T - 5 * MIN, "s:ready"),
    agentItem("stuck", T - 5 * MIN, "s:stuck")], { now: T, signals });
  // 5 min + stuck bonus (30 min) > 25 min > 5 min + ready bonus (10 min)
  assert.deepEqual(out.map(i => i.address), ["stuck", "calm", "ready"]);
  assert.equal(TRIAGE_WEIGHTS.stuckMs, 30 * MIN);
  assert.equal(TRIAGE_WEIGHTS.readyMs, 10 * MIN);
  assert.equal(out[0].urgency, 35 * MIN);
});

test("rankNeedsYou breaks ties deterministically and keeps PRs after agents, oldest first", () => {
  const T = 1_000 * MIN;
  const items = [prItem(2, T - 1 * MIN), agentItem("tb", T - 5 * MIN), prItem(1, T - 9 * MIN), agentItem("ta", T - 5 * MIN),
    agentItem("tn", null)];
  const a = rankNeedsYou(items, { now: T }).map(i => i.address ?? i.number);
  const b = rankNeedsYou([...items].reverse(), { now: T }).map(i => i.address ?? i.number);
  assert.deepEqual(a, ["ta", "tb", "tn", 1, 2]);   // equal urgency -> address; unknown wait last among agents
  assert.deepEqual(b, a);
  assert.equal(rankNeedsYou(items, { now: T }).find(i => i.number === 1).urgency, null);
});

test("rankNeedsYou does not mutate its input and tolerates nothing", () => {
  const items = [agentItem("t1", 0)];
  rankNeedsYou(items, { now: 10 });
  assert.equal("urgency" in items[0], false);
  assert.deepEqual(rankNeedsYou(), []);
});

test("boardModel ranks a triage list: a blocked agent in a space with failing checks beats a longer wait elsewhere", () => {
  const board = { at: NOW, ok: true, error: null, repos: {
    [R]: repo({ prCount: 1, prs: [pr({ checks: "FAILURE", branch: "feat/x" })] }), "tessa/nook": repo() } };
  const places = [
    place({ address: "nook", space: "sB", status: "blocked", since: NOW - 20 * MIN, repo: "tessa/nook", branch: "main", name: "nook" }),
    place({ address: "rd", space: "sA", status: "blocked", since: NOW - 5 * MIN, name: "rd" }),
    place({ address: "lost", space: "s9", status: "blocked", since: NOW - 1 * MIN, name: "lost" }) ];
  const m = boardModel({ office, board, places, now: NOW });
  // needsYou keeps its old order (longest wait first, PR by its own time).
  assert.deepEqual(m.needsYou.map(i => i.address ?? i.number), [1, "nook", "rd", "lost"]);
  assert.deepEqual(m.triage.map(i => i.address ?? i.number), ["rd", "nook", "lost", 1]);
  assert.equal(m.triage[0].urgency, 35 * MIN);
  assert.deepEqual(m.totals, { needs: 4, inflight: 0 });
  // The space summary carries the signals it was ranked by.
  assert.deepEqual(m.spaces.map(s => [s.name, s.stuck, s.ready]), [["Rowan", 1, 0], ["Nook", 0, 0]]);
});

import { detectStalledAgents, STALL_MS } from "../mods/office/rules.js";

test("detectStalledAgents flags a working agent with no transition past the threshold", () => {
  const T = 1_000 * MIN;
  const agents = [
    { address: "old", status: "working", since: T - 31 * MIN },
    { address: "fresh", status: "working", since: T - 5 * MIN },
    { address: "edge", status: "working", since: T - 30 * MIN },           // exactly at the threshold: not yet
    { address: "busy", status: "working", since: T - 60 * MIN, activityAt: T - 1 * MIN },  // recent activity counts
    { address: "wait", status: "blocked", since: T - 90 * MIN },           // blocked is not stalled
    { address: "done", status: "done", since: T - 90 * MIN },
    { address: "idle", status: "idle", since: T - 90 * MIN },
    { address: "unknown", status: "working", since: null } ];              // no time known: never flagged
  assert.deepEqual(detectStalledAgents(agents, T, 30 * MIN), [{ address: "old", stalledMs: 31 * MIN }]);
});

test("detectStalledAgents orders longest stall first, ties by address, and falls back to STALL_MS", () => {
  const T = 1_000 * MIN;
  const agents = [{ address: "b", status: "working", since: T - 40 * MIN }, { address: "a", status: "working", since: T - 40 * MIN },
    { address: "c", status: "working", since: T - 90 * MIN }];
  assert.deepEqual(detectStalledAgents(agents, T, 30 * MIN).map(s => s.address), ["c", "a", "b"]);
  assert.equal(STALL_MS, 15 * MIN);
  assert.deepEqual(detectStalledAgents([{ address: "x", status: "working", since: T - 16 * MIN }], T).map(s => s.address), ["x"]);
  assert.deepEqual(detectStalledAgents([{ address: "x", status: "working", since: T - 16 * MIN }], T, -1).map(s => s.address), ["x"]);
  assert.deepEqual(detectStalledAgents(undefined, T), []);
});

test("stalled agents never count as needing you", () => {
  const places = [place({ status: "working", since: NOW - 120 * MIN }), place({ address: "t2", status: "blocked", since: NOW - 2 * MIN })];
  const before = boardModel({ office, board: undefined, places, now: NOW });
  assert.equal(detectStalledAgents(places, NOW, 30 * MIN).length, 1);
  assert.equal(places[0].status, "working");   // the detector changes nothing
  const after = boardModel({ office, board: undefined, places, now: NOW });
  assert.deepEqual([after.totals.needs, after.rows[0].needs, after.needsYou.length], [1, 1, 1]);
  assert.deepEqual(after.totals, before.totals);
});

test("placeAgents rolls sub-agents up onto their parent worker", () => {
  const agent = (address, status, o = {}) => ({ address, space: "sA", tab: "a", tab_name: address, space_name: "S", status, ...o });
  const places = placeAgents({
    agents: [agent("t1", "working"), agent("s1", "working"), agent("s2", "blocked"), agent("s3", "done"), agent("g1", "blocked"),
      agent("t2", "idle")],
    panes: [{ terminal: "t1", tab: "a", cwd: "/w/rd", branch: "feat/a" }, { terminal: "t2", tab: "a", cwd: "/w/rd", branch: "main" }],
    terminals: [{ address: "s1", parent: "t1" }, { address: "s2", parent: "t1" }, { address: "s3", parent: "t1" },
      { address: "g1", parent: "s1" }],   // a sub-agent's own sub-agent rolls up to the worker too
    spaces: [{ id: "sA", machine: null, tabs: [] }], repoOf: { "/w/rd": R } });
  const by = Object.fromEntries(places.map(p => [p.address, p]));
  assert.deepEqual(by.t1.subAgents, { total: 4, active: 1, blocked: 2 });
  assert.equal(by.t1.parent, null);
  assert.equal(by.s1.parent, "t1");
  assert.equal(by.g1.parent, "s1");
  assert.deepEqual(by.s1.subAgents, { total: 1, active: 0, blocked: 1 });
  assert.deepEqual(by.t2.subAgents, { total: 0, active: 0, blocked: 0 });
  assert.equal(by.g1.repo, R);   // a grandchild still finds the worker's pane
});

test("placeAgents survives a parent loop and a parent that isn't an agent", () => {
  const agent = (address) => ({ address, space: "sA", tab: "a", tab_name: address, space_name: "S", status: "working" });
  const places = placeAgents({ agents: [agent("a"), agent("b"), agent("c")],
    terminals: [{ address: "a", parent: "b" }, { address: "b", parent: "a" }, { address: "c", parent: "shell" }] });
  assert.deepEqual(places.map(p => [p.address, p.parent, p.subAgents.total]), [["a", "b", 1], ["b", "a", 1], ["c", "shell", 0]]);
});

test("each space summary counts its active and blocked sub-agents", () => {
  const places = [place({ address: "t1" }), place({ address: "s1", parent: "t1", status: "working" }),
    place({ address: "s2", parent: "t1", status: "blocked", since: NOW - MIN }),
    place({ address: "n1", space: "sB", repo: "tessa/nook" })];
  const m = boardModel({ office, board: undefined, places, now: NOW });
  assert.deepEqual(m.spaces.map(s => [s.name, s.subAgents]), [["Rowan", { total: 2, active: 1, blocked: 1 }],
    ["Nook", { total: 0, active: 0, blocked: 0 }]]);
  // A blocked sub-agent still needs you, once.
  assert.deepEqual(m.needsYou.map(i => i.address), ["s2"]);
  // A parent that isn't an agent (a shell) makes no sub-agent, here as in placeAgents.
  const shellChild = boardModel({ office, board: undefined, places: [place({ address: "c", parent: "shell" })], now: NOW });
  assert.deepEqual(shellChild.spaces[0].subAgents, { total: 0, active: 0, blocked: 0 });
  assert.deepEqual(m.spaces.map(s => s.key), ["s:sA", "s:sB"]);
});

test("triage rows name their space, and an agent in no listed space gets no bonus", () => {
  const board = { at: NOW, ok: true, error: null, repos: { [R]: repo({ prCount: 1, prs: [pr({ mergeable: "CONFLICTING", branch: "feat/z" })] }), "tessa/nook": repo() } };
  const m = boardModel({ office, board, places: [place({ address: "lost", space: "s9", status: "blocked", since: NOW - 2 * MIN }),
    place({ address: "rd", status: "blocked", since: NOW - MIN })], now: NOW });
  assert.deepEqual(m.triage.filter(i => i.kind === "agent").map(i => [i.address, i.space, i.urgency]),
    [["rd", "s:sA", 31 * MIN], ["lost", null, 2 * MIN]]);
});

import * as rules from "../mods/office/rules.js";

test("every export rules.js had before #14 is still there, of the same kind", () => {
  const consts = ["DEFAULT_COLORS", "DESK_START_MS", "IDS", "KEYS", "REPO_RECHECK_MS", "REPO_RETRY_MS", "REVEAL_MS", "SEARCH_MAX", "WALL_WIDTHS"];
  const fns = ["agentContext", "agentName", "boardModel", "boardTargets", "buildQuery", "buildTopicQuery", "classifyPr", "cwdKey",
    "fetchDue", "findNode", "firstLine", "focusLossAction", "folderName", "formatAge", "isBotAuthor", "isGithubUrl", "isShellPane",
    "jumpAction", "moveSelection", "officeLook", "officeSpaces", "overlaysFromStatus", "panelEdges", "panelState", "parseGraphql",
    "parseOffice", "parseTopics", "placeAgents", "remoteResult", "repoFromRemote", "repoLookupDue", "revealFocusAction", "revealStep",
    "shellFollowAction", "shellMoved", "spaceCounts", "spaceIndex", "spaceZones", "topicSearches", "topicSlug", "updatedLabel",
    "wallLayout", "wallRows", "wallSummary", "zoneFolder"];
  for (const k of consts) assert.notEqual(rules[k], undefined, k);
  for (const k of fns) assert.equal(typeof rules[k], "function", k);
});

test("placeAgents and boardModel only add fields: the old ones keep their names", () => {
  const [p] = placeAgents({ agents: [{ address: "t1", space: "sA", tab: "a", tab_name: "x", space_name: "S", status: "idle" }] });
  for (const k of ["address", "status", "name", "space", "spaceName", "cwd", "branch", "machine", "repo", "since"]) assert.ok(k in p, k);
  const m = boardModel({ office, board: undefined, places: [p], now: NOW });
  for (const k of ["rows", "needsYou", "spaces", "totals"]) assert.ok(k in m, k);
  for (const k of ["name", "repos", "notFound", "needs", "inflightCount", "issueCount", "bots", "botsMore", "inflight", "inflightMore",
    "issues", "issuesMore", "moreUrl", "issuesMoreUrl"]) assert.ok(k in m.spaces[0], k);
  assert.equal("inflightAll" in m.spaces[0], false);
});

// ---- #34: the interface uses Urgency, Stalled and Rollups ----
import { needsYouOrder } from "../mods/office/rules.js";

test("needsYouOrder ranks the card's waiting agents by Urgency, not by wait alone", () => {
  const board = { at: NOW, ok: true, error: null, repos: {
    [R]: repo({ prCount: 1, prs: [pr({ checks: "FAILURE", branch: "feat/x" })] }), "tessa/nook": repo() } };
  const places = [
    place({ address: "nook", space: "sB", status: "blocked", repo: "tessa/nook", branch: "main", name: "nook" }),
    place({ address: "rd", space: "sA", status: "blocked", name: "rd" }),
    place({ address: "lost", space: "s9", status: "blocked", name: "lost" }) ];
  const model = boardModel({ office, board, places, now: NOW });
  // The card's own wait times (since when each has been blocked), longest first by wait: nook, lost, rd.
  const waiting = [{ address: "nook", at: NOW - 20 * MIN }, { address: "lost", at: NOW - 8 * MIN }, { address: "rd", at: NOW - 5 * MIN }];
  const out = needsYouOrder({ waiting, model, now: NOW });
  // rd: 5 min + 30 min (its space has failing checks) beats nook's 20 min and lost's 8 min.
  assert.deepEqual(out.map(w => w.address), ["rd", "nook", "lost"]);
  assert.deepEqual(out.map(w => w.at), [NOW - 5 * MIN, NOW - 20 * MIN, NOW - 8 * MIN]);
  assert.deepEqual(out.map(w => w.urgency), [35 * MIN, 20 * MIN, 8 * MIN]);
  assert.deepEqual(needsYouOrder({ waiting: [], model, now: NOW }), []);
  // No model yet (nothing read): plain wait order.
  assert.deepEqual(needsYouOrder({ waiting, now: NOW }).map(w => w.address), ["nook", "lost", "rd"]);
});

import { noteActivity } from "../mods/office/rules.js";

test("noteActivity dates each agent's last report change, so a busy agent is never flagged stalled", () => {
  const T = 1_000 * MIN;
  const term = (address, msg, state = "working") => ({ address, report: { app: "claude-code", msg, state } });
  // First seen: activity counts from now (a reload must not flag a busy agent at once).
  let r = noteActivity({}, [term("a", "Running tests"), term("b", "Reading files")], T);
  assert.equal(r.changed, true);
  assert.deepEqual([r.seen.a.at, r.seen.b.at], [T, T]);
  // a keeps reporting new work, b says the same thing for 40 minutes.
  r = noteActivity(r.seen, [term("a", "Editing rules.js"), term("b", "Reading files")], T + 40 * MIN);
  assert.deepEqual([r.seen.a.at, r.seen.b.at], [T + 40 * MIN, T]);
  // Both have been working (since) for an hour: only b is stalled.
  const agents = ["a", "b"].map(address => ({ address, status: "working", since: T - 60 * MIN, activityAt: r.seen[address].at }));
  assert.deepEqual(detectStalledAgents(agents, T + 40 * MIN).map(s => s.address), ["b"]);
  // Nothing new: unchanged. A terminal that went away is forgotten.
  const same = noteActivity(r.seen, [term("a", "Editing rules.js"), term("b", "Reading files")], T + 41 * MIN);
  assert.equal(same.changed, false);
  assert.equal(same.seen, r.seen);
  const gone = noteActivity(r.seen, [term("a", "Editing rules.js")], T + 42 * MIN);
  assert.deepEqual(Object.keys(gone.seen), ["a"]);
  assert.equal(gone.changed, true);
  // No report at all (a shell) still tracks nothing harmful; no terminals: empty.
  assert.deepEqual(noteActivity({}, undefined, T), { seen: {}, changed: false });
});

import { workerTag } from "../mods/office/rules.js";

test("workerTag says a stalled worker is stalled, and how long, without making it need you", () => {
  const t = workerTag({ status: "working", sinceMs: 70 * MIN, stalledMs: 25 * MIN });
  assert.deepEqual([t.state, t.stalled], ["stalled 25m", true]);
  const busy = workerTag({ status: "working", sinceMs: 70 * MIN, stalledMs: null });
  assert.deepEqual([busy.state, busy.stalled], ["working 1h", false]);
  // A stall only ever flags a working agent.
  assert.deepEqual([workerTag({ status: "blocked", sinceMs: 3 * MIN, stalledMs: 40 * MIN }).state,
    workerTag({ status: "blocked", sinceMs: 3 * MIN, stalledMs: 40 * MIN }).stalled], ["waiting 3m", false]);
  assert.equal(workerTag({ status: "idle", sinceMs: 30_000 }).state, "idle now");
  assert.equal(workerTag({ status: "done" }).state, "done");
});

test("workerTag shows a parent's Rollup: how many sub-agents, and how many need you", () => {
  const t = workerTag({ status: "working", sinceMs: 2 * MIN, subAgents: { total: 4, active: 1, blocked: 2 } });
  assert.equal(t.rollup, "+4 · 2 need you");
  assert.equal(t.rollupLong, "4 sub-agents: 1 working, 2 need you");
  assert.equal(t.rollupBlocked, true);
  const one = workerTag({ status: "idle", subAgents: { total: 1, active: 1, blocked: 0 } });
  assert.deepEqual([one.rollup, one.rollupLong, one.rollupBlocked], ["+1", "1 sub-agent: 1 working", false]);
  assert.equal(workerTag({ status: "idle", subAgents: { total: 2, active: 0, blocked: 0 } }).rollupLong, "2 sub-agents");
  assert.equal(workerTag({ status: "idle", subAgents: { total: 2, active: 0, blocked: 1 } }).rollup, "+2 · 1 needs you");
  const none = workerTag({ status: "idle", subAgents: { total: 0, active: 0, blocked: 0 } });
  assert.deepEqual([none.rollup, none.rollupLong], [null, null]);
  assert.equal(workerTag({ status: "idle" }).rollup, null);
});

test("spaceZones gives each sub-agent a desk of its own, right after its parent's in the same zone", () => {
  const sub = (address, parent, sp = "sA") => ({ ...pl(address, sp), parent });
  const places = [pl("t1", "sA"), pl("t2", "sA"), sub("s1", "t1"), sub("g1", "s1"), sub("s2", "t1"),
    sub("x", "t2", "sN"),                        // its parent works in another space: a desk in its own
    sub("c", "shell", "sQ"),                     // a parent that isn't an agent: a desk all the same
    sub("a", "b", "sQ"), sub("b", "a", "sQ")];   // a loop: both still get a desk
  const z = spaceZones({ office: zOffice, places });
  assert.deepEqual(z.map(x => [x.key, x.addresses]), [
    ["s:sN", ["x"]], ["s:sA", ["t1", "s1", "g1", "s2", "t2"]], ["s:sQ", ["c", "a", "b"]]]);
  // A desk each, and nothing folded away: every agent sits at exactly one desk.
  assert.deepEqual(z.flatMap(x => x.addresses).sort(), places.map(p => p.address).sort());
});

test("workerTag: the stalled warning in words, only for a stalled working worker", async () => {
  const { workerTag } = await import("../mods/office/rules.js");
  assert.equal(workerTag({ status: "working", stalledMs: 25 * 60_000 }).stalledLong, "Stalled: nothing new for 25m");
  assert.equal(workerTag({ status: "working" }).stalledLong, null);
  assert.equal(workerTag({ status: "blocked", stalledMs: 25 * 60_000 }).stalledLong, null);
});

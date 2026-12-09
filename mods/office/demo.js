import { parseOffice } from "./rules.js";
import { parseUsage } from "./usage.js";

// Sample data for previews and screenshots (props.demo): a made-up company, Bramble & Co., with its
// spaces, repos, agents and a few PRs of each kind. Every state shows: working, needs you, done and
// idle agents; PRs failing, ready and in flight; bot PRs; agents in no listed space, in Other.
// Nothing here may name a real company, product, repo or person (test/demo.test.mjs).

export const DEMO_OFFICE = parseOffice(JSON.stringify({ name: "Bramble & Co.", sign: "BRAMBLE & CO.", refreshMinutes: 5 }));

const O = "bramble-co";
// The demo's Herdr spaces, each with its repos.
const SPACE_REPOS = [
  { name: "Tidepool", repos: [`${O}/tidepool-desktop`, `${O}/tidepool-api`, `${O}/tidepool-web`, `${O}/tidepool-docs`] },
  { name: "Lanternfish", repos: [`${O}/lanternfish`] },
  { name: "Marigold", repos: [`${O}/marigold`] },
  { name: "Ferry", repos: [`${O}/ferry`] },
  { name: "Orchard", repos: [`${O}/orchard`] },
  { name: "Toolbox", repos: [`${O}/toolbox`] },
  { name: "Website", repos: [`${O}/website`] },
  { name: "Switchboard", repos: [`${O}/switchboard`] },
  { name: "Compass", repos: [`${O}/compass`] },
];

const demoPr = (repo, number, title, o = {}) => ({ number, title, url: `https://github.com/${repo}/pull/${number}`, draft: false,
  branch: `feat/${number}`, mergeable: "MERGEABLE", checks: "SUCCESS", updatedAt: "2026-12-01T10:00:00Z", ...o });
const demoIssue = (repo, number, title) => ({ number, title, url: `https://github.com/${repo}/issues/${number}`, updatedAt: "2026-11-28T10:00:00Z" });
const demoRepo = (repo, prs = [], issueCount = 0, issues = []) => [repo, { found: true, name: repo, prCount: prs.length, prs, issueCount, issues }];
const r = (name) => `${O}/${name}`;

// Agents work in Tidepool, Lanternfish and Ferry, so those repos' PRs are in flight; elsewhere a PR
// with failing checks or conflicts needs you, and one with green checks is ready to merge.
export const DEMO_BOARD = {
  at: Date.parse("2026-12-02T12:00:00Z"), ok: true, error: null,
  repos: Object.fromEntries([
    demoRepo(r("tidepool-desktop"), [
      demoPr(r("tidepool-desktop"), 41, "Tide charts on the home screen"),
      demoPr(r("tidepool-desktop"), 42, "Share a pool with a friend", { checks: "PENDING" })], 7,
      [demoIssue(r("tidepool-desktop"), 30, "Map pins drift when zoomed out")]),
    demoRepo(r("tidepool-api"), [demoPr(r("tidepool-api"), 12, "Cache tide tables per harbour", { checks: "FAILURE" })], 4),
    demoRepo(r("tidepool-web")),
    demoRepo(r("tidepool-docs")),
    demoRepo(r("lanternfish"), [
      demoPr(r("lanternfish"), 8, "Night mode for the reader", { draft: true }),
      demoPr(r("lanternfish"), 9, "Bookmarks sync")], 17),
    demoRepo(r("marigold"), [], 10),
    demoRepo(r("ferry")),
    demoRepo(r("orchard"), [
      demoPr(r("orchard"), 3, "Harvest planner", { mergeable: "CONFLICTING" }),
      demoPr(r("orchard"), 4, "Weekly box emails", { checks: "PENDING" })], 2),
    demoRepo(r("toolbox")),
    demoRepo(r("website")),
    demoRepo(r("switchboard"), [demoPr(r("switchboard"), 21, "Call queue colours"),
      demoPr(r("switchboard"), 22, "Bump left-pad from 1.2 to 1.3", { bot: true })], 3),
    demoRepo(r("compass"), [demoPr(r("compass"), 5, "Offline trail maps", { checks: "ERROR" })]),
  ]),
};

// Herdr's view of the demo: its spaces, each with a terminal in each of its repos.
export const DEMO_SPACES = SPACE_REPOS.map((p, i) => ({ id: `demo-s${i}`, index: i, name: p.name, named: true, folder: "", machine: null,
  tabs: p.repos.map((_, j) => ({ id: `demo-t${i}-${j}` })) }));
export const DEMO_PANES = SPACE_REPOS.flatMap((p, i) => p.repos.map((repo, j) => ({ tab: `demo-t${i}-${j}`, cwd: `/demo/${repo}` })));
export const DEMO_REPO_OF = Object.fromEntries(SPACE_REPOS.flatMap((p) => p.repos.map((repo) => [`/demo/${repo}`, repo])));

// Agents in three spaces and two in a space the office doesn't list (Other); the rest are empty zones.
// Each agent names its space by index into SPACE_REPOS, or null for the unlisted one.
const OTHER = { id: "demo-other", name: "Scratch" };
export const DEMO = [[0, "working", "fix login"], [0, "blocked", "migrate db"], [0, "done", "write tests"], [0, "idle", "docs"],
  [0, "working", "refactor api"], [1, "idle", "triage"], [1, "idle", "lunch"], [1, "done", "ship it"], [1, "working", "perf pass"],
  [3, "idle", "standup"], [3, "blocked", "deploy"], [3, "idle", "coffee"], [null, "working", "spike"], [null, "blocked", "laptop setup"]]
  .map(([space, status, tab_name], i) => {
    const sp = space == null ? OTHER : DEMO_SPACES[space];
    return { address: `demo${i}`, status, tab_name, space: sp.id, space_name: sp.name, title: "", program: { name: i % 3 ? "claude" : "codex" }, focused: i === 0 };
  });
const repoOfSpace = (id) => SPACE_REPOS[DEMO_SPACES.findIndex((x) => x.id === id)]?.repos[0] ?? null;
// Whoever went to lunch has been idle long enough to doze off at their desk (pose.js asleep).
const DOZED = { lunch: 25 * 60_000 };
export const DEMO_PLACES = DEMO.map((a) => ({ address: a.address, status: a.status, name: a.tab_name, space: a.space, spaceName: a.space_name,
  cwd: null, branch: null, machine: null, repo: repoOfSpace(a.space), since: DOZED[a.tab_name] ? Date.now() - DOZED[a.tab_name] : null }));

// Model quota for the 3D Whiteboard (usage.js): three made-up model groups, so every severity shows
// on a Weekly or a Five-Hour bar, with refills from minutes to days away and one already available.
export const DEMO_USAGE = parseUsage({
  updatedAt: "2026-12-02T12:00:00Z", error: null,
  groups: [
    { id: "large", label: "Large", models: ["bramble-large-3", "bramble-large-2"],
      weekly: { remainingPct: 62, resetsInSec: 162 * 3600 + 27 * 60 }, fiveHour: { remainingPct: 8, resetsInSec: 4 * 3600 + 27 * 60 } },
    { id: "medium", label: "Medium", models: ["bramble-medium-3"],
      weekly: { remainingPct: 21, resetsInSec: 40 * 3600 + 5 * 60 }, fiveHour: { remainingPct: 74, resetsInSec: 72 * 60 } },
    { id: "small", label: "Small", models: ["bramble-small-3"],
      weekly: { remainingPct: 93, resetsInSec: 162 * 3600 + 27 * 60 }, fiveHour: { remainingPct: 100, resetsInSec: 0 } },
  ],
});

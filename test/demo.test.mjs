import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEMO_OFFICE, DEMO_BOARD, DEMO_SPACES, DEMO_PANES, DEMO_REPO_OF, DEMO, DEMO_PLACES, DEMO_USAGE } from "../mods/office/demo.js";
import { wallBars } from "../mods/office/usage.js";
import { officeSpaces, boardModel, spaceZones, classifyPr } from "../mods/office/rules.js";

// The demo (props.demo) feeds the README images and the gallery preview, so it must be made up: the
// company office.example.json invents, and nothing else. The names that must stay out are private
// themselves, so no list of them is kept here (test/private.test.mjs checks one kept out of git).
const EXAMPLE = JSON.parse(readFileSync(new URL("../mods/office/office.example.json", import.meta.url), "utf8"));

const office = { ...DEMO_OFFICE, spaces: officeSpaces({ spaces: DEMO_SPACES, panes: DEMO_PANES, repoOf: DEMO_REPO_OF }) };
const model = boardModel({ office, board: DEMO_BOARD, places: DEMO_PLACES, now: DEMO_BOARD.at });

test("the demo is the example's made-up company: its name, and every repo and link under its one owner", () => {
  assert.equal(DEMO_OFFICE.name, EXAMPLE.name);
  assert.equal(DEMO_OFFICE.sign, EXAMPLE.sign);
  assert.equal(EXAMPLE.owners.length, 1);
  const [owner] = EXAMPLE.owners;
  const all = JSON.stringify({ DEMO_OFFICE, DEMO_BOARD, DEMO_SPACES, DEMO_PANES, DEMO_REPO_OF, DEMO, DEMO_PLACES, DEMO_USAGE });
  // Every GitHub link, and every owner/repo the board or a terminal names.
  const links = [...all.matchAll(/github\.com\/([^/"]+)\//g)].map((m) => m[1]);
  const repos = [...Object.keys(DEMO_BOARD.repos), ...Object.values(DEMO_REPO_OF).filter(Boolean),
    ...DEMO_PLACES.map((p) => p.repo).filter(Boolean)];
  assert.ok(links.length > 10 && repos.length > 10, `${links.length} links, ${repos.length} repos`);
  for (const o of links) assert.equal(o, owner, `a link under ${o}`);
  for (const r of repos) assert.equal(r.split("/")[0], owner, r);
  // Nobody's home folder or login: the demo's folders are made up too.
  assert.doesNotMatch(all, /\/(?:Users|home)\/[^/"]+/);
});

test("the demo shows every agent state, with someone in the Other zone", () => {
  assert.deepEqual(new Set(DEMO.map((a) => a.status)), new Set(["working", "blocked", "done", "idle"]));
  const zones = spaceZones({ office, places: DEMO_PLACES });
  assert.ok(zones.find((z) => z.key === "other")?.addresses.length > 0);
  assert.ok(model.rows.find((r) => r.other).dots.length > 0);
});

test("the demo has failing, ready and in-flight PRs, and bot PRs", () => {
  const groups = new Map();
  for (const [name, repo] of Object.entries(DEMO_BOARD.repos))
    for (const pr of repo.prs) if (!pr.bot) {
      const { group, reason } = classifyPr(pr, [name], DEMO_PLACES);
      groups.set(reason, group);
    }
  assert.equal(groups.get("checks failing"), "stuck");
  assert.equal(groups.get("ready to merge"), "ready");
  assert.ok([...groups.values()].includes("inflight"));
  assert.ok(model.spaces.some((s) => s.bots.length > 0));
  assert.ok(model.needsYou.some((n) => n.kind === "agent") && model.needsYou.some((n) => n.kind === "pr"));
});

test("every demo repo is on the board and in a space", () => {
  const listed = office.spaces.flatMap((s) => s.repos);
  assert.deepEqual([...listed].sort(), Object.keys(DEMO_BOARD.repos).sort());
});

test("the demo's quota shows every severity on the wall board, and refills from minutes to days away", () => {
  assert.equal(DEMO_USAGE.error, null);
  const bars = wallBars(DEMO_USAGE).flatMap((r) => r.bars);
  assert.equal(bars.length, DEMO_USAGE.groups.length * 2);
  assert.deepEqual(new Set(bars.map((b) => b.severity)), new Set(["ok", "low", "critical"]));
  assert.ok(bars.some((b) => b.resets === "Quota available"));
  assert.ok(bars.some((b) => /^\d{3}h/.test(b.resets)) && bars.some((b) => /^\dh/.test(b.resets)));
});

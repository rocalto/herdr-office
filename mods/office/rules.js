// Pure rules for the office: nothing from Herdr, only other pure modules, so node can load and test them.

import { ageWords } from "./lastgood.js";
import { joinArgs, splitArgs } from "./cmdline.js";

export const IDS = { root: "office-root", panel: "office-panel", body: "office-panel-body", terminal: "panel-terminal", tab: "panel-tab" };

export function findNode(tree, id) {
  if (tree?.id === id) return tree;
  for (const child of tree?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

// Herdr's layout() leaves `hidden` out on a shown node, so only `hidden === true` means closed.
export function panelState(tree) {
  const panel = findNode(tree, IDS.panel);
  const active = findNode(tree, IDS.body)?.active;
  return { open: !!panel && panel.hidden !== true, view: active === IDS.tab ? "tab" : "terminal" };
}

// How long an empty-desk start may take to show its agent and still open the panel on it.
export const DESK_START_MS = 15_000;

// Open the panel only when the focused agent really changed: not on the first look (start or
// layout switch), not when nothing is focused, and not when Herdr fell back because the old one ended.
// From no agent at all, only the room's own empty-desk start (deskStartAt, within DESK_START_MS)
// opens it: an agent started in the background must not.
// With a shell holding Herdr's focus the agent it reports is only its fallback (the first agent), so
// a change is no jump: the panel shows the shell's tab instead (shellFollowAction).
export function jumpAction(prev, cur, live, { now = 0, deskStartAt = null, shell = false } = {}) {
  if (prev === undefined || cur == null || cur === prev || shell) return "none";
  if (prev === null) return deskStartAt != null && now - deskStartAt <= DESK_START_MS ? "open" : "none";
  if (!live.includes(prev)) return "none";
  return "open";
}

// The room losing the keyboard while the panel is closed (a jump to the agent already focused, or
// Herdr's palette or a picker: the mod can't tell them apart) reveals the panel, so keys never go to
// a hidden terminal: "tab" when a shell holds Herdr's focus (the panel's tab block shows it), else "terminal"
// on the focused agent. A reveal only shows: no focus command (see panelEdges). Not on the first
// look, not when the panel is open or this tick's jump opened it, and not with nothing to show.
export function focusLossAction({ prevRoomFocused, roomFocused, panelOpen, agent, shell = false, jumped = false }) {
  if (prevRoomFocused !== true || roomFocused || panelOpen || jumped) return "none";
  if (shell) return "tab";
  return agent == null ? "none" : "terminal";
}

// A terminal pane that is not an agent (a shell, an editor). An agent still starting has no status
// yet but its program is already known as one.
export function isShellPane(pane) {
  return !!pane && pane.terminal != null && pane.status == null && !pane.program?.agent;
}

// Herdr's focus moving to a shell (cmd-t, a split, a click) shows its tab in the panel, whatever the panel
// was doing: the agent view can't show a shell, and keys must never go to a terminal out of sight.
// Not on the first look, and not when the tab block already shows.
export function shellFollowAction({ prevTerminal, terminal, shell, open, view }) {
  if (!shellMoved({ prevTerminal, terminal, shell })) return "none";
  return open && view === "tab" ? "none" : "tab";
}

// Herdr's focus moved to a shell since the last look (not on the first one). Unlike a palette, which
// moves nothing, this is a real move, so the room hands that pane the keyboard as it shows the Tab
// view: otherwise Herdr, on losing the agent view it was focused in, goes back to that agent's tab.
export function shellMoved({ prevTerminal, terminal, shell }) {
  return prevTerminal !== undefined && terminal != null && terminal !== prevTerminal && !!shell;
}

// Who holds the keyboard, decided on edges of the panel's state only (every tick would steal it
// from Herdr's palette and pickers). Herdr keeps focus on a hidden terminal (spike S3), so the
// room takes it back when the terminal goes out of sight, and the agent gets it when it comes in.
// `revealed`: the focus-loss rule showed the panel. Then the keyboard is already where it belongs (a deck
// jump gave it to the agent, the palette or a picker keeps its own, cmd-t's new shell tab keeps it), so
// the agent is not focused: an agent.focus could pull the keyboard out of an open palette.
// The tab block works the same way: its focused pane gets the keyboard (focusTab) unless revealed.
export function panelEdges(prev, cur, { revealed = false } = {}) {
  const on = (s, view) => s.open && s.view === view;
  if (prev === undefined) return { focusAgent: false, focusTab: false, focusRoom: !cur.open };
  return { focusAgent: on(cur, "terminal") && !on(prev, "terminal") && !revealed,
    focusTab: on(cur, "tab") && !on(prev, "tab") && !revealed,
    focusRoom: prev.open && !cur.open };
}

// How long a reveal stays marked while waiting for the layout to show its view.
export const REVEAL_MS = 2_000;

// `reveal`: { at, view } set when a rule revealed the panel. `revealed`: the mark is live, so this
// tick's edge sends no focus command. `keep`: carry it to the next tick (its view isn't showing yet).
export function revealStep(reveal, state, now) {
  const revealed = reveal != null && now - reveal.at <= REVEAL_MS;
  return { revealed, keep: revealed && !(state.open && state.view === reveal.view) };
}

// ---- Board: GitHub data + live agents -> wall rows and panel items ----

export const KEYS = { board: "office.board", repoOf: "office.repoOf", topics: "office.topics", boardSel: "office.boardSel", deskStart: "office.deskStart",
  demoTurn: "office.demoTurn", usage: "office.usage",
  boardFilter: "office.boardFilter", quotaCard: "office.quotaCard", settingsOpen: "office.settingsOpen" };
// quotaCard: whether the Quota Card is open, so the key's command reaches the room copy.
// settingsOpen: the open settings dialog's overlay id, so the key and the Settings button toggle it
// rather than stack a second.
export const DEFAULT_COLORS = { accent: "#e2a465", board: "#fbfbf6", frame: "#6b3f1f" };

const OWNER_RE = /^[A-Za-z0-9-]+$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function officeFallback(reason) {
  return { ok: false, error: `office.json: ${reason}`, name: "", sign: "THE OFFICE", refreshMinutes: 5,
    colors: DEFAULT_COLORS, motion: "full", owners: [], spaces: [], usage: null };
}

// office.json's `usage`: where the Whiteboard reads model quota. Either `command`, the program and its
// arguments as a list (it prints usage JSON), or `file`, a usage JSON file (`~/` is the home folder);
// `refreshMinutes` (at least 1, default 5) and `timeoutSeconds` (1 to 60, default 10).
// { usage } read, or { error } saying what is wrong; usage is null when the key is absent.
export function parseUsageSource(raw) {
  if (raw == null) return { usage: null };
  if (typeof raw !== "object" || Array.isArray(raw)) return { error: "usage must be an object" };
  const { command = null, file = null, refreshMinutes = 5, timeoutSeconds = 10 } = raw;
  if (command == null && file == null) return { error: "usage needs a command or a file" };
  if (command != null && file != null) return { error: "usage takes a command or a file, not both" };
  if (command != null && (!Array.isArray(command) || !command.length || command.some((a) => typeof a !== "string") || !command[0]))
    return { error: "usage.command must be a list: the program, then its arguments" };
  if (file != null && (typeof file !== "string" || !file.trim())) return { error: "usage.file must be a path" };
  if (typeof refreshMinutes !== "number" || !(refreshMinutes >= 1)) return { error: "usage.refreshMinutes must be a number of at least 1" };
  if (typeof timeoutSeconds !== "number" || !(timeoutSeconds >= 1 && timeoutSeconds <= 60))
    return { error: "usage.timeoutSeconds must be a number from 1 to 60" };
  return { usage: { command: command?.[0] ?? null, args: command?.slice(1) ?? [], file: file ?? null,
    refreshMs: refreshMinutes * 60_000, timeoutMs: timeoutSeconds * 1000 } };
}

export function parseOffice(text) {
  if (typeof text !== "string") return officeFallback("missing");
  let raw;
  try { raw = JSON.parse(text); } catch (e) { return officeFallback(e.message); }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return officeFallback("not an object");
  const name = raw.name ?? "";
  if (typeof name !== "string") return officeFallback("name must be a string");
  const sign = raw.sign ?? (name ? name.toUpperCase() : "THE OFFICE");
  if (typeof sign !== "string") return officeFallback("sign must be a string");
  const refreshMinutes = raw.refreshMinutes ?? 5;
  if (typeof refreshMinutes !== "number" || !(refreshMinutes >= 1)) return officeFallback("refreshMinutes must be a number of at least 1");
  if (raw.colors != null && (typeof raw.colors !== "object" || Array.isArray(raw.colors))) return officeFallback("colors must be an object");
  const owners = raw.owners ?? [];
  if (!Array.isArray(owners) || owners.some(o => typeof o !== "string" || !OWNER_RE.test(o)))
    return officeFallback("owners must be a list of GitHub owners");
  // "reduced" stops the office's loops and wandering; states still show (Herdr gives mods no OS setting).
  const motion = raw.motion ?? "full";
  if (motion !== "full" && motion !== "reduced") return officeFallback('motion must be "full" or "reduced"');
  const { usage, error: usageError } = parseUsageSource(raw.usage);
  if (usageError) return officeFallback(usageError);
  return { ok: true, error: null, name, sign, refreshMinutes, colors: { ...DEFAULT_COLORS, ...raw.colors }, motion,
    owners: owners.map(o => o.toLowerCase()), spaces: [], usage };
}

// ---- Settings: the office.json form the settings panel edits ----

const str = (v, d = "") => (v == null ? d : typeof v === "string" ? v : String(v));

// The form a settings panel starts from: every office.json key as text the person can edit (sign "" means
// "the name in capitals"). A file that is missing or not an object starts from the defaults, with
// `broken` saying why; keys the office doesn't know are kept in `extra` and written back as they were.
export function settingsForm(text) {
  let raw = null, broken = null;
  if (typeof text === "string") {
    try { raw = JSON.parse(text); } catch (e) { broken = e.message; }
    if (!broken && (!raw || typeof raw !== "object" || Array.isArray(raw))) { raw = null; broken = "not an object"; }
  }
  raw ??= {};
  const { name, sign, refreshMinutes, motion, colors, owners, usage, ...extra } = raw;
  const isMap = (v) => v && typeof v === "object" && !Array.isArray(v);
  // A key of the wrong shape can't be shown as a field: say so, since saving leaves it out.
  if (!broken && colors != null && !isMap(colors)) broken = "colors isn't an object";
  if (!broken && owners != null && !Array.isArray(owners)) broken = "owners isn't a list";
  // A usage parseOffice refuses but the form can't show as it is (a command that isn't a list, both a
  // command and a file, not an object): give parseOffice's reason, since saving writes what the form shows
  // (the command alone, or no usage at all).
  const form = usageForm(isMap(usage) ? usage : null);
  const usageError = parseUsageSource(usage).error;
  if (!broken && usageError && !checkUsage(form).error) broken = usageError;
  const c = isMap(colors) ? colors : {};
  const { accent, board, frame, ...extraColors } = c;
  return { name: str(name), sign: str(sign), refreshMinutes: str(refreshMinutes, "5"), motion: motion === "reduced" ? "reduced" : "full",
    colors: { accent: str(accent, DEFAULT_COLORS.accent), board: str(board, DEFAULT_COLORS.board), frame: str(frame, DEFAULT_COLORS.frame) },
    owners: Array.isArray(owners) ? owners.map((o) => str(o)) : [], usage: form, extra, extraColors, broken };
}

// office.json's `usage` as the form edits it: kind "none" (left out), "command" or "file". The command is
// one line of text, split into the program and its arguments as a shell would (quotes keep spaces);
// refreshMinutes and timeoutSeconds "" mean the default. Keys usage doesn't know are kept in `extra`.
function usageForm(u) {
  const { command = null, file = null, refreshMinutes, timeoutSeconds, ...extra } = u ?? {};
  const kind = !u ? "none" : command == null && file != null ? "file" : "command";
  // Only a string or a list is repaired: any other command (an object, a number, a boolean) shows empty,
  // so the field is flagged until one is typed.
  const commandLine = Array.isArray(command) ? joinArgs(command.map((a) => str(a))) : typeof command === "string" ? command : "";
  return { kind, command: commandLine, file: str(file),
    refreshMinutes: str(refreshMinutes), timeoutSeconds: str(timeoutSeconds), extra };
}

// The usage form as office.json's `usage`, checked by parseUsageSource as parseOffice will:
// { value } (undefined for none) or { field, error }, field being usage.command|file|refreshMinutes|timeoutSeconds.
function checkUsage(u) {
  if (!u || u.kind === "none") return { value: undefined };
  const value = { ...u.extra };
  if (u.kind === "command") {
    const command = splitArgs(u.command.trim());
    if (!command) return { field: "usage.command", error: "A quote is left open" };
    value.command = command;
  } else value.file = u.file.trim();
  // Plain decimals only: Number() would take "0x10", and "1e999" is Infinity, which JSON writes as null.
  const num = (s) => (s.trim() === "" ? undefined : /^\d+(\.\d+)?$/.test(s.trim()) ? Number(s.trim()) : NaN);
  if (num(u.refreshMinutes) !== undefined) value.refreshMinutes = num(u.refreshMinutes);
  if (num(u.timeoutSeconds) !== undefined) value.timeoutSeconds = num(u.timeoutSeconds);
  const { error } = parseUsageSource(value);
  if (!error) return { value };
  const field = ["command", "file", "refreshMinutes", "timeoutSeconds"].find((k) => error.includes(`usage.${k}`));
  return { field: `usage.${field ?? u.kind}`, error };
}

// The form checked as parseOffice will read it: { errors: { field: message }, text }. `text` is the
// office.json to write, null while any field is wrong. Fields: refreshMinutes, motion, colors.accent|board|frame
// owner:<i> (one owner) and usage.command|file|refreshMinutes|timeoutSeconds (parseUsageSource's own message);
// `form` when parseOffice still refuses the result.
export function checkSettings(form) {
  const errors = {};
  const name = form.name.trim(), sign = form.sign.trim();
  const minutes = form.refreshMinutes.trim() === "" ? NaN : Number(form.refreshMinutes);
  if (!Number.isFinite(minutes) || minutes < 1) errors.refreshMinutes = "A number of minutes, at least 1";
  if (form.motion !== "full" && form.motion !== "reduced") errors.motion = 'Full or reduced';
  const colors = {};
  for (const k of ["accent", "board", "frame"]) {
    const v = form.colors[k].trim();
    if (!HEX_RE.test(v)) errors[`colors.${k}`] = "A hex colour, like #e2a465";
    colors[k] = v;
  }
  const owners = form.owners.map((o) => o.trim()), seen = new Set();
  owners.forEach((o, i) => {
    if (!OWNER_RE.test(o)) errors[`owner:${i}`] = "A GitHub user or organisation: letters, digits and hyphens";
    else if (seen.has(o.toLowerCase())) errors[`owner:${i}`] = "Already in the list";
    seen.add(o.toLowerCase());
  });
  const usage = checkUsage(form.usage);
  if (usage.error) errors[usage.field] = usage.error;
  if (Object.keys(errors).length) return { errors, text: null };
  const out = { name, ...(sign ? { sign } : {}), refreshMinutes: minutes, motion: form.motion,
    colors: { ...form.extraColors, ...colors }, owners, ...form.extra, ...(usage.value ? { usage: usage.value } : {}) };
  const text = JSON.stringify(out, null, 2) + "\n";
  const parsed = parseOffice(text);
  return parsed.ok ? { errors, text } : { errors: { form: parsed.error }, text: null };
}

// How the room looks now: dark or light (Herdr's appearance), calm (the layout's Motion option or
// office.json's motion), and its mood: the time of day's light, or always day (the Room light option).
export function officeLook({ options = {}, dark = true, motion = "full", hour = 12 } = {}) {
  const calm = options.motion === "reduced" || motion === "reduced";
  const mood = options.room_light === "day" ? "day" : hour >= 19 || hour < 6 ? "night" : hour >= 17 ? "dusk" : "day";
  return { dark: dark !== false, calm, mood };
}

// A space name as a GitHub topic: "Tall Pines" -> "tall-pines" (lowercase, letters, digits and
// hyphens, at most 50). "" when nothing is left.
export function topicSlug(name) {
  return String(name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50).replace(/-+$/, "");
}

// The office's spaces: the Herdr spaces in Herdr's order. A space's repos are the GitHub repos
// of its folder and of every terminal in it (repoOf, by cwdKey), and, for a space someone named, every
// repo tagged with its name as a topic (topicRepos, by slug). An unnamed space is named after its
// first terminal's repo or folder, so a topic match there would only be noise.
export function officeSpaces({ spaces = [], panes = [], repoOf = {}, topicRepos = {} } = {}) {
  return [...spaces].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map(sp => {
    const machine = sp.machine ?? null, tabs = new Set((sp.tabs ?? []).map(t => t.id)), repos = new Set();
    const add = r => { if (typeof r === "string" && r) repos.add(r.toLowerCase()); };
    if (sp.folder) add(repoOf[cwdKey(sp.folder, machine)]);
    for (const p of panes) if (tabs.has(p.tab) && p.cwd) add(repoOf[cwdKey(p.cwd, machine)]);
    const topic = sp.named ? topicSlug(sp.name) || null : null;
    if (topic) for (const r of topicRepos[topic] ?? []) add(r);
    const name = sp.name || "Space";
    return { key: "s:" + sp.id, space: sp.id, name, short: name.slice(0, 12), machine, folder: sp.folder || null, topic, repos: [...repos] };
  });
}

// GitHub refuses a search query longer than this.
export const SEARCH_MAX = 256;
const topicQuery = (slug, owners) => `topic:${slug} ${owners.map(o => "user:" + o).join(" ")} fork:true`;

// The topic searches to run: one per topic slug of a named space, over office.json's owners and the
// owners of that space's own repos only, never every clone on the machine (a common name like "docs"
// would pull in strangers' repos). Owners past what fits in one search query are left out, office.json's
// kept first. A slug with no owner is not searched.
export function topicSearches(office, list = []) {
  const bySlug = new Map();
  for (const p of list) {
    if (!p.topic) continue;
    const owners = bySlug.get(p.topic) ?? new Set(office?.owners ?? []);
    for (const r of p.repos ?? []) if (r.includes("/")) owners.add(r.split("/")[0]);
    bySlug.set(p.topic, owners);
  }
  const out = [];
  for (const [slug, set] of bySlug) {
    const owners = [];
    for (const o of set) if (topicQuery(slug, [...owners, o]).length <= SEARCH_MAX) owners.push(o);
    if (owners.length) out.push({ slug, owners });
  }
  return out;
}

// One GraphQL call: per search, the repos of its owners tagged with its slug.
export function buildTopicQuery(searches) {
  const aliases = searches.map(({ slug, owners }, i) => `  t${i}: search(query: ${JSON.stringify(topicQuery(slug, owners))}, type: REPOSITORY, first: 30) { nodes { ... on Repository { nameWithOwner } } }`);
  return `query {\n${aliases.join("\n")}\n}`;
}

export function parseTopics(stdout, slugs) {
  let data;
  try { data = JSON.parse(stdout)?.data; } catch { return null; }
  if (!data || typeof data !== "object") return null;
  // A search GitHub refused comes back null: leave its slug out, so the caller keeps the last answer.
  const out = {};
  slugs.forEach((s, i) => {
    const nodes = data["t" + i]?.nodes;
    if (Array.isArray(nodes)) out[s] = nodes.map(n => n?.nameWithOwner).filter(n => typeof n === "string").map(n => n.toLowerCase());
  });
  return out;
}

export function repoFromRemote(url) {
  const m = url.trim().match(/^(?:git@github\.com:|https:\/\/github\.com\/|ssh:\/\/git@github\.com\/)([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i);
  return m ? `${m[1]}/${m[2]}`.toLowerCase() : null;
}

// `git remote get-url origin`: a repo, null for no GitHub origin (no origin, not a repo, another
// host), undefined when the lookup itself failed (timeout, odd exit) and should be retried.
export function remoteResult(res) {
  if (!res || typeof res.code !== "number") return undefined;
  if (res.code === 0) return repoFromRemote(res.stdout ?? "");
  return res.code === 2 || res.code === 128 ? null : undefined;
}

export const REPO_RETRY_MS = 120_000, REPO_RECHECK_MS = 600_000;

// Whether to ask git about a folder: `stored` is its shared repoOf entry, `failedAt`/`checkedAt`
// in-memory times of the last failed lookup and of the last one that stored null.
export function repoLookupDue({ stored, now, failedAt = null, checkedAt = null }) {
  if (failedAt != null && now - failedAt < REPO_RETRY_MS) return false;
  if (stored === undefined) return true;
  if (stored !== null) return false;
  return checkedAt == null || now - checkedAt >= REPO_RECHECK_MS;
}

export function cwdKey(cwd, machine) {
  return machine ? `${machine}:${cwd}` : cwd;
}

// The last part of a folder ("/w/nook/" -> "nook"): the name a new space starts with. "" for none.
export function folderName(folder) {
  return String(folder ?? "").split(/[\\/]+/).filter(Boolean).at(-1) ?? "";
}

// The first non-blank line of an error or stderr, trimmed ("" when there is none).
export function firstLine(s) {
  return String(s ?? "").split("\n").map((l) => l.trim()).find(Boolean) ?? "";
}

// The compact wall board's one line: "1 needs you · 2 PRs".
export function wallSummary({ needs, inflight }) {
  return `${needs} ${needs === 1 ? "needs" : "need"} you · ${inflight} ${inflight === 1 ? "PR" : "PRs"}`;
}

// The room's wall, left to right: where each item's left edge goes (px), or null when hidden.
// The door comes first: in the middle, or just right of the board when that would cover it, never past the
// right edge. Then, in priority order, an item that would sit under the board, overlap an item already
// placed, or pass the right edge is hidden. A wide room shows everything where it always was.
export const WALL_WIDTHS = { door: 80, cooler: 40, window: 90, picture: 50, shelfR: 70, shelfL: 70, clock: 48, note: 26 };
const WALL_AT = { cooler: (w) => w - 112, window: (w) => w - 340, picture: (w) => w - 200,
  shelfR: (w, mid) => mid + 190, shelfL: (w, mid) => mid - 260, clock: (w, mid) => mid - 165, note: (w, mid) => mid + 90 };
const WALL_MARGIN = 8;

export function wallLayout(w, boardRight = 0) {
  const mid = Math.round(w / 2), placed = [], out = {};
  const fits = (x, wd) => x >= boardRight + WALL_MARGIN && x + wd <= w - WALL_MARGIN
    && placed.every((p) => x + wd <= p.x || x >= p.x + p.wd);
  const put = (key, x) => {
    const wd = WALL_WIDTHS[key], ok = fits(x, wd);
    if (ok) placed.push({ x, wd });
    out[key] = ok ? x : null;
  };
  put("door", Math.min(Math.max(mid - 40, boardRight + WALL_MARGIN), w - WALL_MARGIN - WALL_WIDTHS.door));
  for (const [key, at] of Object.entries(WALL_AT)) put(key, at(w, mid));
  return out;
}

export function isGithubUrl(url) {
  return typeof url === "string" && url.startsWith("https://github.com/");
}

// A sub-agent has no pane of its own: it takes its parent's pane (terminals()[].parent, spike S7).
// What an agent is called on its tag, the Bar and the panel: its tab's name when someone named it,
// else its pane's name, else its repo (with the branch when it isn't main or master), else its folder.
// A tab Herdr calls by its number ("2") says nothing about the work, so it is the last resort.
export function agentName({ tabName = "", tabNamed, paneName = null, repo = null, cwd = null, branch = null }) {
  const named = tabNamed ?? (!!tabName && !/^\d+$/.test(tabName));
  if (named && tabName) return tabName;
  if (paneName) return paneName;
  const where = (repo ? repo.split("/").pop() : "") || folderName(cwd);
  if (!where) return tabName ? `Tab ${tabName}` : "Agent";
  return branch && branch !== "main" && branch !== "master" ? `${where} · ${branch}` : where;
}

// The agents above a terminal, nearest first (a sub-agent's parent, its parent's parent...), stopping
// at a loop. `parentOf`: address -> parent address.
function ancestors(address, parentOf) {
  const out = [], seen = new Set([address]);
  for (let at = parentOf.get(address); at != null && !seen.has(at); at = parentOf.get(at)) { seen.add(at); out.push(at); }
  return out;
}

// Each place also says who its parent is (`parent`, null for a worker with its own pane) and rolls up
// every sub-agent under it, sub-agents of sub-agents included: `subAgents` { total, active (working),
// blocked }, so a worker shows at a glance what its helpers are doing.
export function placeAgents({ agents = [], panes = [], terminals = [], spaces = [], repoOf = {} } = {}) {
  const seen = new Map(); // a derived name -> how many agents have it so far
  const parentOf = new Map(terminals.filter(t => t?.parent).map(t => [t.address, t.parent]));
  const places = agents.map(a => {
    let pane = panes.find(p => p.terminal === a.address);
    if (!pane) for (const up of ancestors(a.address, parentOf)) if ((pane = panes.find(p => p.terminal === up))) break;
    const cwd = pane?.cwd ?? null;
    const branch = pane?.branch ?? null;
    const space = spaces.find(s => s.id === a.space);
    const machine = space?.machine ?? null;
    const repo = cwd ? repoOf[cwdKey(cwd, machine)] ?? null : null;
    const tab = space?.tabs?.find(t => t.id === a.tab), since = tab?.changed_at ?? null;
    let name = agentName({ tabName: a.tab_name ?? "", tabNamed: tab?.named, paneName: a.pane_name ?? null, repo, cwd, branch });
    if (name !== a.tab_name) { const n = (seen.get(name) ?? 0) + 1; seen.set(name, n); if (n > 1) name = `${name} ${n}`; }
    return { address: a.address, status: a.status, name, space: a.space ?? null, spaceName: a.space_name,
      cwd, branch, machine, repo, since, parent: parentOf.get(a.address) ?? null, subAgents: { total: 0, active: 0, blocked: 0 } };
  });
  const byAddress = new Map(places.map(p => [p.address, p]));
  for (const p of places) for (const up of ancestors(p.address, parentOf)) addSub(byAddress.get(up)?.subAgents, p);
  return places;
}

// Count sub-agent p into a { total, active, blocked } rollup; no rollup (a parent that isn't an agent): nothing.
function addSub(counts, p) {
  if (!counts) return;
  counts.total++;
  if (p.status === "working") counts.active++;
  if (p.status === "blocked") counts.blocked++;
}

// Dependabot and the like: a Bot account (GraphQL __typename) or an app login ending in "[bot]".
export function isBotAuthor(author) {
  return !!author && (author.__typename === "Bot" || String(author.login ?? "").endsWith("[bot]"));
}

export function classifyPr(pr, repoNames, places) {
  const on = places.some(p => (p.status === "working" || p.status === "blocked") && repoNames.includes(p.repo)
    && (p.branch === null || p.branch === pr.branch));
  const failing = pr.checks === "FAILURE" || pr.checks === "ERROR";
  const running = pr.checks === "PENDING" || pr.checks === "EXPECTED";
  const conflict = pr.mergeable === "CONFLICTING";
  if (!on && (failing || conflict)) return { group: "stuck", reason: failing ? "checks failing" : "conflicts" };
  if (!on && !pr.draft && !running) return { group: "ready", reason: "ready to merge" };
  return { group: "inflight", reason: on ? "agent on it" : running ? "checks running" : "draft" };
}

const byTsAsc = (a, b) => (a.ts == null) - (b.ts == null) || (a.ts ?? 0) - (b.ts ?? 0);
// Plain string order, so ties never depend on the input's order.
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byTsDesc = (a, b) => (a.ts == null) - (b.ts == null) || (b.ts ?? 0) - (a.ts ?? 0);
const isDim = row => row.dots.length === 0 && row.needs === 0 && row.inflight === 0 && row.backlog === 0;
const dot = p => ({ address: p.address, status: p.status });

// The space a placed agent works in, as an index into office.spaces, or null when its space isn't
// listed (officeSpaces): such an agent goes to Other.
export function spaceIndex(place, office) {
  if (place?.space == null) return null;
  const i = office.spaces.findIndex(p => p.space === place.space);
  return i < 0 ? null : i;
}

export function boardModel({ office, board, places, now }) {
  const rows = [], spaces = [], needsYou = [];
  const placed = new Set(), seenPr = new Set(), signals = {};
  const agents = new Set(places.map(p => p.address));
  const spaceIx = places.map(p => spaceIndex(p, office, board));
  for (const [pi, sp] of office.spaces.entries()) {
    const repoData = sp.repos.map(r => [r, board?.repos?.[r]]);
    const mine = places.filter((_, i) => spaceIx[i] === pi);
    mine.forEach(p => placed.add(p));
    let needs = 0, backlog = 0, extraPrs = 0, stuck = 0, ready = 0;
    const inflight = [], issues = [], notFound = [], bots = [];
    for (const [r, d] of repoData) {
      if (!d) continue;
      if (d.found === false) { notFound.push(r); continue; }
      const repoNames = d.name && d.name !== r ? [r, d.name] : [r];
      for (const pr of d.prs) {
        const { group, reason } = classifyPr(pr, repoNames, places);
        const item = { kind: "pr", repo: r, number: pr.number, title: pr.title, url: pr.url, ts: Date.parse(pr.updatedAt), reason };
        // Bot PRs (Dependabot and friends) never count: they get a quiet list of their own.
        if (pr.bot) bots.push({ ...item, bot: true });
        else if (group === "inflight") inflight.push(item);
        else {
          needs++;
          if (group === "stuck") stuck++;
          if (group === "ready") ready++;
          // A repo in two spaces counts on both rows, but needs you once.
          if (!seenPr.has(item.url)) { seenPr.add(item.url); needsYou.push(item); }
        }
      }
      extraPrs += Math.max(0, d.prCount - d.prs.length);
      backlog += d.issueCount;
      for (const i of d.issues) issues.push({ kind: "issue", repo: r, number: i.number, title: i.title, url: i.url,
        ts: Date.parse(i.updatedAt), reason: null });
    }
    signals[sp.key] = { stuck, ready };
    for (const p of mine) if (p.status === "blocked") {
      needs++;
      needsYou.push({ kind: "agent", repo: p.repo, number: null, title: p.name, url: null, ts: p.since,
        reason: "waiting on you", address: p.address, space: sp.key });
    }
    inflight.sort(byTsDesc);
    issues.sort(byTsDesc);
    bots.sort(byTsDesc);
    const row = { key: sp.key, name: sp.name, short: sp.short, other: false, dots: mine.map(dot),
      needs, inflight: inflight.length, backlog, dim: false, notFound };
    row.dim = isDim(row);
    rows.push(row);
    const shownIssues = issues.slice(0, 5);
    const subAgents = { total: 0, active: 0, blocked: 0 };
    for (const p of mine) if (agents.has(p.parent)) addSub(subAgents, p);
    spaces.push({ key: sp.key, stuck, ready, subAgents, inflightAll: inflight.map(x => x.url), name: sp.name, repos: sp.repos, notFound, needs, inflightCount: inflight.length, issueCount: backlog,
      bots: bots.slice(0, 5), botsMore: Math.max(0, bots.length - 5),
      inflight: inflight.slice(0, 5), inflightMore: Math.max(0, inflight.length - 5) + extraPrs,
      issues: shownIssues, issuesMore: Math.max(0, backlog - shownIssues.length),
      moreUrl: "https://github.com/pulls?q=" + encodeURIComponent("is:open " + sp.repos.map(r => "repo:" + r).join(" ")),
      issuesMoreUrl: "https://github.com/issues?q=" + encodeURIComponent("is:open is:issue " + sp.repos.map(r => "repo:" + r).join(" ")) });
  }
  const others = places.filter(p => !placed.has(p));
  // Blocked agents in no listed space still need you, and count in the total, but on no space row.
  const otherBlocked = others.filter(p => p.status === "blocked");
  for (const p of otherBlocked)
    needsYou.push({ kind: "agent", repo: p.repo, number: null, title: p.name, url: null, ts: p.since,
      reason: "waiting on you", address: p.address, space: null });
  const other = { name: "Other", short: "Other", other: true, dots: others.map(dot), needs: 0, inflight: 0, backlog: 0, dim: false, notFound: [] };
  other.dim = isDim(other);
  const inflightUrls = new Set(spaces.flatMap(p => p.inflightAll));
  for (const p of spaces) delete p.inflightAll;
  const totals = { needs: needsYou.length, inflight: inflightUrls.size };
  rows.push(other);
  needsYou.sort(byTsAsc);
  // The same rows, most urgent first (rankNeedsYou): needsYou keeps its wait order for the card.
  const triage = rankNeedsYou(needsYou, { now, signals });
  return { rows, needsYou, spaces, totals, triage, signals };
}

// ---- Triage: who to unblock first ----
// A blocked agent's urgency is how long it has waited, plus a bonus when its space also has work
// stuck on GitHub (failing checks or conflicts) or ready to merge: unblocking it likely clears those
// too. The bonuses are in the same unit as the wait, so they read as "counts as N minutes more".
export const TRIAGE_WEIGHTS = { stuckMs: 30 * 60_000, readyMs: 10 * 60_000 };

// `items`: needsYou rows; an agent row may carry `space` (the space's key). `signals`: space key ->
// { stuck, ready } PR counts. Agents come first, most urgent first; an agent with an unknown wait (no
// ts) has urgency null and goes after those with one. Other rows follow, oldest first. Ties break on
// address or url, so the order never depends on the input's. Returns copies with `urgency` set.
export function rankNeedsYou(items = [], { now = 0, signals = {} } = {}) {
  const urgency = (item) => {
    if (item.kind !== "agent" || item.ts == null) return null;
    const s = signals[item.space] ?? {};
    return Math.max(0, now - item.ts) + (s.stuck > 0 ? TRIAGE_WEIGHTS.stuckMs : 0) + (s.ready > 0 ? TRIAGE_WEIGHTS.readyMs : 0);
  };
  const key = (i) => String(i.address ?? i.url ?? "");
  return items.map((i) => ({ ...i, urgency: urgency(i) })).sort((a, b) =>
    Number(a.kind !== "agent") - Number(b.kind !== "agent")
    || Number(a.urgency == null) - Number(b.urgency == null)
    || (b.urgency ?? 0) - (a.urgency ?? 0)
    || (a.kind === "agent" ? 0 : byTsAsc(a, b))
    || byText(key(a), key(b)));
}

// The Needs-You Card's rows, most urgent first. `waiting`: [{ address, at }], `at` being since when the
// card has seen the agent blocked. Each agent's space and its space's signals come from the board
// model; with no model, Urgency is the wait alone. Returns copies with `urgency` set.
export function needsYouOrder({ waiting = [], model = null, now = 0 } = {}) {
  const spaceOf = new Map((model?.needsYou ?? []).filter(i => i.kind === "agent").map(i => [i.address, i.space]));
  const at = new Map(waiting.map(w => [w.address, w]));
  const items = waiting.map(w => ({ kind: "agent", address: w.address, ts: w.at, space: spaceOf.get(w.address) ?? null }));
  return rankNeedsYou(items, { now, signals: model?.signals ?? {} }).map(i => ({ ...at.get(i.address), urgency: i.urgency }));
}

// ---- Stalled agents ----
// How long a working agent may go without a state change or any activity before it looks stalled.
export const STALL_MS = 15 * 60_000;

// When each terminal last showed activity: a new report from its agent (terminals()[].report, the
// message an agent sends as it works) or a new status. `seen`: address -> { report, at }, the last
// answer. A terminal seen for the first time counts from `now`, so a reload never flags a busy agent;
// one that went away is dropped. Returns the same `seen` when nothing changed.
export function noteActivity(seen = {}, terminals = [], now = 0) {
  const next = {};
  let changed = false;
  for (const t of terminals ?? []) {
    if (!t?.address) continue;
    const report = JSON.stringify([t.report?.msg ?? null, t.report?.state ?? t.status ?? null]), was = seen[t.address];
    if (was && was.report === report) next[t.address] = was;
    else { next[t.address] = { report, at: now }; changed = true; }
  }
  if (!changed && Object.keys(seen).length !== Object.keys(next).length) changed = true;
  return changed ? { seen: next, changed } : { seen, changed };
}

// Working agents whose last transition (`since`, the status change) and last activity (`activityAt`,
// optional) are both more than `thresholdMs` ago, longest stall first, ties by address. Only "working"
// counts: a blocked agent already needs you, and this list never adds to that count. An agent with no
// known time is never flagged. A threshold that isn't a positive number falls back to STALL_MS.
export function detectStalledAgents(agents = [], now = 0, thresholdMs = STALL_MS) {
  const limit = typeof thresholdMs === "number" && thresholdMs > 0 ? thresholdMs : STALL_MS;
  const out = [];
  for (const a of agents ?? []) {
    if (a?.status !== "working") continue;
    const times = [a.since, a.activityAt].filter((t) => typeof t === "number");
    if (!times.length) continue;
    const stalledMs = now - Math.max(...times);
    if (stalledMs > limit) out.push({ address: a.address, stalledMs });
  }
  return out.sort((a, b) => b.stalledMs - a.stalledMs || byText(a.address, b.address));
}

// A worker's name tag. `sinceMs`: how long it has held its status (null: unknown); `stalledMs`: how
// long it has been stalled (detectStalledAgents), or null. A stalled worker reads "stalled 25m" but
// keeps its status: only a blocked one needs you. `subAgents`: its Rollup (placeAgents), shown as
// "+4 · 2 need you" on the tag and in words (`rollupLong`) where there is room; `stalledLong` is the
// stalled warning in words.
export function workerTag({ status, sinceMs = null, stalledMs = null, subAgents = null } = {}) {
  const stalled = status === "working" && typeof stalledMs === "number";
  const word = status === "blocked" ? "waiting" : stalled ? "stalled" : String(status ?? "").toLowerCase();
  const ms = stalled ? stalledMs : sinceMs;
  const state = typeof ms === "number" ? `${word} ${stateAge(ms)}` : word;
  const total = subAgents?.total ?? 0, blocked = subAgents?.blocked ?? 0, active = subAgents?.active ?? 0;
  let rollup = null, rollupLong = null;
  if (total > 0) {
    const needs = blocked && `${blocked} need${blocked === 1 ? "s" : ""} you`;
    rollup = needs ? `+${total} · ${needs}` : `+${total}`;
    const parts = [active && `${active} working`, needs].filter(Boolean);
    rollupLong = `${total} sub-agent${total === 1 ? "" : "s"}${parts.length ? ": " + parts.join(", ") : ""}`;
  }
  const stalledLong = stalled ? `Stalled: nothing new for ${stateAge(stalledMs)}` : null;
  return { state, stalled, stalledLong, rollup, rollupLong, rollupBlocked: blocked > 0 };
}

// The room's carpet zones: one per Herdr space in Herdr's order, empty ones too (a free desk
// starts an agent there), then Other for agents in no listed space. With nothing, one nameless zone.
// Keyed by space id, so renaming a space keeps its place and colour.
// Every Agent has a Desk, a Sub-agent too: it sits in its own space's zone, right after the nearest
// agent above it in that zone (so a worker's sub-agents sit beside it), and its parent's tag carries the
// Rollup. `addresses` are the desks' agents in that order, which is also Herdr's agent order.
export function spaceZones({ office, places }) {
  const zones = office.spaces.map((p, i) => ({ key: p.key ?? "p:" + p.name, name: p.name, index: i, space: p.space ?? null,
    folder: p.folder ?? null, machine: p.machine ?? null, addresses: [] }));
  const other = { key: "other", name: "Other", index: null, space: null, folder: null, machine: null, addresses: [] };
  const byAddress = new Map(places.map(p => [p.address, p]));
  const parentOf = new Map(places.filter(p => byAddress.has(p.parent)).map(p => [p.address, p.parent]));
  const zoneOf = new Map(places.map(p => { const i = spaceIndex(p, office); return [p.address, i == null ? other : zones[i]]; }));
  // The agents whose desks come right after each agent's: those whose nearest agent above in their zone it is.
  const followers = new Map(), hasAgentAbove = new Set();
  for (const p of places) {
    const above = ancestors(p.address, parentOf).find(up => zoneOf.get(up) === zoneOf.get(p.address));
    if (above == null) continue;
    if (!followers.has(above)) followers.set(above, []);
    followers.get(above).push(p);
    hasAgentAbove.add(p.address);
  }
  const withDesk = new Set();
  const giveDesk = (p) => {
    if (withDesk.has(p.address)) return;
    withDesk.add(p.address);
    zoneOf.get(p.address).addresses.push(p.address);
    for (const q of followers.get(p.address) ?? []) giveDesk(q);
  };
  // Agents with no agent above them in their zone first, in Herdr's order, each followed by its
  // sub-agents; then any left over because their parents loop.
  for (const p of places) if (!hasAgentAbove.has(p.address)) giveDesk(p);
  for (const p of places) giveDesk(p);
  const out = [...zones];
  if (other.addresses.length) out.push(other);
  return out.length ? out : [{ key: "other", name: "", index: null, addresses: [] }];
}

// The folder a new agent in this zone starts in: the focused agent's if it is in the zone, else the
// first of the zone's agents with one, else the space's own folder; only folders on `machine` count
// (the zone's space's machine when it has one). None for Other.
export function zoneFolder(zone, places, { focused = null, machine = null } = {}) {
  if (zone?.index == null) return null;
  const on = zone.space != null ? zone.machine ?? null : machine;
  const ok = places.filter(p => zone.addresses.includes(p.address) && p.cwd && (p.machine ?? null) === on);
  return (ok.find(p => p.address === focused) ?? ok[0])?.cwd ?? zone.folder ?? null;
}

// What the Bar says about an agent: its space (or Other), name, status and branch; null if unknown.
export function agentContext({ office, board, places, address }) {
  const p = places.find(x => x.address === address);
  if (!p) return null;
  const i = spaceIndex(p, office);
  return { space: i == null ? "Other" : office.spaces[i].name, name: p.name, status: p.status, branch: p.branch ?? null };
}

// The needs-you rows in the order the dock lists them: the triage (agents most urgent first, then
// the PRs), else the wait order.
export const needsRows = (model) => model.triage ?? model.needsYou;

// Everything the dock lists that opens, in its order, with the row ids it draws them under:
// the arrow keys walk this list. An agent opens the panel on it; the rest open a GitHub URL.
export function boardTargets(model) {
  const out = [], add = (id, item) => out.push({ id, address: item.kind === "agent" ? item.address : null, url: item.kind === "agent" ? null : item.url });
  needsRows(model).forEach((item, i) => add(`needs-${i}`, item));
  model.spaces.forEach((p, pi) => {
    p.inflight.forEach((item, i) => add(`pr-${pi}-${i}`, item));
    if (p.inflightMore > 0) out.push({ id: `pr-more-${pi}`, address: null, url: p.moreUrl });
    p.issues.forEach((item, i) => add(`issue-${pi}-${i}`, item));
    if (p.issuesMore > 0) out.push({ id: `issue-more-${pi}`, address: null, url: p.issuesMoreUrl });
    p.bots.forEach((item, i) => add(`bot-${pi}-${i}`, item));
    if (p.botsMore > 0) out.push({ id: `bot-more-${pi}`, address: null, url: p.moreUrl });
  });
  return out;
}

// The selection after an arrow press: one step along ids, stopping at the ends. A selection that is
// gone (the list changed) starts again from the top going down, or the bottom going up.
export function moveSelection(ids, current, delta) {
  if (!ids.length) return null;
  const at = ids.indexOf(current);
  if (at < 0) return delta > 0 ? ids[0] : ids.at(-1);
  return ids[Math.max(0, Math.min(ids.length - 1, at + delta))];
}

// Beside a space's heading in the board panel: "2 need you · 0 in flight · 3 issues".
export function spaceCounts({ needs, inflightCount, issueCount }) {
  return [[needs, needs === 1 ? "needs you" : "need you"], [inflightCount, "in flight"], [issueCount, issueCount === 1 ? "issue" : "issues"]]
    .map(([n, what]) => ({ text: `${n} ${what}`, zero: n === 0 }));
}

export function wallRows(rows, slots) {
  let out = rows.filter(r => !(r.other && r.dots.length === 0));
  while (out.length > slots) {
    const spaceIdx = out.map((r, i) => (r.other ? -1 : i)).filter(i => i >= 0);
    if (spaceIdx.length === 0) break;
    const dimIdx = spaceIdx.filter(i => out[i].dim);
    const drop = (dimIdx.length ? dimIdx : spaceIdx).at(-1);
    out = out.filter((_, i) => i !== drop);
  }
  return out;
}

// How long an agent has held its state, as a tag says it: "now" under a minute, else formatAge ("12m").
export function stateAge(ms) {
  return ms < 60_000 ? "now" : formatAge(ms);
}

export function formatAge(ms) {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export function updatedLabel(board, now) {
  if (!board) return "loading";
  if (!board.ok) return "offline";
  return `updated ${ageWords(now - (board.at ?? now))}`;
}

// `repos`/`fetched`: the office's repos and the last data's; a repo never fetched (just added to
// office.json) makes the timer due after a minute rather than refreshMinutes.
export function fetchDue({ now, lastAttempt, at, running, visible, refreshMinutes, reason, repos = [], fetched = {} }) {
  if (running) return false;
  if (reason === "manual") return true;
  const sinceAttempt = now - (lastAttempt ?? 0);
  if (reason === "board") return now - (at ?? 0) >= 60_000 && sinceAttempt >= 60_000;
  const missing = repos.some((r) => !Object.hasOwn(fetched ?? {}, r));
  if (reason === "timer") return !!visible && sinceAttempt >= (missing ? 60_000 : refreshMinutes * 60_000);
  return false;
}

export function buildQuery(repos) {
  const aliases = repos.map((r, i) => { const [owner, name] = r.split("/");
    return `  r${i}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { ...repo }`; }).join("\n");
  return `query {\n${aliases}\n}\nfragment repo on Repository {
  nameWithOwner
  pullRequests(states: OPEN, first: 20, orderBy: {field: UPDATED_AT, direction: DESC}) {
    totalCount
    nodes { number title url isDraft headRefName mergeable updatedAt author { login __typename }
            commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } }
  }
  issues(states: OPEN, first: 5, orderBy: {field: UPDATED_AT, direction: DESC}) {
    totalCount
    nodes { number title url updatedAt }
  }
}`;
}

const cut = s => String(s ?? "").slice(0, 80);

export function parseGraphql(stdout, repos) {
  const offline = { ok: false, error: "no data from GitHub" };
  let data;
  try { data = JSON.parse(stdout)?.data; } catch { return offline; }
  if (!data || typeof data !== "object") return offline;
  try {
    const out = {};
    repos.forEach((r, i) => {
      const d = data["r" + i];
      if (!d) { out[r] = { found: false, name: null, prCount: 0, prs: [], issueCount: 0, issues: [] }; return; }
      out[r] = {
        found: true,
        name: typeof d.nameWithOwner === "string" ? d.nameWithOwner.toLowerCase() : null,
        prCount: d.pullRequests?.totalCount ?? 0,
        prs: (d.pullRequests?.nodes ?? []).filter(Boolean).map(p => ({
          number: p.number, title: cut(p.title), url: p.url, draft: !!p.isDraft, branch: p.headRefName,
          mergeable: p.mergeable, checks: p.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state ?? null, updatedAt: p.updatedAt,
          bot: isBotAuthor(p.author) })),
        issueCount: d.issues?.totalCount ?? 0,
        issues: (d.issues?.nodes ?? []).filter(Boolean).map(n => ({ number: n.number, title: cut(n.title), url: n.url, updatedAt: n.updatedAt })),
      };
    });
    return { ok: true, repos: out };
  } catch { return offline; }
}

// ---- After a reveal: who gets the keyboard ----
// A reveal sends no focus command, because the room can't tell a jump to the agent already focused
// from the palette opening. `herdr-app status` can: it lists what is open over the window
// (["frame-palette"]). No overlay means it was a jump, made while the view was hidden, so what the
// panel now shows is given the keyboard. An overlay, or a status that can't be read: touch nothing.
export function overlaysFromStatus(stdout) {
  try {
    const o = JSON.parse(stdout)?.overlays;
    return Array.isArray(o) ? o : null;
  } catch { return null; }
}

export function revealFocusAction({ overlays, view }) {
  return Array.isArray(overlays) && overlays.length === 0 ? view : "none";
}

// Owners worth adding: the GitHub owners of the repos open terminals are in (repoOf, cwd key -> "owner/repo"),
// once each, in lowercase and sorted, leaving out those already listed.
export function ownerSuggestions(owners, repoOf) {
  const have = new Set(owners.map((o) => o.trim().toLowerCase())), out = [];
  for (const r of Object.values(repoOf ?? {})) {
    const o = typeof r === "string" && r.includes("/") ? r.split("/")[0].toLowerCase() : null;
    if (o && OWNER_RE.test(o) && !have.has(o)) { have.add(o); out.push(o); }
  }
  return out.sort();
}

// ---- Keys per platform ----
// Herdr keeps one keys.json per machine: cmd keys on macOS (its keys.macos.json), ctrl-shift on Linux
// and Windows (its keys.json). The office ships the same pair at the repository root: keys.macos.json
// and keys.json. Hints read what the person actually bound (keys()), so a rebinding shows, and fall back
// to these defaults only when there are no bindings to read (herdr-app check).
export const KEYS_SECTION = "layout:office";
export const OFFICE_ACTIONS = {
  panel: "office.panel", agent: "office.agent", board: "office.board",
  refresh: "office.refresh", start: "office.start", newSpace: "office.new-space",
  settings: "office.settings", quota: "office.quota",
};
// The Linux and Windows keys avoid Herdr's own ctrl-shift keys (o splits, e splits down, k picks...),
// IBus's ctrl-shift-u and -e, and shifted digits, which some keyboard layouts can't type with ctrl.
// ctrl-shift-n is Herdr's space.new: the office's new space takes it over, as cmd-n does on macOS.
export const DEFAULT_BINDINGS = {
  macos: { panel: "cmd-shift-o", agent: "cmd-shift-1", board: "cmd-shift-2", refresh: "cmd-shift-r", start: "cmd-shift-n", newSpace: "cmd-n", settings: "cmd-shift-,", quota: "cmd-shift-m" },
  other: { panel: "ctrl-shift-h", agent: "ctrl-shift-a", board: "ctrl-shift-g", refresh: "ctrl-shift-r", start: "ctrl-shift-d", newSpace: "ctrl-shift-n", settings: "ctrl-shift-s", quota: "ctrl-shift-m" },
};
const isMac = (platform) => (platform ?? "macos") === "macos";

// The key that runs an action: the platform's default when the person bound it, else their first key
// for it. Null when keys are bound but none runs this action, since then no key works.
export function officeKey(action, platform, bindings = []) {
  const def = DEFAULT_BINDINGS[isMac(platform) ? "macos" : "other"][action];
  if (!bindings?.length) return def;
  const bound = bindings.filter((b) => (b.section === KEYS_SECTION || b.section === "global") && b.action === OFFICE_ACTIONS[action]).map((b) => b.keys);
  return bound.includes(def) ? def : bound[0] ?? null;
}

// One keystroke's modifiers and key, keys.json grammar ("ctrl--" is ctrl and minus).
const MODIFIER = { ctrl: "ctrl", control: "ctrl", alt: "alt", option: "alt", shift: "shift", fn: "fn",
  cmd: "cmd", super: "cmd", win: "cmd", platform: "cmd", secondary: "secondary" };
function parseStroke(stroke, mac) {
  const parts = stroke.split("-"), mods = new Set();
  let key = "";
  for (let i = 0; i < parts.length; i++) {
    const m = MODIFIER[parts[i].toLowerCase()];
    if (m && i < parts.length - 1) { mods.add(m === "secondary" ? (mac ? "cmd" : "ctrl") : m); continue; }
    key = parts.slice(i).join("-") || "-";
    break;
  }
  return { mods, key };
}
const KEY_NAMES = { escape: "Esc", pageup: "Page Up", pagedown: "Page Down" };
const keyName = (k) => KEY_NAMES[k.toLowerCase()] ?? k.charAt(0).toUpperCase() + k.slice(1);

// The hint shown beside a button: macOS symbols (⌘⇧O), and on Linux and Windows the labels Herdr's
// own palette uses (Ctrl ⇧ O).
export function keyLabel(keys, platform) {
  const mac = isMac(platform);
  const order = mac ? [["ctrl", "⌃"], ["alt", "⌥"], ["cmd", "⌘"], ["shift", "⇧"], ["fn", "Fn"]]
    : [["ctrl", "Ctrl"], ["alt", "Alt"], ["cmd", "Super"], ["fn", "Fn"], ["shift", "⇧"]];
  return keys.trim().split(/\s+/).map((stroke) => {
    const { mods, key } = parseStroke(stroke, mac);
    return [...order.filter(([m]) => mods.has(m)).map(([, s]) => s), keyName(key)].join(mac ? "" : " ");
  }).join(", ");
}

// The key in an accessibility label, in keys.json words for the platform: cmd on macOS, super (the
// Windows or Super key) elsewhere, never "secondary".
export function keySpoken(keys, platform) {
  const mac = isMac(platform);
  return keys.trim().split(/\s+/).map((stroke) => {
    const { mods, key } = parseStroke(stroke, mac);
    const words = ["ctrl", "alt", mac ? "cmd" : null, "shift", "fn"].filter((m) => m && mods.has(m));
    if (!mac && mods.has("cmd")) words.unshift("super");
    return [...words, key.toLowerCase()].join("-");
  }).join(" ");
}

// Every action's hint, or null for an action no key runs.
export function officeHints(platform, bindings = []) {
  return Object.fromEntries(Object.keys(OFFICE_ACTIONS).map((action) => {
    const keys = officeKey(action, platform, bindings);
    return [action, keys ? { label: keyLabel(keys, platform), spoken: keySpoken(keys, platform) } : null];
  }));
}

// An accessibility label with its key, when one runs it.
export const withKey = (text, hint) => (hint ? `${text} (${hint.spoken})` : text);

// Opening a link in the browser: `open` on macOS, `xdg-open` on Linux, and on Windows the URL handler
// through rundll32 (cmd's `start` would split the URL at every &).
export function openUrlCommand(url, platform) {
  if (platform === "windows") return ["rundll32", ["url.dll,FileProtocolHandler", url]];
  return [isMac(platform) ? "open" : "xdg-open", [url]];
}

// The demo as a capture script turns it (main.js's demo-* commands): `status` maps a worker's
// address to the status it shows now, and `focus` names the worker whose desk was opened.
export function demoTurn(list, turn) {
  const { status = {}, focus = null } = turn ?? {};
  return list.map((a) => ({ ...a, status: status[a.address] ?? a.status, focused: focus ? a.address === focus : a.focused }));
}

// demo-ask: the worker at `address` stops and asks for you, or, already asking, goes back to what
// the demo has them doing. The rest of the turn (the opened desk) stays.
export function toggleAsk(turn, address) {
  const status = { ...turn?.status };
  if (status[address]) delete status[address]; else status[address] = "blocked";
  return { status, focus: turn?.focus ?? null };
}

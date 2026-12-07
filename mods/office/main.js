import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { agents, spaces, props, run, exec, setAgentOrder, knownAgents, layout, focused, nextCommand, panes, terminals, shared, setShared,
  checking, window as appWindow, readTextFile, appHome, home, layoutOptions, settings, pickFolder, openOverlay, closeOverlay } from "herdr";
import { UI, TYPE, ART, txt, look, person, deskLook, spr, tint, at, ZONES, CATS } from "./art.js";
import { oneOf, carpetColours } from "./seeded.js";
import { waypoint, spotTaken, othersAhead, stepAlong, stepTrip, chooseOuting, catPauseMs, PATIENCE } from "./walk.js";
import { appearanceWatcher } from "./look.js";
import { shadeRoom } from "./roomlight.js";
import { WALL_H } from "./art/sprites.js";
import { placePlaques, plaqueItem, plaqueWidth, needWords, newSpaceItem, PLAQUE_H } from "./plaques.js";
import { fitOffice, toScreen, seatOf, aisleOf, route, facingOf, drawOrder, viewOrder, BODY_REACH, placeOf, wallPlan, stackLabels, walkPosition, newSpaceSpot, deskFootprint, bodyFootprint } from "./iso.js";
import { OVERVIEW, eyeOf, fitPerspective, magnify, orbit, pan, project, anchorFocus, deskFocus, zoneOverview, seatAim, zoneAim, moveTo, nudge, grab, aimAt, advance, destination, resting } from "./camera.js";
import { drawScenePiece, sceneFurniture, quotaKey, boardCaptionPoint, whiteboardHitBox } from "./scene.js";
import { FRAME_MS, frameClock, sceneBusy } from "./frames.js";
import { panelState, panelEdges, revealStep, shellFollowAction, shellMoved, isShellPane, overlaysFromStatus, revealFocusAction, repoLookupDue, jumpAction, focusLossAction, DESK_START_MS, KEYS, boardTargets, moveSelection, parseOffice, officeLook, cwdKey, placeAgents, boardModel, spaceZones, zoneFolder, officeSpaces, topicSearches, agentContext, wallRows, updatedLabel, fetchDue, wallSummary, formatAge, folderName, withKey, OFFICE_ACTIONS, isGithubUrl, demoTurn, toggleAsk, needsYouOrder, noteActivity, detectStalledAgents, workerTag, stateAge } from "./rules.js";
import { openOnAgent, revealAgent, revealTab, openBoard, showAgentView, closePanel, togglePanel } from "./panel.js";
import { fetchBoard, fetchTopics, remoteOf, openGithub } from "./github.js";
import { syncStatus, syncBlocked } from "./sync.js";
import { SettingsPanel, SETTINGS_OVERLAY, readOffice } from "./settings.js";
import { hints } from "./hints.js";
import { WallBoard, floorHud, renderBoardPanel, renderHeaderBoard, boardShown, boardFilter, setBoardFilter } from "./board.js";
import { filterKey, urgentIds, nextUrgent } from "./filters.js";
import { DEMO_OFFICE, DEMO_BOARD, DEMO_SPACES, DEMO_PANES, DEMO_REPO_OF, DEMO, DEMO_PLACES, DEMO_USAGE } from "./demo.js";
import { wallBars, usageAt, settleUsage, usageView, usageDue, readUsage, usageSourceKey, quotaCard } from "./usage.js";
import { renderQuotaCard, whiteboardButton, closesCard, quotaFocus } from "./quotacard.js";

// The Whiteboard's quota rows in demo mode, their countdowns running from when the office opened.
// Kept per minute, the countdowns' finest step. Outside demo mode they come from office.json's
// `usage` source (liveQuota). The snapshot behind them (usage) feeds the Quota Card (quotacard.js).
const DEMO_FROM = Date.now();
let demoQuota = null;
function demoQuotaNow(now = Date.now()) {
  const minute = Math.floor((now - DEMO_FROM) / 60000);
  if (demoQuota?.minute !== minute) {
    const usage = usageAt(DEMO_USAGE, minute * 60);
    demoQuota = { minute, usage, rows: wallBars(usage) };
  }
  return demoQuota;
}

// The office, drawn the way a management sim draws one: an isometric room built cell by cell
// (iso.js plans it), every agent a worker at a workstation, one carpet zone per Herdr space. Idle and done
// workers get up now and then for the cooler, the coffee, a window or a chat, keeping to the
// walkways; the cat wanders. A HUD over the room's top corners says who needs you and how the
// spaces stand.

const NARROW = 900; // below this floor width the spaces card shows one summary line
const WALK = 0.0016, CAT_WALK = 0.0011; // cells per ms
const canWalk = (a) => a.status === "idle" || a.status === "done";
// A walker or the cat glides to its next waypoint over the leg's time (the Classic view; GPUI animates it).
const glide = (el, ms) => ["left", "top"].reduce((e, side) => e.transition(side, { duration: ms, easing: "linear" }), el);
// The agent an empty desk or a new space starts: the first one installed, as Herdr's own menu orders them.
const agentToStart = async () => { for (const agent of await knownAgents()) if (agent.installed) return agent; return null; };
const POSE = { working: "sit-work", idle: "sit-idle", done: "sit-done", blocked: "sit-ask" };
const STATUS_WORD = { working: "Working", blocked: "Needs you", done: "Done", idle: "Idle" };
const TAG_H = 22, TAG_MAX = 170; // a name tag's height and widest
const SCENE_PREF = "office.scene";

// The room's shell (floor, carpets, walls and what hangs on them) changes only with the plan, the
// hour and the door: a retained view of its own, rebuilt only then.
class Room extends View {
  init(p) { this.p = p; }
  update(p) { this.p = p; }
  render() { return drawRoom(this.p); }
}

function drawRoom(p) {
  {
    const { w, h, g, zones, hour, minute, door, mood } = p;
    const k = g.k, P = (x, y, z = 0) => toScreen(g, x, y, z), out = [];
    const cell = (name, x, y) => { const [sx, sy] = P(x, y); return at(sx, sy).child(spr(name, k, mood)); };
    for (let x = 0; x < g.W; x++) for (let y = 0; y < g.D; y++) out.push(cell(`floor-${(x * 7 + y * 3 + (x * y) % 5) % 4}`, x, y));
    for (const z of zones) {
      for (let x = z.x; x < z.x + z.w; x++) for (let y = z.y; y < z.y + z.d; y++) {
        const [sx, sy] = P(x, y), el = at(sx, sy).child(tint("carpet-mask", z.color, k, mood)).child(spr("carpet-weave", k, mood));
        if (y === z.y) el.child(spr("carpet-edge-n", k, mood));
        if (y === z.y + z.d - 1) el.child(spr("carpet-edge-s", k, mood));
        if (x === z.x) el.child(spr("carpet-edge-w", k, mood));
        if (x === z.x + z.w - 1) el.child(spr("carpet-edge-e", k, mood));
        out.push(el);
      }
    }
    const wp = wallPlan(g.W, g.D), sky = mood;
    const rightAt = {};
    for (const [key, x] of Object.entries(wp.right)) if (x != null) rightAt[x] = key === "board" ? "wall-r-board-0" : key === "art" ? "wall-r-art" : `wall-r-window-${sky}`;
    if (wp.right.board != null) rightAt[wp.right.board + 1] = "wall-r-board-1";
    for (let y = g.D - 1; y >= 0; y--) {
      const name = y === wp.left.door ? (door ? "wall-l-door-open" : "wall-l-door") : y === wp.left.clock ? "wall-l-clock" : y === wp.left.cork ? "wall-l-cork" : "wall-l";
      out.push(cell(name, 0, y));
    }
    for (let x = 0; x < g.W; x++) out.push(cell(rightAt[x] ?? "wall-r", x, 0));
    out.push(cell("wall-corner", 0, 0));
    // The clock's hands, as dots along each hand on the wall's plane.
    if (wp.left.clock != null) {
      const cy = wp.left.clock + 0.5, m = minute / 60, hr = ((hour % 12) + m) / 12;
      const hand = (turn, dots, size, color) => {
        const angle = turn * 2 * Math.PI;
        for (let dot = 1; dot <= dots; dot++) {
          const reach = dot / dots, [sx, sy] = P(0, cy + Math.sin(angle) * 0.17 * reach, 72 + Math.cos(angle) * 7.2 * reach);
          out.push(div().absolute().left(sx - size / 2).top(sy - size / 2).size(size).bg(color));
        }
      };
      hand(hr, 4, Math.max(1.5, 1.6 * k), shadeRoom("#2a2622", mood));
      hand(m, 6, Math.max(1, 1.1 * k), shadeRoom("#c2341e", mood));
    }
    return div().absolute().left(0).top(0).w(w).h(h).bg(shadeRoom(UI.backdrop, mood)).children(out);
  }
}

// One workstation, retained: desk, monitor in its state, chair, and the worker when they are at it.
// It rebuilds only when its own agent, the scale or the night changes, not on every walker step.
class Desk extends View {
  init(p) { this.p = p; }
  update(p) { this.p = p; }
  render() { return this.p.owner.deskEl(this.p); }
}

// Projection and painting run in separate retained views. Moving creatures leave the
// room and stationary workstations in place, and a single view stays within Herdr's script budget.
class ScenePiece extends View {
  init(p) { this.p = p; }
  update(p) { this.p = p; }
  render() { return drawScenePiece(this.p.scene, this.p.part); }
}

export default class Office extends View {
  init(_p, cx) {
    // The settings dialog is this mod opened with props { role: "settings" }: it is only that.
    if (props()?.role === "settings") { this.settingsView = cx.new(SettingsPanel, {}); return; }
    this.size = { width: 1200, height: 420 }; // until the room reports its own
    this.seed = Math.trunc(Math.random() * 0x7fffffff); // this run's desks and cat (deskLook, the coat)
    this.trips = {};     // address → that worker's trip away from their desk (walk.js)
    this.seats = {};     // address → its desk in the plan
    this.since = {};     // address → { status, at }: since when it has been so
    this.activity = {};  // address → { report, at }: when its agent last reported something new (noteActivity)
    this.stalled = new Map(); // address → how long a working agent has been Stalled (detectStalledAgents)
    this.geo = null;
    this.sceneMode = shared(SCENE_PREF) === "classic" ? "classic" : "3d";
    this.view = { current: OVERVIEW, target: OVERVIEW }; // camera.js: drawn at current, easing to target
    this.viewAt = 0; // when the view last advanced
    this.cameraTarget = null; // { address, aim } or { key, aim }: the desk or zone the camera follows, and where it was
    this.cameraDrag = null;
    this.scenePending = null;
    this.sceneDisplayed = null;
    this.sceneViews = new Map();
    this.door = 0;
    this.hover = null;
    this.clock = { minute: null, second: null }; // the last ones stepWalkers saw
    this.cat = { coat: CATS[this.seed % CATS.length], path: null, i: 0, until: 0 }; // a mover (walk.js)
    this.deskSlots = [];  // per desk: its props (deskEl), as the last render laid them out
    this.deskViews = [];  // per desk: its retained view, made and updated from the timer (never from render)
    this.deskKeys = [];
    // Every copy reads office.json (saving it reloads the mod, so edits apply at once). The first to
    // find none copies office.example.json there (readOffice), so a new install shows the made-up company.
    this.office = { ...parseOffice(null), error: null };
    this.seeLook = appearanceWatcher();
    this.lookNow();
    cx.spawn(async (cx) => {
      this.office = parseOffice((await readOffice()).text);
      this.snapshot = null; // read with the old office: the next look reads afresh
      if (this.boardView) { this.syncBoard(); this.refresh("timer", cx); }
      cx.notify();
    });
    // The header's and the board's "N min ago" ticks over even when no live data changes.
    if (props()?.role === "panel-header" || props()?.role === "board") cx.timer.every(60000, (cx) => cx.notify());
    // The board copy keeps the keyboard's row in view: after the selection moves, it asks its list to
    // reveal that row (the index the last render found), never from render itself.
    if (props()?.role === "board") {
      this.boardScroll = ScrollHandle.new();
      this.boardOut = { index: null };
      this.revealedSel = null;
      cx.timer.every(100, () => {
        const sel = shared(KEYS.boardSel) ?? null;
        if (sel !== this.revealedSel && this.boardOut.index != null) { this.revealedSel = sel; this.boardScroll.scroll_to_item(this.boardOut.index); }
      });
    }
    // Role copies (Bar, header, board) take no keyboard: no focus handle, no commands.
    if (props()?.role) return;
    this.focusHandle = cx.focus_handle();
    this.quotaKeys = quotaFocus(this.focusHandle, () => cx.focus_handle()); // Tab stops on the Whiteboard and the card's Close
    // Shared values outlive a restart: a dialog remembered from before is not open now.
    if (!checking() && !props()?.demo) setShared(KEYS.settingsOpen, null);
    if (!checking()) setShared(KEYS.quotaCard, null);
    this.lastAgent = undefined; // undefined until the first look, so start-up never counts as a jump
    this.panelWas = undefined; // { open, view } at the last look
    this.roomHadKeys = undefined; // quotaKeys.holds() at the last look
    this.deskStartAt = null; // when the room last started an agent from an empty desk
    this.reveal = null; // { at, view } when a rule last revealed the panel (that view's edge sends no focus command)
    this.lastTerminal = undefined; // focused().terminal at the last look
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "focus") this.focusHandle.focus();
        else if (c === "panel") {
          // Closing: take the keyboard now rather than on the next 250 ms look.
          if (panelState(layout()).open) this.focusHandle.focus();
          togglePanel();
        }
        else if (c === "board") openBoard();
        else if (c === "refresh") this.refresh("manual", cx);
        else if (c === "scene") this.toggleScene(cx);
        else if (c === "fit") this.resetCamera(cx);
        else if (c === "focus-desk") this.focusCamera(cx);
        else if (c === "orbit-left" || c === "orbit-right") {
          this.steerCamera((s) => orbit(s, c === "orbit-left" ? -36 : 36, 0), cx);
        }
        // The Agent view: the focused agent's tab, else the active tab with its focused pane.
        else if (c === "agent") {
          if (focused()?.agent) openOnAgent(focused().agent);
          else this.revealActiveTab();
        }
        // An agent in the active space, as a click on one of its empty desks starts.
        else if (c === "start") this.startAgent(this.focusedZoneKey(), cx);
        else if (c === "new-space") this.newSpace(cx);
        else if (c === "quota") this.toggleQuotaCard();
        else if (c === "settings") {
          const open = shared(KEYS.settingsOpen);
          if (open) { setShared(KEYS.settingsOpen, null); try { closeOverlay(open); } catch { /* already gone */ } }
          else openOverlay({ mod: "office", props: { role: "settings" }, ...SETTINGS_OVERLAY });
        }
        else if (c.startsWith("demo-")) this.demoCommand(c);
        else if (c === "space-menu") this.spaceMenu(this.zonesNow().zones.find((z) => z.key === this.focusedZoneKey())?.space ?? spaces().find((x) => x.active)?.id);
        cx.notify();
      }
    });
    this.roomView = cx.new(Room, this.roomProps());
    this.boardView = cx.new(WallBoard, this.boardProps());
    // GitHub: only this (room) copy fetches, publishing through shared values. Persisted data counts
    // as the last attempt, so a restart waits out refreshMinutes like any other tick.
    this.running = false;
    this.usageRunning = false; // a usage fetch is out (fetchUsage)
    this.lastAttempt = shared(KEYS.board)?.at ?? null;
    this.pending = new Set(); // cwd keys whose git origin is being asked
    this.repoFailedAt = new Map(); // cwd key -> when its lookup last failed (retried after a while)
    this.repoCheckedAt = new Map(); // cwd key -> when it was last found to have no GitHub origin
    this.liveCwds = new Set();
    if (!checking()) cx.timer.every(30000, (cx) => this.refresh("timer", cx));
    this.agentOrder = "";
    this.hoverDrawn = null;
    this.wasVisible = true;
    cx.timer.every(250, (cx) => {
      const { flipped } = this.lookNow();
      const s = this.snap(true);
      this.watchPanel(cx); this.mapRepos(cx); this.fetchUsage(cx); this.syncOrder();
      if (this.sceneMode === "classic") this.syncRoom();
      this.syncBoard(); this.syncDesks(cx);
      // Both always run (no short-circuit): each keeps its own record up to date.
      const timedSince = this.trackSince(s.list, s.places, Date.now()), timedStall = this.trackStalls(s.list, s.terminals, Date.now());
      const timed = timedSince || timedStall;
      // Covered, minimized or on another Space, the room isn't seen, so nobody walks and nothing is
      // redrawn; the retained views, the keyboard rules and how long each agent has waited carry on.
      const visible = appWindow()?.visible !== false, shown = visible && !this.wasVisible;
      this.wasVisible = visible;
      const motion = visible && this.stepWalkers(s.list), scene = this.sceneMode === "3d" && this.updatePerspective(cx);
      if (!visible && !scene) return;
      // A desk view reports hover to the room; the room draws the note on its next look.
      const hoverMoved = this.hover !== this.hoverDrawn;
      if (motion || scene || timed || hoverMoved || shown || flipped) { this.ownRender = true; cx.notify(); }
    });
    // Walkers and the cat between corners, drawn every 42 ms, and only while one of them is mid-leg
    // (or a scene is still to be drawn or released): an idle office runs no frame timer at all.
    // updatePerspective wakes it when something wants frames, so a walk the look starts (tick runs
    // before it), a scene switch or a window shown again restarts it at once. An eased camera move
    // is stepped here too, until the view rests.
    this.frames = frameClock(cx.timer, FRAME_MS, (cx) => {
      const now = Date.now();
      if (this.sceneMode !== "3d") { if (this.sceneViews.size) this.syncScene(cx); }
      else if ((this.advanceCamera(now) || this.framesWanted(now)) && this.updatePerspective(cx, now)) { this.ownRender = true; cx.notify(); }
      return this.framesWanted(now);
    });
    this.frames.wake();
  }

  framesWanted(now) {
    return sceneBusy({ mode: this.sceneMode, leftover: this.sceneViews.size, displayed: !!this.sceneDisplayed,
      visible: this.wasVisible, calm: this.calm, movers: [this.cat, ...Object.values(this.trips)], easing: !resting(this.view) }, now);
  }

  // Starts the frame timer if it is stopped and something now wants frames. Cheap enough for every
  // look and every camera move; role copies (no room) have no frame timer.
  wakeFrames(now = Date.now()) {
    if (this.frames && !this.frames.running && this.framesWanted(now)) this.frames.wake();
  }

  refresh(reason, cx) {
    if (checking() || props()?.demo) return;
    const { office } = this.snap(true);
    const repos = [...new Set(office.spaces.flatMap((p) => p.repos))];
    // Named spaces also take the repos tagged with their name as a GitHub topic (officeSpaces).
    const searches = topicSearches(office, office.spaces), topics = searches.length > 0;
    if (!repos.length && !topics) return;
    const board = shared(KEYS.board);
    const due = fetchDue({ now: Date.now(), lastAttempt: this.lastAttempt, at: board?.at ?? null, running: this.running,
      visible: !!appWindow()?.visible, refreshMinutes: this.office.refreshMinutes, reason, repos, fetched: board?.repos ?? {} });
    // A failed sync backs off (sync.js): no call at all until its retry time, a manual refresh aside.
    if (!due || syncBlocked(board?.sync, Date.now(), { manual: reason === "manual" })) return;
    this.running = true;
    this.lastAttempt = Date.now();
    cx.spawn(async () => {
      try {
        let all = repos;
        if (topics) {
          const { bySlug, failed } = await fetchTopics(searches, shared(KEYS.board));
          // A failed search backs off like a failed board fetch (sync.js), and skips the board call.
          if (failed) { setShared(KEYS.board, failed); return; }
          if (bySlug) {
            // A slug whose search failed keeps its last answer.
            setShared(KEYS.topics, { at: Date.now(), bySlug: { ...shared(KEYS.topics)?.bySlug, ...bySlug } });
            all = [...new Set(this.snap(true).office.spaces.flatMap((p) => p.repos))];
          }
        }
        if (all.length) setShared(KEYS.board, await fetchBoard(all, shared(KEYS.board), { manual: reason === "manual" }));
      } finally { this.running = false; }
    });
  }

  // Which GitHub repo each live folder belongs to, asked of git, never from render: once per folder,
  // again after a failed lookup (2 min) or a no-origin answer (10 min, the folder may have gained one).
  mapRepos(cx) {
    if (checking() || props()?.demo) return;
    const { panes: ps, spaces: sp } = this.snap(), repoOf = shared(KEYS.repoOf) ?? {}, live = new Map();
    for (const p of ps) {
      if (!p.terminal || !p.cwd) continue;
      const machine = sp.find((s) => s.tabs.some((t) => t.id === p.tab))?.machine ?? null;
      live.set(cwdKey(p.cwd, machine), { cwd: p.cwd, machine });
    }
    // A space's own folder names one of its repos too, even with no terminal there (officeSpaces).
    for (const x of sp) if (x.folder) live.set(cwdKey(x.folder, x.machine ?? null), { cwd: x.folder, machine: x.machine ?? null });
    this.liveCwds = new Set(live.keys());
    const now = Date.now();
    for (const [key, { cwd, machine }] of live) {
      if (this.pending.has(key)) continue;
      if (!repoLookupDue({ stored: Object.hasOwn(repoOf, key) ? repoOf[key] : undefined, now,
        failedAt: this.repoFailedAt.get(key), checkedAt: this.repoCheckedAt.get(key) })) continue;
      this.pending.add(key);
      cx.spawn(async () => {
        const repo = await remoteOf(cwd, machine);
        this.pending.delete(key);
        if (repo === undefined) { this.repoFailedAt.set(key, Date.now()); return; }
        this.repoFailedAt.delete(key);
        if (repo === null) this.repoCheckedAt.set(key, Date.now());
        const cur = shared(KEYS.repoOf) ?? {};
        setShared(KEYS.repoOf, { ...Object.fromEntries(Object.entries(cur).filter(([k]) => this.liveCwds.has(k))), [key]: repo });
      });
    }
  }

  // What Herdr says now (agents, panes, spaces, the shared GitHub data) and where each agent works,
  // read once and shared by everyone who asks until it is dropped (fresh). Each host read crosses
  // into the app, so a tick reads once for all its parts; a render the tick asked for reuses that
  // read, and any other render, click or key reads afresh. The board model and the zones are kept
  // for as long as the places and the GitHub data they came from hold.
  snap(fresh = false) {
    if (this.snapshot && !fresh) return this.snapshot;
    const demo = !!props()?.demo;
    const board = demo ? DEMO_BOARD : shared(KEYS.board);
    const live = agents(), ps = panes(), sp = spaces();
    const repoOf = demo ? DEMO_REPO_OF : shared(KEYS.repoOf) ?? {};
    // The Herdr spaces, each with the repos found in it (officeSpaces).
    const base = demo ? DEMO_OFFICE : this.office;
    const spaceList = officeSpaces({ spaces: demo ? DEMO_SPACES : sp, panes: demo ? DEMO_PANES : ps, repoOf,
      topicRepos: demo ? {} : shared(KEYS.topics)?.bySlug ?? {} });
    // Only a sub-agent (no pane of its own) needs the terminals, to find its parent's pane, and only a
    // working agent needs them to date its last report (Stalled detection).
    const orphan = !demo && live.some((a) => !ps.some((p) => p.terminal === a.address));
    const terms = !demo && (orphan || live.some((a) => a.status === "working")) ? terminals() : [];
    const crew = demo ? demoTurn(DEMO, shared(KEYS.demoTurn)) : null, statusOf = demo ? new Map(crew.map((a) => [a.address, a.status])) : null;
    const places = demo ? DEMO_PLACES.map((p) => ({ ...p, status: statusOf.get(p.address) })) : placeAgents({ agents: live, panes: ps, terminals: orphan ? terms : [], spaces: sp, repoOf });
    // Every agent carries the name the office shows for it (agentName), not the tab's number, and
    // its sub-agents' Rollup.
    const placeOf = new Map(places.map((p) => [p.address, p]));
    const named = (demo ? crew : live).map((a) => ({ ...a, name: placeOf.get(a.address)?.name ?? a.tab_name ?? "",
      subAgents: placeOf.get(a.address)?.subAgents ?? null }));
    const key = `${JSON.stringify(places)}|${JSON.stringify(spaceList)}|${board?.at ?? ""}|${board?.ok ?? ""}|${board?.error ?? ""}`;
    if (this.derived?.key !== key || this.derived.base !== base)
      this.derived = { key, base, office: { ...base, spaces: spaceList }, model: null, zones: null };
    const office = this.derived.office;
    const quota = demo ? { ...demoQuotaNow(), note: null } : this.liveQuota();
    return (this.snapshot = { demo, office, board, agents: live, panes: ps, spaces: sp, terminals: terms, list: named, places, derived: this.derived,
      quota: quota.rows, quotaNote: quota.note, usage: quota.usage });
  }

  // The Whiteboard's quota from office.json's `usage` (usage.js usageView): the last good rows, live or
  // marked stale, or an offline note. Rendering only reads the shared record; fetchUsage fills it.
  liveQuota(now = Date.now()) {
    const source = this.office.usage;
    if (!source) return { rows: null, note: null, usage: null };
    const view = usageView(this.usageRecord(), now, source.refreshMs);
    return { rows: view.rows, note: view.note, usage: view.usage };
  }

  // The shared usage record, only when it was fetched from the source set now (usageSourceKey).
  usageRecord() {
    const rec = shared(KEYS.usage);
    return rec && rec.source === usageSourceKey(this.office.usage) ? rec : null;
  }

  // Asks the usage source when due (usage.js usageDue), off the render path: the fetch runs in a
  // spawned task with the source's timeout, and its answer is settled into the shared record.
  fetchUsage(cx) {
    const source = this.office.usage;
    if (!source || checking() || props()?.demo) return;
    if (!usageDue({ record: this.usageRecord(), now: Date.now(), running: this.usageRunning, refreshMs: source.refreshMs })) return;
    this.usageRunning = true;
    cx.spawn(async (cx) => {
      try {
        const answer = await readUsage(source, { exec, readTextFile, home, sleep: (ms) => cx.sleep(ms) });
        if (this.office.usage !== source) return; // office.json changed meanwhile
        setShared(KEYS.usage, { ...settleUsage(this.usageRecord(), answer, Date.now()), source: usageSourceKey(source) });
      } finally { this.usageRunning = false; }
    });
  }

  // The board model from the shared GitHub data and live agents; every copy computes its own.
  liveBoard() {
    const s = this.snap();
    s.derived.model ??= boardModel({ office: s.office, board: s.board, places: s.places, now: Date.now() });
    return { ...s, model: s.derived.model };
  }

  // The agents, their places and the room's zones; any copy (room or Bar) can ask.
  zonesNow() {
    const s = this.snap();
    s.derived.zones ??= spaceZones({ office: s.office, board: s.board, places: s.places });
    return { ...s, zones: s.derived.zones };
  }

  // The zone of the focused agent, by key, or null (no agent focused).
  focusedZoneKey() {
    const a = focused()?.agent;
    this.snap(true);
    return a ? this.zonesNow().zones.find((z) => z.addresses.includes(a))?.key ?? null : null;
  }

  boardProps() {
    const now = Date.now();
    const { demo, office, board, list, model } = this.liveBoard();
    const st = syncStatus(board, demo ? board.at + 3 * 60000 : now), label = st.detail ? `${st.label}: ${st.detail}` : st.label;
    const rows = wallRows(model.rows, 10).map((x) => ({ name: x.name, short: x.short, other: x.other, dim: x.dim,
      needs: x.needs, inflight: x.inflight, backlog: x.backlog, dots: x.dots.map((d) => ({ status: d.status })) }));
    return { sign: office.name || office.sign, count: list.length, rows, label, error: office.error, compact: this.size.width < NARROW,
      summary: wallSummary(model.totals), colors: office.colors, width: this.size.width, demo, calm: !!this.calm, dark: this.look.dark };
  }

  // Props change only with the data, the agents per space, the size or the minute (in the label).
  syncBoard() {
    if (!this.boardView) return;
    const p = this.boardProps(), key = JSON.stringify(p);
    if (key !== this.boardKey) { this.boardKey = key; this.boardView.set_props(p); }
  }

  // A jump to another agent (Stream Deck, cmd-], agent.focus) opens the panel on it. The keyboard
  // follows the panel on its edges (panelEdges): the agent gets it when its terminal comes into
  // view by any route, the room when the board shows or the panel closes (and once at start if closed).
  // The room losing the keyboard with the panel closed (a jump to the same agent, the palette)
  // reveals the panel (focusLossAction), and Herdr's focus moving to a shell (cmd-t, a split) shows
  // that shell's tab (shellFollowAction), so keys never go to a terminal out of sight. A reveal sends no
  // focus command, and its view's edge doesn't either: the keyboard already went where it belongs.
  watchPanel(cx) {
    const f = focused(), now = Date.now(), cur = f?.agent ?? null, term = f?.terminal ?? null, s = this.snap();
    if (this.deskStartAt != null && now - this.deskStartAt > DESK_START_MS) this.deskStartAt = null;
    const shell = isShellPane(s.panes.find((p) => p.terminal === term));
    const jumped = jumpAction(this.lastAgent, cur, s.agents.map((a) => a.address), { now, deskStartAt: this.deskStartAt, shell }) === "open";
    if (jumped) { openOnAgent(cur); this.deskStartAt = null; }
    this.lastAgent = cur;
    const state = panelState(layout()), hasKeys = this.quotaKeys.holds();
    const loss = focusLossAction({ prevRoomFocused: this.roomHadKeys, roomFocused: hasKeys, panelOpen: state.open, agent: cur, shell, jumped });
    let reveal = loss;
    if (reveal === "none" && !jumped)
      reveal = shellFollowAction({ prevTerminal: this.lastTerminal, terminal: term, shell, open: state.open, view: state.view });
    // A reveal for the agent shows its whole tab (or a sub-agent's terminal): remember which.
    if (reveal === "tab") revealTab(); else if (reveal === "terminal") reveal = revealAgent(cur);
    // A real move to a shell also hands it the keyboard, in the same breath as the view switch.
    const moved = shellMoved({ prevTerminal: this.lastTerminal, terminal: term, shell });
    if (moved && f?.pane && (reveal === "tab" || (state.open && state.view === "tab"))) run("pane.focus", { pane: f.pane });
    if (reveal !== "none") this.reveal = { at: now, view: reveal };
    // A reveal on keyboard loss: unless the palette or a picker is what took it, give the keyboard to what shows.
    if (loss !== "none" && !moved) this.focusAfterReveal(loss, cur, f?.pane ?? null, cx);
    this.roomHadKeys = hasKeys;
    this.lastTerminal = term;
    const { revealed, keep } = revealStep(this.reveal, state, now);
    const edge = panelEdges(this.panelWas, state, { revealed });
    this.panelWas = state;
    if (!keep) this.reveal = null;
    if (edge.focusAgent && cur) run("agent.focus", { terminal: cur });
    if (edge.focusTab) { const pane = this.tabPane(); if (pane) run("pane.focus", { pane }); }
    if (edge.focusRoom) this.focusHandle.focus();
    if (edge.boardOpened) this.refresh("board", cx);
  }

  // After a keyboard-loss reveal, ask Herdr what is open over the window. Nothing: it was a jump to
  // the agent already focused, made while its view was hidden, so that view gets the keyboard now.
  focusAfterReveal(view, agent, pane, cx) {
    if (checking()) return;
    cx.spawn(async () => {
      let out = null;
      try { out = (await exec("herdr-app", ["status"], { timeout: 3000 })).stdout; } catch { return; }
      const act = revealFocusAction({ overlays: overlaysFromStatus(out), view });
      if (act === "terminal" && agent && focused()?.agent === agent) run("agent.focus", { terminal: agent });
      else if (act === "tab" && pane) run("pane.focus", { pane });
    });
  }

  // The pane the tab block should give the keyboard: Herdr's focused one, else the active tab's first.
  tabPane() {
    const f = focused();
    if (f?.pane) return f.pane;
    const tab = f?.tab ?? spaces().find((s) => s.active)?.tabs.find((t) => t.active)?.id;
    const ps = panes().filter((p) => p.tab === tab);
    return (ps.find((p) => p.focused) ?? ps[0])?.pane ?? null;
  }

  // An agent at a desk of the zone with this key (null: the old way, the active space's default folder).
  // A zone is a Herdr space: the agent starts in that space, in the folder of an agent already there
  // (else the space's own folder), so it lands in the same zone.
  startAgent(zoneKey, cx) {
    this.snap(true);
    const { places, zones } = this.zonesNow(), zone = zones.find((z) => z.key === zoneKey) ?? null;
    const machine = spaces().find((x) => x.active)?.machine ?? null;
    const folder = zone ? zoneFolder(zone, places, { focused: focused()?.agent ?? null, machine }) : null;
    cx.spawn(async () => {
      const agent = await agentToStart(), tab = {};
      if (zone?.space) tab.space = zone.space;
      if (folder) tab.folder = folder;
      if (agent) tab.argv = agent.run;
      this.deskStartAt = Date.now(); // its agent showing up opens the panel (jumpAction)
      run("tab.new", tab);
    });
  }

  // A new space: pick its folder, make it with an agent at a desk, then Herdr asks for its name
  // (the folder's, to start with). Cancelling the picker makes nothing.
  newSpace(cx) {
    if (this.demo) return;
    cx.spawn(async () => {
      const folder = await pickFolder({ prompt: "Create space" });
      if (!folder) return;
      const agent = await agentToStart(), space = { name: folderName(folder) || "Space", folder, machine: "" };
      if (agent) space.argv = agent.run;
      run("space.new", space);
      run("space.rename", {}); // the new space is the shown one: Herdr asks for its name
    });
  }

  // Herdr's own menu for a space: Rename, its worktrees, and Close (which asks first).
  spaceMenu(id) {
    if (!this.demo && id) openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id } } });
  }

  // Herdr's agent order (cmd-] and friends) follows the desks; told only when it changes, never from render.
  syncOrder() {
    if (this.demo) return;
    const order = this.zonesNow().zones.flatMap((z) => z.addresses);
    if (order.join() !== this.agentOrder) { this.agentOrder = order.join(); setAgentOrder(order); }
  }

  syncDesks(cx) {
    const slots = this.deskSlots;
    slots.forEach((slot, i) => {
      const key = JSON.stringify(slot);
      if (!this.deskViews[i]) { this.deskViews[i] = cx.new(Desk, { ...slot, owner: this }); this.deskKeys[i] = key; cx.notify(); }
      else if (key !== this.deskKeys[i]) { this.deskKeys[i] = key; this.deskViews[i].set_props({ ...slot, owner: this }); }
    });
    for (const v of this.deskViews.splice(slots.length)) v.release();
    this.deskKeys.length = slots.length;
  }

  syncScene(cx) {
    const frame = this.scenePending;
    let changed = false;
    const live = new Set();
    for (const { id, key, scene, part } of frame?.parts ?? []) {
      live.add(id);
      const entry = this.sceneViews.get(id);
      if (!entry) {
        this.sceneViews.set(id, { key, view: cx.new(ScenePiece, { scene, part }) });
        changed = true;
      } else if (key !== entry.key) {
        entry.key = key;
        entry.view.set_props({ scene, part });
        changed = true;
      }
    }
    for (const [id, entry] of this.sceneViews) {
      if (live.has(id)) continue;
      entry.view.release();
      this.sceneViews.delete(id);
      changed = true;
    }
    // Render hit targets and labels from the same frame that updated the retained geometry.
    this.sceneDisplayed = frame;
    return changed;
  }

  // Keys while the room holds the keyboard. With the Board view showing (where the keyboard goes when
  // it opens), up/down (or k/j) walk its rows, Return opens one, r refreshes and Escape closes the panel;
  // 1 2 3 (or [ ]) pick the All / Needs you / PRs tab, n (shift-n back) jumps to the next urgent row.
  onKey(e, cx) {
    const st = panelState(layout());
    if (e.modifiers?.platform || e.modifiers?.control || e.modifiers?.alt) return;
    // The quota card, while open, takes Escape before the panel does.
    if (shared(KEYS.quotaCard) && closesCard(e)) { this.toggleQuotaCard(false); cx.notify(); cx.stop_propagation(); return; }
    if (!st.open || st.view !== "board") { this.onCameraKey(e, cx); return; }
    this.snap(true);
    const shown = boardShown(this.liveBoard().model), targets = boardTargets(shown), cur = shared(KEYS.boardSel) ?? null;
    const step = { up: -1, k: -1, down: 1, j: 1 }[e.key], filter = filterKey(e.key, boardFilter());
    const key = String(e.key ?? "").toLowerCase(), back = !!e.modifiers?.shift || e.key === "N";
    if (step) setShared(KEYS.boardSel, moveSelection(targets.map((t) => t.id), cur, step));
    else if (filter) setBoardFilter(filter);
    else if (key === "n") setShared(KEYS.boardSel, nextUrgent(targets.map((t) => t.id), urgentIds(shown), cur, back ? -1 : 1));
    else if (e.key === "home" || e.key === "end") setShared(KEYS.boardSel, targets.at(e.key === "home" ? 0 : -1)?.id ?? null);
    else if (e.key === "enter") {
      const t = targets.find((x) => x.id === cur);
      if (t?.address) openOnAgent(t.address);
      else if (t?.url) openGithub(t.url);
      else return;
    }
    else if (e.key === "r") this.refresh("manual", cx);
    else if (e.key === "escape") closePanel();
    else { this.onCameraKey(e, cx); return; }
    cx.stop_propagation();
  }

  // Herdr's appearance and the layout's options (Settings > Look), applied to the palette every copy
  // shares. Cheap: two host reads; the palette is only rewritten when the appearance flips.
  // `flipped`: the appearance changed since this copy's last look, so it must redraw.
  lookNow(date = new Date()) {
    const look = officeLook({ options: layoutOptions() ?? {}, dark: settings()?.dark, motion: this.office?.motion, hour: date.getHours() });
    look.flipped = this.seeLook(look.dark);
    this.calm = look.calm;
    return (this.look = look);
  }

  roomProps() {
    const { width: w, height: h } = this.size, g = this.geo, now = new Date();
    const geo = g ? { W: g.W, D: g.D, k: g.k, ox: g.ox, oy: g.oy } : { W: 1, D: 1, k: 1, ox: 0, oy: 0 };
    const { mood, dark } = this.look;
    return { w, h, g: geo, zones: this.zones ?? [], hour: now.getHours(), minute: now.getMinutes(), door: this.door > Date.now(), mood, dark };
  }

  // The Classic room's shell is redrawn only when what it is drawn from (roomProps) reads differently.
  syncRoom() {
    const next = this.roomProps(), drawnFrom = JSON.stringify(next);
    if (this.roomDrawnFrom === drawnFrom) return;
    this.roomDrawnFrom = drawnFrom;
    this.roomView.set_props(next);
  }

  // ---- walking ----------------------------------------------------------------------------------
  // Places are { at, lane, along } in grid cells (iso.js route): where to stand, and where that joins
  // the walkways. A trip's path is a list of { x, y, ms, facing }: each leg animates natively.

  seatPlace(addr) { const d = this.seats[addr]; return d && { at: seatOf(d), lane: aisleOf(d), along: "h" }; }

  positionWorkers(geo, taken, now) {
    const oldPlan = this.geo, oldSeats = this.seats;
    this.geo = geo;
    this.seats = Object.fromEntries(taken.map((d) => [d.a.address, d]));
    const replanned = oldPlan && (oldPlan.W !== geo.W || oldPlan.D !== geo.D || oldPlan.vLanes.join() !== geo.vLanes.join());
    if (this.calm || replanned) {
      this.trips = {};
      this.door = 0;
      Object.assign(this.cat, { path: null, i: 0, until: 0, wait: 0, resting: false });
    }
    if (this.calm) return;

    // Trips use grid coordinates. Discard them when the seat moves or the live agent needs it.
    const moved = (address) => {
      const before = oldSeats[address], after = this.seats[address];
      return !after || before?.x !== after.x || before?.y !== after.y;
    };
    for (const [address, trip] of Object.entries(this.trips)) {
      const companion = trip.spot?.other;
      if (moved(address) || !canWalk(this.seats[address].a) ||
        (companion && (moved(companion) || !canWalk(this.seats[companion].a)))) delete this.trips[address];
    }
    if (!oldPlan) return;
    for (const { a } of taken) {
      if (oldSeats[a.address] || !canWalk(a)) continue;
      const door = this.spotPlace({ key: "door" }), path = this.path(door, this.seatPlace(a.address));
      this.trips[a.address] = { phase: "arrive", spot: null, path: [{ ...door.at, ms: 16, facing: "front-l" }, ...path], i: 0, until: now + 700 };
      this.door = now + 4000;
    }
  }

  spotPlace(sp) {
    return placeOf(this.geo, { pick: Math.random(), ...sp, desk: sp.other ? this.seats[sp.other] : null });
  }

  // A walk from place to place, timed at `speed` cells per ms.
  path(from, to, speed = WALK) {
    let prev = from.at;
    return route(this.geo, from, to).map((q) => {
      const p = { ...q, ms: Math.max(16, Math.round(Math.hypot(q.x - prev.x, q.y - prev.y) / speed)), facing: facingOf(prev, q) };
      prev = q;
      return p;
    });
  }

  // Whether the waypoint `point` is where someone else (or the cat) is standing or heading: `self`,
  // a worker's address or "cat", waits a moment rather than walk into them.
  wayTaken(self, point) { return spotTaken(point, othersAhead(self, this.trips, this.cat)); }

  // The room's look at everyone on their feet, four times a second: each walker whose leg is over
  // turns the next corner, waits for the way to clear, stays at their spot or heads home (walk.js
  // stepTrip). Once a second someone seated may get up, and the cat goes its own way. Says whether
  // anything changed, so the room is only redrawn then.
  stepWalkers(list) {
    if (!this.geo) return false;
    const now = Date.now(), minute = Math.floor(now / 60000), second = Math.floor(now / 1000);
    const newSecond = second !== this.clock.second;
    let changed = minute !== this.clock.minute; // the wall clock's hands move
    this.clock = { minute, second };
    for (const a of list) {
      const trip = this.trips[a.address];
      if (!trip || !canWalk(a) || now < trip.until) continue;
      const step = stepTrip(trip, now, (point) => this.wayTaken(a.address, point));
      if (step === "held") continue;
      if (step === "turn") this.headBack(a, trip, now);
      else if (step === "done") delete this.trips[a.address];
      changed = true;
    }
    if (!this.calm) {
      if (newSecond && this.startOuting(list, now)) changed = true;
      if (this.wanderCat(now)) changed = true;
    }
    if (this.door && now >= this.door) { this.door = 0; changed = true; }
    return changed;
  }

  // The Agent view on the active tab, its focused pane taking the keyboard.
  revealActiveTab() {
    revealTab();
    const pane = this.tabPane();
    if (pane) run("pane.focus", { pane });
  }

  // Who may get up now: idle or done, at their desk and not already out.
  seatedWalkers(list) { return list.filter((a) => canWalk(a) && this.seats[a.address] && !this.trips[a.address]); }

  startOuting(list, now) {
    // Leave most of the room at their desks, regardless of how many agents are idle. A scripted
    // demo (demoCommand) sends people out itself.
    if (this.scripted || Object.values(this.trips).some((trip) => trip.spot)) return false;
    const outing = chooseOuting(this.seatedWalkers(list), Math.random, { eager: this.demo ? 4 : 1 });
    return outing ? this.sendOut(outing.who, outing.spot, now) : false;
  }

  // Start a's trip to spot; `stay` fixes how long they stay there (else walk.js stayMs).
  sendOut(a, spot, now, stay = null) {
    let to = this.spotPlace(spot);
    if (!to) { spot.key = "floor"; to = this.spotPlace(spot); }
    const seat = this.seatPlace(a.address), path = this.path(seat, to);
    if (!path.length) return false;
    this.trips[a.address] = { phase: "out", spot, to, from: seat.at, path, i: 0, startedAt: now, until: now + path[0].ms, stay };
    return true;
  }

  // The demo turned by a capture script (scripts/capture-loop.sh), one `herdr-app do office.<c>`
  // at a time; the turn is a shared value, so the Bar and the panel header show it too. The first
  // one stops the random outings, so only what the script asks for moves.
  //   demo-ask     the first worker stops working and asks for you (or goes back to work)
  //   demo-cooler  the idle or done worker nearest the cooler walks to it, stays 2 s and comes back
  //   demo-open    a click on the asking worker's desk: their tab opens in the panel
  //   demo-reset   everyone back as the demo starts
  demoCommand(c) {
    if (!this.demo) return;
    this.scripted = true;
    const asker = DEMO[0].address, turn = shared(KEYS.demoTurn) ?? null;
    if (c === "demo-ask") setShared(KEYS.demoTurn, toggleAsk(turn, asker));
    else if (c === "demo-cooler") {
      const list = this.snap(true).list, now = Date.now(), cooler = this.spotPlace({ key: "cooler" });
      const walkMs = (a) => this.path(this.seatPlace(a.address), cooler).reduce((ms, leg) => ms + leg.ms, 0);
      const a = this.seatedWalkers(list).sort((p, q) => walkMs(p) - walkMs(q))[0];
      if (a) this.sendOut(a, { key: "cooler", other: null, jx: 0, fx: 0, fy: 0 }, now, 2000);
    } else if (c === "demo-open") {
      setShared(KEYS.demoTurn, { status: turn?.status ?? {}, focus: asker });
      this.revealActiveTab();
    } else if (c === "demo-reset") {
      setShared(KEYS.demoTurn, null);
      this.trips = {};
    }
    this.snapshot = null;
  }

  // How long each agent has been as it is (the name tags, the queue and the hover note show it).
  // Kept from the timer, not from render, so the wait counts while the window is out of sight. An
  // agent seen for the first time (a reload, a new window) starts from when Herdr last saw its tab
  // change state, so someone who has waited 20 minutes doesn't read "waiting now".
  trackSince(list, places, now) {
    let changed = false;
    const live = new Set(list.map((a) => a.address)), herdrSince = new Map(places.map((p) => [p.address, p.since]));
    for (const a of list) {
      const s = this.since[a.address], seen = herdrSince.get(a.address);
      if (!s) { this.since[a.address] = { status: a.status, at: seen != null && seen <= now ? seen : now }; changed = true; }
      else if (s.status !== a.status) { this.since[a.address] = { status: a.status, at: now }; changed = true; }
    }
    for (const key of Object.keys(this.since)) if (!live.has(key)) { delete this.since[key]; changed = true; }
    return changed;
  }

  // Which working agents are Stalled: no new status (this.since) and no new report (this.activity)
  // for STALL_MS. A flag on the tag and the hover note only; it never makes an agent need you.
  trackStalls(list, terms, now) {
    const { seen } = noteActivity(this.activity, terms, now);
    this.activity = seen;
    const found = detectStalledAgents(list.map((a) => ({ address: a.address, status: a.status,
      // No terminal to date its reports (the demo, a missed read): never flagged without evidence.
      since: this.since[a.address]?.at ?? null, activityAt: seen[a.address]?.at ?? now })), now);
    const before = [...this.stalled.keys()].join();
    this.stalled = new Map(found.map((x) => [x.address, x.stalledMs]));
    return before !== [...this.stalled.keys()].join();
  }

  headBack(a, t, now) {
    const seat = this.seatPlace(a.address);
    if (!seat) { delete this.trips[a.address]; return; }
    const path = this.path(t.to, seat);
    if (!path.length) { delete this.trips[a.address]; return; }
    Object.assign(t, { phase: "home", path, from: t.to.at, i: 0, startedAt: now, until: now + path[0].ms });
  }

  // The cat's turn: it walks its path as the workers do (giving way for longer), sits a while where
  // it ends up, then picks somewhere new on the walkways. Says whether it changed.
  wanderCat(now) {
    const cat = this.cat, plan = this.geo;
    if (now < cat.until) return false;
    const step = stepAlong(cat, now, (point) => this.wayTaken("cat", point), PATIENCE.cat);
    if (step !== "arrived") return step === "moved";
    if (cat.path && !cat.resting) {
      cat.resting = true;
      cat.until = now + catPauseMs(Math.random);
      return true;
    }
    const here = waypoint(cat) ?? { x: 1, y: plan.hLanes.at(-1) };
    const there = { x: 1 + Math.random() * (plan.vLanes.at(-1) - 1), y: oneOf(Math.random, plan.hLanes) };
    const from = { at: { x: here.x, y: here.y }, lane: { x: here.x, y: here.y }, along: cat.along ?? "h" };
    cat.path = this.path(from, { at: there, lane: there, along: "h" }, CAT_WALK);
    cat.along = "h";
    if (!cat.path.length) { cat.until = now + 2000; return false; }
    Object.assign(cat, { i: 0, from: here, startedAt: now, until: now + cat.path[0].ms, resting: false });
    return true;
  }

  // ---- drawing ------------------------------------------------------------------------------------

  // A desk's props: a few fields of its agent (or null for an empty desk), the slot index, scale,
  // whether its worker is away, the room's light (mood) and space. Plain data, so a JSON key says when it changed.
  deskSlot(a, i, k, away, zone) {
    return { a: a ? { address: a.address, status: a.status, app: a.app ?? null, program: a.program ? { name: a.program.name ?? null } : null } : null,
      i, k, away: !!away, zone: zone ?? null, demo: !!this.demo, calm: !!this.calm, mood: this.look.mood };
  }

  deskEl({ a, i, k, away, zone, demo, calm, mood }) {
    const dl = deskLook(i, this.seed), status = a?.status ?? "off";
    const el = div().relative().w(0).h(0);
    el.child(spr("desk", k, mood));
    if (dl.tower) el.child(spr("tower", k, mood));
    el.child(spr("monitor", k, mood)).child(spr(`screen-${a ? (STATUS_WORD[status] ? status : "idle") : "off"}`, k, mood));
    if (a && (status === "working" || status === "blocked" || status === "done")) {
      const glow = spr(`glow-${status}`, k, mood);
      if (!calm && status === "working") glow.id(`glow-${a.address}`).loop("opacity", { from: 0.55, to: 1, period: 1400 });
      el.child(glow);
    }
    el.child(spr("keyboard", k, mood)).child(spr(dl.thing, k, mood));
    const [sx, sy] = [(seatOf({ x: 0, y: 0 }).x - seatOf({ x: 0, y: 0 }).y) * 32 * k, (seatOf({ x: 0, y: 0 }).x + seatOf({ x: 0, y: 0 }).y) * 16 * k];
    if (!a || away) {
      el.child(spr("chair-empty", k, mood));
    } else {
      const lk = look(a), pose = POSE[status] ?? "sit-idle";
      const body = at(sx, sy).id(`sit-${a.address}`).children(person(lk, pose, k, mood));
      if (!calm && status === "working") body.loop("top", { from: sy, to: sy - Math.max(1, k * 0.8), period: lk.bob });
      if (status === "blocked") {
        el.child(spr("chair-turned", k, mood)).child(body);
        const badge = at(sx, sy).child(spr("badge-ask", k, mood));
        el.child(calm ? badge : badge.id(`ask-${a.address}`).loop("top", { from: sy, to: sy - 4 * k, period: 900 }));
      } else {
        el.child(spr("chair-seat", k, mood)).child(body).child(spr("chair-back", k, mood));
      }
    }
    // The whole workstation is the click target: open its terminal, or start an agent at an empty one.
    const hit = div().absolute().left(-30 * k).top(-80 * k).w(110 * k).h(150 * k).cursor_pointer();
    if (!a) {
      if (demo) return el;
      return el.child(hit.id(`empty-${i}`).role("button").accessibility_label(withKey("Empty desk: start an agent here", hints().start))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => this.startAgent(zone, cx)));
    }
    const word = (STATUS_WORD[status] ?? status).toLowerCase();
    return el.child(hit.id(`desk-${a.address}`).role("button").accessibility_label(`${a.address}: ${word}. Open its terminal`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => !demo && openOnAgent(a.address))
      .on_hover((hov) => { this.hover = hov ? a.address : this.hover === a.address ? null : this.hover; }));
  }

  // A worker away from their desk, on a walkway.
  walker(a, k) {
    const t = this.trips[a.address], p = t.path[t.i], lk = look(a), id = `w-${a.address}`;
    const there = t.phase === "stay", enter = t.phase === "arrive";
    const spot = t.spot?.key, wallSpot = ["cooler", "coffee", "window", "board"].includes(spot);
    const facing = enter ? "front-l" : there ? (wallSpot ? "back" : spot === "books" || spot === "door" ? "back-l" : "front") : p.facing;
    const [x, y] = toScreen(this.geo, p.x, p.y), ms = enter || there ? 16 : p.ms, { mood } = this.look;
    const body = div().absolute().left(0).top(0).children(person(lk, `stand-${facing}`, k, mood));
    if (!there && !enter && !this.calm) body.id(`${id}-step`).loop("top", { from: 0, to: -1.5 * k, period: 300 });
    return glide(at(x, y).id(id), ms)
      .child(spr("person-shadow", k, mood)).child(body)
      .when(there && spot === "chat", (e) => e.child(spr("bubble", k, mood)).child(this.bubbleText("…", k, mood)));
  }

  bubbleText(sym, k, mood) {
    return div().absolute().left(-4 * k).top(-101 * k).w(24 * k).h(16 * k).flex().items_center().justify_center()
      .child(txt(sym, Math.max(TYPE.small, Math.round(11 * k)), shadeRoom(UI.roomInk, mood), 600));
  }

  // A name tag's words: the tab, and the state with how long it has held (the red tag says waiting, a
  // Stalled one says stalled), and its sub-agents' Rollup (rules.js workerTag).
  tagWords(a, now) {
    const s = this.since[a.address];
    return { name: a.name ?? "", ...workerTag({ status: a.status, sinceMs: s ? now - s.at : null,
      stalledMs: this.stalled.get(a.address) ?? null, subAgents: a.subAgents }) };
  }

  // Where a worker's tag sits before collisions: centred on the seat, over the head (above the badge
  // for a blocked worker), and its width as Geist 12 sets it (about 6.6 px a letter), capped.
  tagBox(a, x, y, k, now) {
    const { name, state, rollup } = this.tagWords(a, now);
    const w = Math.min(TAG_MAX, 16 + (a.status === "blocked" ? 0 : 12) + name.length * 6.8 + 5 + state.length * 6.3
      + (rollup ? 15 + rollup.length * 6.3 : 0));
    return { cx: x, bottom: y - (a.status === "blocked" ? 106 : 72) * k, w, h: TAG_H };
  }

  // A name tag over a worker's desk, even while the worker is away.
  // `lift` is how far the collision pass (iso.js stackLabels) raised it; the leader grows to match.
  tag(a, box, lift, now) {
    const { name, state, stalled, rollup, rollupLong, rollupBlocked } = this.tagWords(a, now);
    const blocked = a.status === "blocked", focus = !!a.focused;
    // A Stalled worker keeps its green mark (it is still Working); its state word says stalled, in bold.
    const mark = div().flex_none().size(7).rounded(4).bg(a.status === "working" ? UI.working : a.status === "done" ? UI.info : UI.idle);
    const said = `${name}: ${state}${rollupLong ? `; ${rollupLong}` : ""}. Open terminal`;
    const fg = blocked ? UI.cream : UI.ink, edge = blocked ? (focus ? UI.ink : UI.alert) : focus ? UI.ink : UI.edge;
    const leader = 6 + lift, top = box.bottom - lift - TAG_H;
    return v_flex().absolute().left(Math.round(box.cx - TAG_MAX / 2)).top(Math.round(top)).w(TAG_MAX).items_center()
      .child(h_flex().h(TAG_H).max_w_full().min_w(0).gap(5).px(7).items_center().rounded(5)
        .bg(blocked ? UI.alert : UI.tag).border(focus ? 2 : 1).border_color(edge)
        .when(!this.demo, (e) => e.id(`tag-${a.address}`).cursor_pointer().role("button")
          .accessibility_label(said)
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click(() => openOnAgent(a.address)))
        .when(!blocked, (e) => e.child(mark))
        .child(div().min_w(0).child(txt(name, TYPE.small, fg, 600).truncate()))
        .child(div().flex_none().child(txt(state, TYPE.small, blocked ? UI.alertText : stalled ? UI.ink : UI.quiet, stalled ? 600 : 400)))
        .when(!!rollup, (e) => e.child(div().flex_none().px(5).rounded(4).bg(blocked ? UI.cream : rollupBlocked ? UI.alert : UI.hover)
          .child(txt(rollup, TYPE.small, blocked ? UI.alert : rollupBlocked ? UI.cream : UI.ink, 600)))))
      .child(div().flex_none().w(focus ? 2 : 1.5).h(leader).bg(blocked ? UI.alert : focus ? UI.roomInk : UI.leader));
  }

  // The HUD card that leads: every agent waiting on you, the most urgent first (rules.js needsYouOrder:
  // the wait, plus credit when its space has stuck or ready pull requests).
  queueCard(list, now) {
    const hud = floorHud(this.size.width, this.size.width < NARROW);
    const blocked = list.filter((a) => a.status === "blocked"), byAddress = new Map(blocked.map((a) => [a.address, a]));
    const { office, board, places, model } = blocked.length ? this.liveBoard() : {};
    const waiting = needsYouOrder({ waiting: blocked.map((a) => ({ address: a.address, at: this.since[a.address]?.at ?? now })), model, now })
      .map((w) => ({ a: byAddress.get(w.address), at: w.at }));
    const spaceLabel = (a) => agentContext({ office, board, places, address: a.address })?.space ?? "";
    const row = ({ a, at: t }) => h_flex().id(`queue-${a.address}`).w_full().px(10).py(5).gap(8).items_center().rounded(6).cursor_pointer()
      .hover((e) => e.bg(UI.chromeHover)).role("button").accessibility_label(`${spaceLabel(a)} / ${a.name}: needs you. Open it`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => !this.demo && openOnAgent(a.address))
      .child(div().flex_none().size(8).rounded(4).bg(UI.queueAlert))
      .child(div().flex_1().min_w(0).child(txt(`${spaceLabel(a)} / ${a.name}`, TYPE.body, UI.chromeInk, 500).truncate()))
      .child(div().flex_none().child(txt(stateAge(now - t), TYPE.small, UI.chromeText)));
    if (!waiting.length) return h_flex().id("needs-you").absolute().left(hud.left).top(hud.top).w(hud.queueWidth).px(10).py(8).gap(8).items_center().rounded(10)
      .bg(UI.queue).border(1).border_color(UI.queueEdge).child(div().size(8).rounded(4).bg(UI.workingOnChrome))
      .child(txt("Needs you", TYPE.small, UI.chromeText, 600)).child(div().flex_1())
      .when(hud.queueWidth >= 168, (e) => e.child(txt("nobody waiting", TYPE.small, UI.chromeQuiet)));
    const head = h_flex().px(10).pt(8).pb(4).items_center()
      .child(txt("Needs you", TYPE.small, UI.queueHead, 600)).child(div().flex_1())
      .child(txt(`${waiting.length} waiting`, TYPE.small, UI.chromeText));
    const card = v_flex().id("needs-you").absolute().left(hud.left).top(hud.top).w(hud.queueWidth).pb(6).rounded(10).bg(UI.queue)
      .border(1).border_color(UI.queueAlert).child(head);
    return card.children(waiting.slice(0, 4).map(row))
      .when(waiting.length > 4, (e) => e.child(div().px(10).child(txt(`+${waiting.length - 4} more on the board`, TYPE.small, UI.chromeText))));
  }

  // Above the panel: Agent / Board as one segmented control, what the view shows, close.
  panelHeader() {
    const { view } = panelState(layout());
    const seg = (name, on, act, key) => h_flex().id(`panel-tab-${name}`).h(22).px(10).items_center().rounded(5).cursor_pointer()
      .when(on, (e) => e.bg(UI.paper).border(1).border_color(UI.edge)).when(!on, (e) => e.border(1).border_color("#00000000").hover((e) => e.bg(UI.segHover)))
      .role("tab").aria_selected(on).accessibility_label(withKey(`${name} view`, key))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(act)
      .child(txt(name, TYPE.small, on ? UI.ink : UI.soft, on ? 600 : 500));
    // The Agent view names the focused agent when it is what shows (its tab, or a sub-agent's
    // terminal); a shell's tab with no agent focused names the space and tab.
    let info = div().flex_1();
    if (view !== "board") {
      const { list, office, board, places } = this.zonesNow(), sp = this.snap().spaces.find((x) => x.active), t = sp?.tabs.find((x) => x.active);
      // The demo names its own focused agent, never a real space or tab.
      const a = list.find((x) => x.address === this.focusedAgent() && (this.demo || view === "terminal" || x.tab === t?.id));
      const ctx = a && agentContext({ office, board, places, address: a.address });
      const chip = a?.status === "blocked" ? div().flex_none().px(8).py(1).rounded(10).bg(UI.alert).child(txt("Needs you", TYPE.small, UI.cream, 600))
        : a && div().flex_none().child(txt(STATUS_WORD[a.status] ?? a.status, TYPE.small, UI.soft));
      const where = a ? ctx?.space ?? a.space_name ?? "" : sp?.name ?? "", what = a ? a.name : t?.name ?? "";
      info = !a && !t ? div().flex_1().child(txt("No agent", TYPE.small, UI.soft)) : h_flex().flex_1().min_w(0).gap(8).items_center()
        .child(h_flex().min_w(0).items_center()
          .child(div().flex_none().child(txt(`${where} / `, TYPE.small, UI.soft)))
          .child(div().min_w(0).child(txt(what, TYPE.small, UI.ink, 600).truncate())))
        .when(!!chip, (e) => e.child(chip));
    }
    return h_flex().size_full().h(30).px(8).gap(10).items_center().bg(UI.panel).border_b(1).border_color(UI.edge)
      .child(h_flex().flex_none().p(2).gap(2).items_center().rounded(7).bg(UI.hover).role("tab_list").accessibility_label("Panel views")
        .child(seg("Agent", view !== "board", () => showAgentView(focused()?.agent ?? null), hints().agent))
        .child(seg("Board", view === "board", () => openBoard(), hints().board)))
      .child(view === "board" ? renderHeaderBoard(this.demo ? DEMO_BOARD : shared(KEYS.board), Date.now(), this.office.colors, hints().refresh) : info)
      .child(h_flex().id("panel-close").flex_none().w(24).h(24).items_center().justify_center().rounded(5).cursor_pointer()
        .hover((e) => e.bg(UI.hover)).role("button").accessibility_label(withKey("Close the panel", hints().panel))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => closePanel()).child(svg(`${ART}icon-close.svg`).size(12).text_color(UI.soft)));
  }

  // The Bar's middle: the focused agent's space, tab, status and branch; else the active tab as before.
  // It shrinks from the tab name; everything sits in the left half (Herdr's toasts own the bottom right).
  railContext(s, tab) {
    const { office, board, places } = this.zonesNow(), address = this.focusedAgent();
    const ctx = address ? agentContext({ office, board, places, address }) : null;
    if (!ctx && this.demo) return div().min_w(0);
    if (!ctx) return div().min_w(0).child(txt(`${s?.name ?? ""} / ${tab?.name ?? ""}`, TYPE.small, UI.chromeText).truncate());
    const status = ctx.status === "blocked"
      ? div().flex_none().px(8).py(1).rounded(10).bg(UI.alert).child(txt("Needs you", TYPE.small, UI.cream, 600))
      : div().flex_none().child(txt(STATUS_WORD[ctx.status] ?? ctx.status, TYPE.small, UI.chromeQuiet));
    return h_flex().min_w(0).flex_shrink_1().gap(8).items_center()
      .child(h_flex().min_w(0).items_center()
        .child(div().flex_none().child(txt(`${ctx.space} / `, TYPE.small, UI.chromeQuiet)))
        .child(div().min_w(0).child(txt(ctx.name ?? "", TYPE.small, UI.chromeInk, 500).truncate())))
      .child(status)
      .when(!!ctx.branch, (e) => e.child(div().flex_none().max_w(180).child(txt(ctx.branch, TYPE.small, UI.chromeQuiet).truncate())));
  }

  // The focused agent's address: the demo's own in demo mode, else Herdr's.
  focusedAgent() {
    return this.demo ? this.snap().list.find((a) => a.focused)?.address : focused()?.agent;
  }

  // The space an agent works in ("Other" for none).
  spaceLabel(address) {
    const { office, board, places } = this.zonesNow();
    return agentContext({ office, board, places, address })?.space ?? "";
  }

  // A Bar button like the panel one: a word and its key (this platform's hint, if a key runs it), acting on the click.
  railButton(id, label, hint, a11y, act) {
    return h_flex().id(id).flex_none().h_full().px(8).gap(6).items_center().cursor_pointer().hover((e) => e.bg(UI.chromeHover))
      .role("button").accessibility_label(withKey(a11y, hint))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => act(cx))
      .child(txt(label, TYPE.small, UI.chromeInk, 500)).when(!!hint, (e) => e.child(txt(hint.label, TYPE.small, UI.chromeQuiet)));
  }

  toggleScene(cx) {
    this.sceneMode = this.sceneMode === "3d" ? "classic" : "3d";
    this.scenePending = null;
    this.sceneDisplayed = null;
    this.cameraDrag = null;
    this.hover = null;
    if (!checking() && !this.demo) setShared(SCENE_PREF, this.sceneMode);
    this.updatePerspective(cx);
    cx.notify();
  }

  // How camera moves run: pinned to the current floor plan, and snapping under reduced motion.
  cameraOptions() {
    const plan = this.plan, { width, height } = this.size;
    return { reduced: !!this.calm, anchor: plan ? (s) => anchorFocus(plan, width, height, s) : undefined };
  }

  // Fit, Focus desk, a plaque and the keys ease the camera; advanceCamera steps it each frame.
  moveCamera(view, cx) {
    this.view = view;
    this.viewAt = Date.now();
    this.updatePerspective(cx);
    cx.notify();
  }

  // A key or button: the change adds up on where the camera is going, and eases there.
  steerCamera(change, cx) { this.moveCamera(nudge(this.view, change, this.cameraOptions()), cx); }

  // A drag, the wheel or a pinch moves the camera at once, so the point under the pointer stays put
  // for the whole zoom.
  grabCamera(change, cx) { this.moveCamera(grab(this.view, change, this.cameraOptions()), cx); }

  // A change to the view the room made on its own (a followed desk moved): a view at rest starts
  // its clock now, so the first frame of the move isn't measured from the last one.
  retargetCamera(view) {
    if (resting(this.view)) this.viewAt = Date.now();
    this.view = view;
  }

  // One frame of a camera move. False once the view rests, so the frame loop stops drawing for it.
  advanceCamera(now) {
    const next = advance(this.view, now - this.viewAt, this.cameraOptions());
    this.viewAt = now;
    if (next === this.view) return false;
    this.view = next;
    return true;
  }

  resetCamera(cx) {
    this.cameraTarget = null;
    this.moveCamera(moveTo(this.view, OVERVIEW, this.cameraOptions()), cx);
  }

  focusCamera(cx) {
    const address = this.focusedAgent(), desk = address && this.seats[address];
    if (!desk || this.sceneMode !== "3d") return;
    const aim = seatAim(seatOf(desk)), toward = destination(this.view);
    this.cameraTarget = { address, aim };
    this.moveCamera(moveTo(this.view, deskFocus(toward, aim), this.cameraOptions()), cx);
  }

  zoneCamera(key, zone, cx) {
    if (!this.plan) return;
    this.cameraTarget = { key, aim: zoneAim(zone) };
    this.moveCamera(moveTo(this.view, zoneOverview(destination(this.view), zone, this.plan), this.cameraOptions()), cx);
  }

  // The wheel and a pinch zoom about the pointer at once; the keys and buttons zoom about the middle, eased.
  zoomCamera(factor, cx, point) {
    const { width, height } = this.size, zoom = (s) => magnify(s, factor, point?.x ?? width / 2, point?.y ?? height / 2, width, height);
    if (point) this.grabCamera(zoom, cx);
    else this.steerCamera(zoom, cx);
  }

  onCameraKey(e, cx) {
    if (e.key === "v") this.toggleScene(cx);
    else if (this.sceneMode !== "3d") return;
    else if (e.key === "0") this.resetCamera(cx);
    else if (e.key === "f") this.focusCamera(cx);
    else if (e.key === "=" || e.key === "+") this.zoomCamera(1.2, cx);
    else if (e.key === "-") this.zoomCamera(1 / 1.2, cx);
    else {
      const turn = { q: [-12, 0], e: [12, 0], w: [0, 7], s: [0, -7] }[e.key];
      const slide = { left: [36, 0], right: [-36, 0], up: [0, 36], down: [0, -36] }[e.key];
      if (turn) this.steerCamera((s) => orbit(s, ...turn), cx);
      else if (slide) this.steerCamera((s) => pan(s, ...slide, this.size.width, this.size.height), cx);
      else return;
    }
    cx.stop_propagation();
  }

  cameraInput(el) {
    const start = (button, e, cx) => {
      this.cameraDrag = { button, panning: button === "middle" || !!e.modifiers?.shift, ...e.position };
      this.hover = null;
      cx.stop_propagation();
    };
    return el.on_mouse_down("right", (e, cx) => start("right", e, cx))
      .on_mouse_down("middle", (e, cx) => start("middle", e, cx))
      .on_window_mouse_up("right", () => { if (this.cameraDrag?.button === "right") this.cameraDrag = null; })
      .on_window_mouse_up("middle", () => { if (this.cameraDrag?.button === "middle") this.cameraDrag = null; })
      .on_window_mouse_move((e, cx) => {
        const drag = this.cameraDrag;
        if (!drag) return;
        if (e.pressed_button && e.pressed_button !== drag.button) { this.cameraDrag = null; return; }
        const dx = e.position.x - drag.x, dy = e.position.y - drag.y;
        this.cameraDrag = { ...drag, ...e.position };
        this.grabCamera((s) => drag.panning ? pan(s, dx, dy, this.size.width, this.size.height) : orbit(s, -dx * 0.36, dy * 0.32), cx);
      })
      .on_scroll_wheel((e, cx) => {
        const dy = e.delta_lines ? e.delta_lines.y * 38 : e.delta.y;
        if (!dy) return;
        this.zoomCamera(Math.exp(-Math.max(-140, Math.min(140, dy)) / 280), cx, e.local_position);
        cx.stop_propagation();
      })
      .on_pinch((e, cx) => {
        if (!e.delta) return;
        this.zoomCamera(Math.max(0.5, 1 + e.delta), cx, e.local_position);
        cx.stop_propagation();
      });
  }

  sceneToolbar() {
    const is3d = this.sceneMode === "3d";
    const button = (id, label, description, active, action) => h_flex().id(`scene-${id}`).h(28).px(9).min_w(28).justify_center().items_center().rounded(5)
      .bg(active ? UI.toggleOn : "#00000000").hover((e) => e.bg(active ? UI.toggleOnHover : UI.chromeHover)).cursor_pointer()
      .role("button").accessibility_label(description).tooltip(description)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => action(cx))
      .child(txt(label, TYPE.small, active ? UI.toggleInk : UI.chromeInk, 600));
    return h_flex().absolute().left(0).bottom(12).w_full().justify_center()
      .child(h_flex().gap(2).p(3).items_center().rounded(8).bg(UI.queue).border(1).border_color(UI.queueEdge)
        .child(button("3d", "3D", "3D view (V)", is3d, (cx) => { if (!is3d) this.toggleScene(cx); }))
        .child(button("classic", "Classic", "Classic view (V)", !is3d, (cx) => { if (is3d) this.toggleScene(cx); }))
        .when(is3d, (e) => e.child(div().h(14).w(1).mx(2).bg(UI.divider))
          .child(button("minus", "−", "Zoom out (minus)", false, (cx) => this.zoomCamera(1 / 1.2, cx)))
          .child(button("plus", "+", "Zoom in (plus)", false, (cx) => this.zoomCamera(1.2, cx)))
          .child(button("fit", "Fit", "Fit the office (0)", false, (cx) => this.resetCamera(cx)))
          .child(button("desk", "Focus desk", "Focus the active agent's desk (F)", !!this.cameraTarget?.address, (cx) => this.focusCamera(cx)))));
  }

  floorRoot() {
    return div().id("office-root").relative().size_full().overflow_hidden().bg(UI.backdrop).track_focus(this.focusHandle)
      .on_key_down((e, cx) => this.onKey(e, cx))
      .on_size_change((size, cx) => { this.size = size; this.updatePerspective(cx); cx.notify(); });
  }

  floorTags(tags, now) {
    tags.sort((p, q) => (q.a.status === "blocked") - (p.a.status === "blocked") || p.box.bottom - q.box.bottom);
    const lifts = stackLabels(tags.map((t) => t.box));
    return tags.map((t, i) => this.tag(t.a, t.box, lifts[i], now));
  }

  // The zone plaques and the room's "+ Space" plaque, run through one placement pass (plaques.js) so
  // that none overlaps another: a crowded plaque moves down or up, then shrinks to its swatch and
  // count, then steps aside. `spots` are { zone, group, x, y }, each a point on the floor's front
  // edge under its zone; `add` is the "+ Space" point, or null.
  plaques(spots, add, perspective) {
    const items = spots.map(({ zone, group }, i) => {
      const people = group.agents, need = people.filter((a) => a.status === "blocked").length, work = people.filter((a) => a.status === "working").length;
      const size = plaqueWidth({ name: zone.name, need, work, count: people.length, menu: !this.demo && !!group.space });
      return { ...plaqueItem(spots[i].x, spots[i].y, size, perspective), need, work };
    });
    if (add) items.push(newSpaceItem(add.x, add.y, perspective));
    const { width, height } = this.size;
    const spotsTaken = placePlaques(items, { top: 0, bottom: height - 18, left: 0, right: width });
    return spotsTaken.flatMap((p, i) => {
      if (!p) return [];
      const it = items[i], x = it.cx + p.dx, w = p.compact ? it.compact.w : it.w;
      if (i === spots.length) return [this.newSpacePlaque(x, p.y, w, p.compact)];
      return [this.zonePlaque(spots[i].zone, spots[i].group, x, p.y, w, p.compact, it, perspective)];
    });
  }

  // A zone's plaque, `w` px wide at most, centred on x with its top at y. The name truncates if the
  // estimate in plaqueWidth falls short, and the box clips, so the plaque never takes more than its
  // placed room. A compact plaque shows only the swatch and the count that matters most: who needs
  // you, else who is working, else everyone.
  zonePlaque(zone, group, x, y, w, compact, { need, work }, perspective) {
    const people = group.agents, space = this.demo ? null : group.space;
    // A zone of a Herdr space has a ⋯ beside its plaque (and a right-click on it) for Herdr's space
    // menu: Rename, Close. A button of its own, so the plaque's click (focus the zone) never takes it.
    const more = space && h_flex().id(`zone-menu-${group.key}`).flex_none().py(3).px(6).items_center().justify_center().rounded(6)
      .bg(UI.rail).border(1).border_color(UI.queueEdge).cursor_pointer().hover((el) => el.bg(UI.queueEdge))
      .role("button").accessibility_label(`${zone.name}: rename or close the space`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); this.spaceMenu(space); })
      .child(txt("⋯", TYPE.small, UI.chromeInk, 600));
    return h_flex().absolute().left(Math.round(x - w / 2)).top(Math.round(y)).w(Math.ceil(w)).h(PLAQUE_H).overflow_hidden().justify_center().items_center()
      .child(h_flex().id(`zone-${group.key}`).min_w(0).h(PLAQUE_H).px(8).gap(7).items_center().rounded(6).bg(UI.rail).border(1).border_color(UI.queueEdge)
        .when(perspective, (e) => e.role("button").accessibility_label(`Focus ${zone.name}`)
          .cursor_pointer().hover((el) => el.bg(UI.queueEdge)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => this.zoneCamera(group.key, zone, cx)))
        .when(!perspective && compact, (e) => e.accessibility_label(zone.name))
        .when(!!space, (e) => e.on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.spaceMenu(space); }))
        .child(div().flex_none().size(9).rounded(2).bg(zone.color))
        .when(compact, (e) => e.child(need > 0
          ? div().flex_none().px(6).rounded(8).bg(UI.alert).child(txt(String(need), TYPE.small, UI.cream, 600))
          : txt(String(work || people.length), TYPE.small, work ? UI.chromeText : UI.chromeQuiet)))
        .when(!compact, (e) => e.child(div().min_w(0).child(txt(zone.name, TYPE.small, UI.chromeInk, 600).truncate()))
          .when(work > 0, (e) => e.child(h_flex().flex_none().gap(4).items_center().child(div().size(6).rounded(3).bg(UI.workingOnChrome)).child(txt(String(work), TYPE.small, UI.chromeText))))
          .when(need > 0, (e) => e.child(div().flex_none().px(6).rounded(8).bg(UI.alert).child(txt(needWords(need), TYPE.small, UI.cream, 600))))
          .when(!work && !need, (e) => e.child(txt(String(people.length), TYPE.small, UI.chromeQuiet)))))
      .when(!!more, (e) => e.gap(3).child(more));
  }

  // The room's "+ Space" plaque, in the lounge past the last zone: makes a space like the Bar's button.
  // `w` px wide, or a bare "+" when `compact`.
  newSpacePlaque(x, y, w, compact) {
    return h_flex().absolute().left(Math.round(x - w / 2)).top(Math.round(y)).w(Math.ceil(w)).h(PLAQUE_H).overflow_hidden().justify_center()
      .child(h_flex().id("zone-new").h(PLAQUE_H).px(8).gap(5).items_center().rounded(6).bg(UI.rail).border(1).border_color(UI.queueEdge).opacity(0.86)
        .cursor_pointer().hover((el) => el.opacity(1).bg(UI.queueEdge)).role("button").accessibility_label(withKey("New space: pick its folder", hints().newSpace))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => this.newSpace(cx))
        .child(txt(compact ? "+" : "+ Space", TYPE.small, UI.chromeInk, 600)));
  }

  hoverNote(a, x, y, now) {
    const tag = workerTag({ status: a.status, stalledMs: this.stalled.get(a.address) ?? null, subAgents: a.subAgents });
    return v_flex().absolute().left(Math.max(8, Math.min(x, this.size.width - 228))).top(Math.max(8, Math.min(y, this.size.height - 150)))
      .w(220).p(10).gap(2).rounded(8).bg(UI.paper).border(1).border_color(UI.edge)
      .child(txt(a.name, TYPE.body, UI.ink, 600).truncate())
      .child(txt(this.spaceLabel(a.address), TYPE.small, UI.soft).truncate())
      .when(!!a.title, (e) => e.child(txt(a.title, TYPE.small, UI.soft).truncate()))
      .child(txt(`${STATUS_WORD[a.status] ?? a.status} · ${stateAge(now - (this.since[a.address]?.at ?? now))}`, TYPE.small, a.status === "blocked" ? UI.alertInk : UI.ink, 500))
      .when(!!tag.stalledLong, (e) => e.child(txt(tag.stalledLong, TYPE.small, UI.ink, 600)))
      .when(!!tag.rollupLong, (e) => e.child(txt(tag.rollupLong, TYPE.small, UI.soft).truncate()));
  }

  // The Whiteboard's text: one line per model group above the board, pinned to it as the camera
  // moves. GPUI cannot lay text on the wall itself (DESIGN.md), so it stands in front like a plaque.
  // Low and critical bars are said in words with when they refill, so the board reads without colour.
  // A stale or offline source adds a last line saying so (usage.js usageView).
  // As a list, empty with nothing to caption or the Whiteboard out of sight (child() takes no null).
  quotaCaption(camera, view, visible) {
    const { quota, quotaNote } = this.snap(), rows = quota ?? [], at = this.plan && boardCaptionPoint(this.plan);
    if ((!rows.length && !quotaNote) || !at || camera.view[1] <= 0.001) return [];
    const p = view(...at);
    if (!visible(p, 40)) return [];
    const w = 320, said = [...rows.map((r) => r.text), ...(quotaNote ? [quotaNote] : [])];
    return [v_flex().id("quota-caption").absolute().left(Math.round(p.x - w / 2)).bottom(Math.round(this.size.height - p.y)).w(w)
      .px(8).py(3).gap(0).rounded(6).bg(UI.rail).role("group").accessibility_label(`Model quota: ${said.join("; ")}`)
      .children(rows.map((r) => txt(r.text, TYPE.small, r.bars.some((b) => b.warn) ? UI.chromeInk : UI.chromeText,
        r.bars.some((b) => b.warn) ? 600 : 400).truncate()))
      .children(quotaNote ? [txt(quotaNote, TYPE.small, UI.chromeText, 400).italic().truncate()] : [])];
  }

  // The Quota Card (quotacard.js), opened and closed by the quota key (office.quota), the
  // palette or a click on the 3D Whiteboard; Escape closes it while the room has the keyboard. Shared, so the command reaches
  // the room copy whichever copy hears it.
  toggleQuotaCard(open = !shared(KEYS.quotaCard)) {
    setShared(KEYS.quotaCard, open || null);
    if (!open) this.quotaKeys?.cardClosed();
  }

  // As a list, empty while the card is closed (child() takes no null).
  quotaCardEl() {
    if (!shared(KEYS.quotaCard)) return [];
    const { usage, quotaNote } = this.snap();
    return [renderQuotaCard({ card: quotaCard(usage, quotaNote), width: this.size.width, hint: hints().quota, focus: this.quotaKeys?.close,
      onClose: (cx) => { this.toggleQuotaCard(false); cx.notify(); } })];
  }

  // A click on the 3D Whiteboard opens or closes the Quota Card (quotacard.js whiteboardButton).
  quotaBoardHit(camera) {
    const { quota, quotaNote } = this.snap();
    const box = (quota?.length || quotaNote) && this.plan && whiteboardHitBox(camera, this.plan);
    if (!box) return [];
    return [whiteboardButton({ box, open: !!shared(KEYS.quotaCard), hint: hints().quota, focus: this.quotaKeys?.board,
      onToggle: (cx) => { this.toggleQuotaCard(); cx.notify(); } })];
  }

  sceneHit(id, label, point, width, height, action, address = null) {
    return div().id(id).absolute().left(Math.round(point.x - width / 2)).top(Math.round(point.y - height / 2)).w(width).h(height)
      .cursor_pointer().role("button").accessibility_label(label)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => action(cx))
      .when(address != null, (e) => e.on_hover((hovered) => {
        this.hover = hovered ? address : this.hover === address ? null : this.hover;
      }));
  }

  sceneParts(camera, plan, desks, walkers, cat, date, now) {
    const { mood, dark } = this.look;
    const scene = { camera, plan, zones: this.zones, cat, hour: date.getHours(), minute: date.getMinutes(),
      door: this.door > now, seed: this.seed, calm: this.calm, mood, dark, quota: this.snap().quota };
    const viewKey = JSON.stringify(camera);
    // A piece of furniture, a desk, a walker or the cat also has a footprint for viewOrder: the floor
    // the furniture covers, the desk's two cells with its chair, a body's reach round its feet.
    const slot = (id, part, key, x, y, footprint) => ({ id, part, scene, key: `${viewKey}|${mood}|${dark}|${key}`,
      depth: x == null ? Infinity : project(camera, x, y, 0).depth, ...footprint });
    const parts = [slot("floor", { kind: "floor" }, JSON.stringify(scene.zones))];
    if (camera.view[0] > 0.001) parts.push(slot("wall-x", { kind: "wall", axis: "x" }, `${scene.door}:${scene.hour}:${scene.minute}`));
    if (camera.view[1] > 0.001) parts.push(slot("wall-y", { kind: "wall", axis: "y" }, quotaKey(scene.quota)));
    for (const { name, x, y, footprint } of sceneFurniture(plan)) parts.push(slot(`furniture-${name}`, { kind: "furniture", name }, "", x, y, footprint));
    for (const [index, d] of desks.entries()) {
      const a = d.a, desk = { ...d, away: !!this.trips[a?.address] };
      const key = JSON.stringify([index, d.x, d.y, desk.away, a?.address, a?.status, a?.app, a?.program?.name, a?.focused, a?.name, a?.title]);
      parts.push(slot(`desk-${index}`, { kind: "desk", index, desk }, key, d.x + 1, d.y + 0.88, deskFootprint(d)));
    }
    for (const walker of walkers) {
      const key = [walker.x, walker.y, walker.facing, walker.step, walker.phase, walker.a.status].join("|");
      parts.push(slot(`walker-${walker.a.address}`, { kind: "walker", walker }, key, walker.x, walker.y, bodyFootprint(walker.x, walker.y)));
    }
    parts.push(slot("cat", { kind: "cat" }, JSON.stringify(cat), cat.x, cat.y, bodyFootprint(cat.x, cat.y)));
    return viewOrder(parts, eyeOf(camera));
  }

  floorPlan(list, zones, now) {
    const { width, height } = this.size, byAddress = new Map(list.map((a) => [a.address, a]));
    // Every agent sits at a desk, a sub-agent too (rules.js spaceZones).
    const groups = zones.map((z) => ({ key: z.key, name: z.name, space: z.space ?? null, agents: z.addresses.map((address) => byAddress.get(address)).filter(Boolean) }));
    const carpets = carpetColours(groups.map((g) => g.key), ZONES.length);
    for (const [i, g] of groups.entries()) g.color = carpets[i];
    const counts = groups.map((g) => g.agents.length), key = `${width},${height}:${counts.join()}`;
    if (key !== this.planKey) {
      this.planKey = key;
      this.plan = fitOffice(counts, width, height, { wallH: WALL_H, pad: 16, maxK: 2 });
    }
    const geo = this.plan;
    this.zones = geo.zones.map((z, i) => ({ x: z.x, y: z.y, w: z.w, d: z.d, color: ZONES[groups[i].color], name: groups[i].name }));
    const desks = geo.desks.map((d) => ({ ...d, a: groups[d.zone].agents[d.j] ?? null, zoneKey: groups[d.zone].key }));
    const taken = desks.filter((d) => d.a);
    this.positionWorkers(geo, taken, now);
    return { geo, groups, desks, taken };
  }

  preparePerspective(plan, desks, groups, list, now, date) {
    const { width, height } = this.size, target = this.cameraTarget;
    const desk = target?.address ? this.seats[target.address] : null;
    const zone = target?.key ? this.zones[groups.findIndex((g) => g.key === target.key)] : null;
    // The desk or zone left the room: ease back out. It moved (the plan was refitted): follow it.
    if (target && !desk && !zone) {
      this.cameraTarget = null;
      this.retargetCamera(moveTo(this.view, { ...OVERVIEW, yaw: this.view.target.yaw, pitch: this.view.target.pitch }, this.cameraOptions()));
    } else if (target) {
      const aim = desk ? seatAim(seatOf(desk)) : zoneAim(zone);
      if (aim.some((v, i) => Math.abs(v - target.aim[i]) > 1e-9)) {
        this.cameraTarget = { ...target, aim };
        this.retargetCamera(aimAt(this.view, aim));
      }
    }
    const state = this.view.current, camera = fitPerspective(plan, width, height, state, state.focus ?? null);
    const walkers = list.filter((a) => this.trips[a.address]).map((a) => {
      const t = this.trips[a.address];
      return { a, ...walkPosition(t, now), phase: t.phase, chatting: t.phase === "stay" && t.spot?.key === "chat" };
    });
    const restingCat = { x: 1, y: plan.hLanes.at(-1), facing: "front", step: 0, moving: false };
    const position = this.cat.path?.[this.cat.i] ? walkPosition(this.cat, now) : restingCat;
    const cat = { ...position, coat: this.cat.coat, walking: position.moving && !this.calm };
    return { camera, desks, walkers, zones: this.zones, groups, parts: this.sceneParts(camera, plan, desks, walkers, cat, date, now) };
  }

  updatePerspective(cx, now = Date.now()) {
    if (this.sceneMode !== "3d") { this.wakeFrames(now); return false; }
    const { list, zones } = this.zonesNow(), { geo, desks, groups } = this.floorPlan(list, zones, now);
    this.scenePending = this.preparePerspective(geo, desks, groups, list, now, new Date());
    const changed = this.syncScene(cx);
    this.wakeFrames(now);
    return changed;
  }

  perspectiveFloor(list, now) {
    const frame = this.sceneDisplayed;
    if (!frame) {
      const { scene, part } = this.scenePending.parts[0];
      return this.floorRoot().child(drawScenePiece(scene, part)).child(this.queueCard(list, now)).child(this.boardView).child(this.sceneToolbar())
        .children(this.quotaCardEl());
    }
    const { camera, desks, walkers, zones, groups, parts } = frame;
    const { width, height } = camera;
    const view = (x, y, z) => project(camera, x, y, z);
    const visible = (p, pad = 0) => p.x >= -pad && p.x <= width + pad && p.y >= -pad && p.y <= height + pad;
    const pieces = parts.flatMap(({ id }) => {
      const view = this.sceneViews.get(id)?.view;
      return view ? [div().id(`piece-${id}`).absolute().left(0).top(0).w(width).h(height).child(view)] : [];
    });
    const scene = this.cameraInput(div().relative().size_full().children(pieces));
    const tags = [];
    const targets = [];
    for (const [i, d] of desks.entries()) {
      const p = view(d.x + 1, d.y + 0.9, 0.69), a = d.a;
      if (a) {
        const s = seatOf(d), head = view(s.x, s.y, a.status === "blocked" ? 1.68 : 1.5);
        if (visible(head, 55)) tags.push({ a, box: { ...this.tagBox(a, head.x, head.y, 1, now), bottom: head.y - 6 } });
      }
      if (this.demo || !visible(p, 80)) continue;
      targets.push({ p, key: a ? `desk-${a.address}` : `empty-${i}`, label: a ? `${a.name}: ${STATUS_WORD[a.status] ?? a.status}. Open it`
        : `Start an agent in ${groups[d.zone].name || "this zone"}`, w: Math.max(24, p.scale * 1.28), h: Math.max(24, p.scale * 1.03),
        action: a ? () => openOnAgent(a.address) : (cx) => this.startAgent(d.zoneKey, cx), address: a?.address });
    }
    for (const walker of walkers) {
      const p = view(walker.x, walker.y, 0.78);
      if (this.demo || !visible(p, 55)) continue;
      targets.push({ p, key: `worker-${walker.a.address}`, label: `${walker.a.name}. Open it`, w: Math.max(20, p.scale * 0.56), h: p.scale * 1.3,
        action: () => openOnAgent(walker.a.address), address: walker.a.address });
    }
    scene.children(this.quotaBoardHit(camera));
    scene.children(targets.sort((a, b) => b.p.depth - a.p.depth).map((t) => this.sceneHit(t.key, t.label, t.p, t.w, t.h, t.action, t.address)));
    const spots = zones.flatMap((z, i) => {
      if (!z.name) return [];
      const p = view(z.x + z.w / 2, camera.view[1] < -0.15 ? z.y - 0.25 : z.y + z.d + 0.48, 0.02);
      return visible(p, 15) ? [{ zone: z, group: groups[i], x: p.x, y: p.y }] : [];
    });
    const lastZone = zones.at(-1), add = lastZone && !this.demo
      && view(newSpaceSpot({ zones }), camera.view[1] < -0.15 ? lastZone.y - 0.25 : lastZone.y + lastZone.d + 0.48, 0.02);
    const plaques = this.plaques(spots, add && visible(add, 15) ? add : null, true);
    const chats = walkers.flatMap((a) => {
      if (!a.chatting) return [];
      const p = view(a.x, a.y, 1.82);
      return visible(p) ? [h_flex().absolute().left(p.x - 11).top(p.y - 14).w(22).justify_center().rounded(6).bg(UI.paper)
        .child(txt("…", TYPE.small, UI.ink, 600))] : [];
    });
    const hovered = this.hover && desks.find((d) => d.a?.address === this.hover), s = hovered && seatOf(hovered);
    const note = s && view(s.x + 0.56, s.y, 1.75);
    this.hoverDrawn = this.hover;
    return this.floorRoot().child(scene).children(plaques).children(chats).children(this.quotaCaption(camera, view, visible)).children(this.floorTags(tags, now))
      .child(this.queueCard(list, now)).child(this.boardView).child(this.sceneToolbar())
      .when(!!note && !this.cameraDrag && visible(note, 30), (e) => e.child(this.hoverNote(hovered.a, note.x, note.y, now)))
      .children(this.quotaCardEl());
  }

  render() {
    const p = props() ?? {};
    if (p.role === "settings") return this.settingsView;
    this.demo = !!p.demo;
    // A render the timer asked for draws what that tick read; any other reads Herdr afresh.
    if (!this.ownRender) this.lookNow();
    this.snap(!this.ownRender);
    this.ownRender = false;
    if (p.role === "rail") {
      const s = this.snap().spaces.find((s) => s.active), tab = s?.tabs.find((t) => t.active);
      const open = panelState(layout()).open, keyHints = hints();
      // The button sits at the left end: Herdr's toasts cover the bottom-right corner.
      return h_flex().size_full().bg(UI.rail).px(8).gap(10).items_center()
        .child(h_flex().id("rail-panel").h_full().px(8).gap(6).items_center().cursor_pointer().hover((e) => e.bg(UI.chromeHover))
          .role("button").accessibility_label(withKey(`${open ? "Hide" : "Show"} the panel`, keyHints.panel))
          // Decide on the press, act on the click: the press can move the keyboard off the room, and the
          // 250 ms focus-loss tick may open the panel before the click lands. The state seen at the press
          // (this Bar copy's own) is what the user meant to change.
          .on_mouse_down("left", (_e, cx) => { this.railWasOpen = panelState(layout()).open; cx.stop_propagation(); })
          .on_click(() => {
            const wasOpen = this.railWasOpen ?? panelState(layout()).open;
            this.railWasOpen = undefined;
            if (wasOpen) closePanel(); else if (focused()?.agent) openOnAgent(focused().agent); else openBoard();
          })
          .child(txt(open ? "Hide panel" : "Show panel", TYPE.small, UI.chromeInk, 500))
          .when(!!keyHints.panel, (e) => e.child(txt(keyHints.panel.label, TYPE.small, UI.chromeQuiet))))
        .child(div().w(1).h(14).bg(UI.divider))
        .child(this.railContext(s, tab))
        .child(div().w(1).h(14).bg(UI.divider))
        .child(this.railButton("rail-start", "+ Agent", keyHints.start, "Start an agent in this space", () => run(OFFICE_ACTIONS.start)))
        .child(this.railButton("rail-space", "+ Space", keyHints.newSpace, "New space: pick its folder", () => run(OFFICE_ACTIONS.newSpace)))
        .child(this.railButton("rail-board", "Board", keyHints.board, "Open the board", () => openBoard()))
        .child(this.railButton("rail-settings", "Settings", keyHints.settings, "Office settings: name, GitHub, motion, colours", () => run(OFFICE_ACTIONS.settings)));
    }
    if (p.role === "panel-header") return this.panelHeader();
    if (p.role === "board") {
      const now = Date.now(), { office, board, model } = this.liveBoard();
      return renderBoardPanel(model, board, office, now, shared(KEYS.boardSel) ?? null, this.boardScroll, this.boardOut);
    }
    // props.demo fills the desks with sample workers in every state (for previews).
    const { list, zones } = this.zonesNow();
    const { width: w, height: h } = this.size, now = new Date(), ts = Date.now();
    if (this.sceneMode === "3d") {
      this.deskSlots = [];
      if (!this.sceneDisplayed) {
        const { geo, desks, groups } = this.floorPlan(list, zones, ts);
        this.scenePending = this.preparePerspective(geo, desks, groups, list, ts, now);
      }
      return this.perspectiveFloor(list, ts);
    }
    const { geo, groups, desks, taken } = this.floorPlan(list, zones, ts);
    const k = geo.k, P = (x, y, z = 0) => toScreen(geo, x, y, z), { mood } = this.look;

    this.deskSlots = desks.map((d, i) => this.deskSlot(d.a, i, k, d.a && this.trips[d.a.address], d.zoneKey));
    const deskAt = (d, i) => {
      const view = this.deskViews[i], slot = this.deskSlots[i];
      const [x, y] = P(d.x, d.y);
      return at(x, y).child(view && this.deskKeys[i] === JSON.stringify(slot) ? view : this.deskEl({ ...slot, owner: this }));
    };
    // Everything that stands on the floor, in painter's order.
    const things = desks.map((d, i) => ({ x0: d.x, y0: d.y, x1: d.x + 2, y1: d.y + 2, el: () => deskAt(d, i) }));
    const prop = (name, x, y, x1, y1, ax = x, ay = y) => things.push({ x0: x, y0: y, x1, y1, el: () => { const [sx, sy] = P(ax, ay); return at(sx, sy).child(spr(name, k, mood)); } });
    prop("bookcase", 0, 0.06, 0.4, 1.94, 0, 0);
    prop("coffee", geo.W - 2 + 0.1, 0.1, geo.W - 1.1, 0.9, geo.W - 2, 0);
    prop("cooler", geo.W - 1 + 0.3, 0.3, geo.W - 0.3, 0.7, geo.W - 1, 0);
    prop("plant", geo.W - 1 + 0.25, geo.D - 1 + 0.25, geo.W - 0.25, geo.D - 0.25, geo.W - 1, geo.D - 1);
    if (geo.D >= 8) prop("sofa", 0, geo.D - 2, 0.9, geo.D, 0, geo.D - 2);
    for (const a of list) {
      const t = this.trips[a.address];
      if (!t) continue;
      const q = t.path[t.i];
      things.push({ x0: q.x - 0.2, y0: q.y - 0.2, x1: q.x + 0.2, y1: q.y + 0.2, el: () => this.walker(a, k) });
    }
    const c = this.cat;
    const cp = c.path?.[c.i] ?? { x: 1, y: geo.hLanes.at(-1), ms: 16 };
    things.push({ x0: cp.x - 0.15, y0: cp.y - 0.15, x1: cp.x + 0.15, y1: cp.y + 0.15, el: () => {
      const [x, y] = P(cp.x, cp.y), walking = c.path && !c.resting, left = cp.facing === "back-l" || cp.facing === "front-l";
      const name = walking ? (left ? "cat-walk-l" : "cat-walk") : "cat-sit";
      // Only a leg in progress animates: a new or resting cat is placed at once (GPUI animates a new
      // element from the origin, so a long duration would show it crossing the walls).
      const ms = walking ? cp.ms : 16;
      return at(x, y).id("cat").when(!this.calm, (e) => glide(e, ms))
        .child(tint(`${name}-mask`, c.coat, k, mood)).child(spr(`${name}-ink`, k, mood));
    } });

    const tags = taken.map((d) => { const st = seatOf(d), [x, y] = P(st.x, st.y); return { a: d.a, box: this.tagBox(d.a, x, y, k, ts) }; });
    const hd = taken.find((d) => d.a.address === this.hover), hovered = hd?.a, addAt = P(newSpaceSpot(geo), geo.D);
    this.hoverDrawn = this.hover;
    return this.floorRoot()
      // The retained room once the timer has handed it this plan, else drawn inline.
      .child(this.roomDrawnFrom === JSON.stringify(this.roomProps()) ? this.roomView : drawRoom(this.roomProps()))
      // The room, desks, workers and cat are lit for the mood (dusk, night) colour by colour with
      // roomlight.js shadeRoom, the 3D view's mixOklab, so they keep their colour as they darken.
      .children(drawOrder(things).map((t) => t.el()))
      // Zone plaques, name tags and the HUD are not lit: they are read, not part of the room.
      .children(this.plaques(this.zones.flatMap((z, i) => {
        if (!z.name) return [];
        const [x, y] = P(z.x + z.w / 2, geo.D);
        return [{ zone: z, group: groups[i], x, y }];
      }), this.demo ? null : { x: addAt[0], y: addAt[1] }, false))
      .children(this.floorTags(tags, ts))
      .child(this.queueCard(list, ts))
      .child(this.boardView)
      .child(this.sceneToolbar())
      .when(!!hovered, (e) => {
        const s = seatOf(hd), [x, y] = P(s.x, s.y);
        return e.child(this.hoverNote(hovered, x + 40 * k, y - 110 * k, ts));
      })
      .children(this.quotaCardEl());
  }
}

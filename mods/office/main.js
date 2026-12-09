import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, spaces, props, run, exec, setAgentOrder, knownAgents, layout, focused, nextCommand, panes, terminals, shared, setShared,
  checking, window as appWindow, readTextFile, appHome, home, layoutOptions, settings, pickFolder, openOverlay, closeOverlay } from "herdr";
import { UI, TYPE, ART, txt, ZONES, CATS } from "./art.js";
import { oneOf, carpetColours, seedOf } from "./seeded.js";
import { seatedPose, asleep, POSE_MS, POSE_ZOOM } from "./pose.js";
import { waypoint, spotTaken, othersAhead, stepAlong, stepTrip, chooseOuting, catPauseMs, PATIENCE } from "./walk.js";
import { appearanceWatcher } from "./look.js";
import { placePlaques, plaqueItem, plaqueWidth, needWords, newSpaceItem, PLAQUE_H } from "./plaques.js";
import { fitOffice, seatOf, aisleOf, route, facingOf, viewOrder, BODY_REACH, placeOf, wallPlan, stackLabels, walkPosition, newSpaceSpot, deskFootprint, bodyFootprint } from "./iso.js";
import { OVERVIEW, eyeOf, fitPerspective, magnify, orbit, pan, project, anchorFocus, deskFocus, zoneOverview, seatAim, zoneAim, moveTo, nudge, grab, aimAt, advance, destination, resting } from "./camera.js";
import { drawScenePiece, isDistant, sceneFurniture, quotaKey, boardCaptionPoint, whiteboardHitBox } from "./scene.js";
import { FRAME_MS, frameClock, sceneBusy } from "./frames.js";
import { panelState, panelEdges, revealStep, shellFollowAction, shellMoved, isShellPane, overlaysFromStatus, revealFocusAction, repoLookupDue, jumpAction, focusLossAction, DESK_START_MS, KEYS, boardTargets, needsRows, moveSelection, parseOffice, officeLook, cwdKey, placeAgents, boardModel, spaceZones, zoneFolder, officeSpaces, topicSearches, agentContext, wallRows, updatedLabel, fetchDue, formatAge, firstLine, folderName, withKey, OFFICE_ACTIONS, isGithubUrl, demoTurn, toggleAsk, noteActivity, detectStalledAgents, workerTag, stateAge } from "./rules.js";
import { openOnAgent, revealAgent, revealTab, closePanel, togglePanel } from "./panel.js";
import { fetchBoard, fetchTopics, remoteOf, openGithub } from "./github.js";
import { syncStatus, syncBlocked } from "./sync.js";
import { SettingsPanel, SETTINGS_OVERLAY, readOffice } from "./settings.js";
import { hints } from "./hints.js";
import { WallBoard, boardShown, boardFilter, setBoardFilter } from "./board.js";
import { filterKey, urgentIds, nextUrgent, filterCounts } from "./filters.js";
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
// The agent an empty desk or a new space starts: the first one installed, as Herdr's own menu orders them.
const agentToStart = async () => { for (const agent of await knownAgents()) if (agent.installed) return agent; return null; };
const STATUS_WORD = { working: "Working", blocked: "Needs you", done: "Done", idle: "Idle" };
const TAG_H = 22, TAG_MAX = 170; // a name tag's height and widest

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
    // The header's "N min ago" ticks over even when no live data changes.
    if (props()?.role === "panel-header") cx.timer.every(60000, (cx) => cx.notify());
    // Role copies (Bar, header) take no keyboard: no focus handle, no commands.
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
        else if (c === "board") this.boardKeys(cx);
        else if (c === "refresh") this.refresh("manual", cx);
        else if (c === "zoom-in") this.zoomCamera(1.2, cx);
        else if (c === "zoom-out") this.zoomCamera(1 / 1.2, cx);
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
      this.syncBoard();
      // Both always run (no short-circuit): each keeps its own record up to date.
      const timedSince = this.trackSince(s.list, s.places, Date.now()), timedStall = this.trackStalls(s.list, s.terminals, Date.now());
      const timed = timedSince || timedStall;
      // Covered, minimized or on another Space, the room isn't seen, so nobody walks and nothing is
      // redrawn; the retained views, the keyboard rules and how long each agent has waited carry on.
      const visible = appWindow()?.visible !== false, shown = visible && !this.wasVisible;
      this.wasVisible = visible;
      const motion = visible && this.stepWalkers(s.list), scene = this.updatePerspective(cx);
      if (!visible && !scene) return;
      // A desk view reports hover to the room; the room draws the note on its next look.
      const hoverMoved = this.hover !== this.hoverDrawn;
      if (motion || scene || timed || hoverMoved || shown || flipped) { this.ownRender = true; cx.notify(); }
    });
    // Walkers and the cat between corners, drawn every 42 ms, and only while one of them is mid-leg
    // (or a scene is still to be drawn): an idle office runs no frame timer at all.
    // updatePerspective wakes it when something wants frames, so a walk the look starts (tick runs
    // before it) or a window shown again restarts it at once. An eased camera move
    // is stepped here too, until the view rests.
    this.frames = frameClock(cx.timer, FRAME_MS, (cx) => {
      const now = Date.now();
      if ((this.advanceCamera(now) || this.framesWanted(now)) && this.updatePerspective(cx, now)) { this.ownRender = true; cx.notify(); }
      return this.framesWanted(now);
    });
    this.frames.wake();
    // Seated workers typing, waving, looking round or asleep, at POSE_MS, and only while one of them
    // moves in a room on screen. While the walkers' clock runs it draws the poses too.
    this.poseFrames = frameClock(cx.timer, POSE_MS, (cx) => {
      if (!this.frames.running && this.updatePerspective(cx)) { this.ownRender = true; cx.notify(); }
      return this.posesWanted();
    });
  }

  posesWanted() { return !!this.posesMoving && !!this.sceneDisplayed && this.wasVisible && !this.calm; }

  framesWanted(now) {
    return sceneBusy({ displayed: !!this.sceneDisplayed,
      visible: this.wasVisible, calm: this.calm, movers: [this.cat, ...Object.values(this.trips)], easing: !resting(this.view) }, now);
  }

  // Starts the frame timer if it is stopped and something now wants frames. Cheap enough for every
  // look and every camera move; role copies (no room) have no frame timer.
  wakeFrames(now = Date.now()) {
    if (this.frames && !this.frames.running && this.framesWanted(now)) this.frames.wake();
    if (this.poseFrames && !this.poseFrames.running && this.posesWanted()) this.poseFrames.wake();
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
    const { demo, office, board, list, places, model } = this.liveBoard();
    const st = syncStatus(board, demo ? board.at + 3 * 60000 : now), label = st.detail ? `${st.label}: ${st.detail}` : st.label;
    const syncAlert = st.alert ? { title: board?.ok ? "partly updated" : st.label, detail: firstLine(st.detail) } : null;
    const rows = wallRows(model.rows, 10).map((x) => ({ name: x.name, short: x.short, other: x.other, dim: x.dim,
      needs: x.needs, inflight: x.inflight, backlog: x.backlog, dots: x.dots.map((d) => ({ status: d.status })) }));
    const fleet = { working: 0, blocked: 0, done: 0, idle: 0 };
    for (const a of list) if (a.status in fleet) fleet[a.status]++;
    const item = (x) => ({
      kind: x.kind, address: x.address ?? null, repo: x.repo ?? null, number: x.number ?? null,
      title: x.title ?? "", url: x.url ?? null, reason: x.reason ?? null,
      space: x.kind === "agent" ? (agentContext({ office, board, places, address: x.address })?.space ?? "") : null,
      age: x.kind === "agent" ? stateAge(now - (this.since[x.address]?.at ?? x.ts ?? now)) : (x.ts != null && !Number.isNaN(x.ts) ? formatAge(now - x.ts) : null),
    });
    // What the dock's tab shows, under boardTargets' row ids: needs-i, and pr-/issue-/bot- by space index.
    const shown = boardShown(model);
    const needs = needsRows(shown).map(item);
    const spaces = shown.spaces.map((s, pi) => ({
      pi, name: s.name, needs: s.needs, inflightCount: s.inflightCount, issueCount: s.issueCount,
      notFound: s.notFound, inflight: s.inflight.map(item), inflightMore: s.inflightMore, moreUrl: s.moreUrl,
      issues: s.issues.map(item), issuesMore: s.issuesMore, issuesMoreUrl: s.issuesMoreUrl,
      bots: s.bots.map(item), botsMore: s.botsMore,
    }));
    return { sign: office.name || office.sign, count: list.length, fleet, rows, needs, spaces, filter: boardFilter(),
      counts: filterCounts(model), selected: shared(KEYS.boardSel) ?? null, keys: !!this.dockKeys,
      syncAlert, refreshHint: hints().refresh, boardHint: hints().board, hudExpand: this.hudExpand ?? 0,
      label, error: office.error, compact: this.size.width < NARROW,
      colors: office.colors, width: this.size.width, height: this.size.height, demo, calm: !!this.calm, dark: this.look.dark };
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
    // The dock keeps the keys only while the room does.
    if (this.dockKeys && !hasKeys) this.leaveBoardKeys();
  }

  // The board key: expand the dock and hand it the keyboard, on its first row unless one is chosen.
  boardKeys(cx) {
    this.hudExpand = (this.hudExpand ?? 0) + 1;
    this.dockKeys = true;
    this.focusHandle.focus();
    this.snap(true);
    const targets = boardTargets(boardShown(this.liveBoard().model)), cur = shared(KEYS.boardSel) ?? null;
    if (!targets.some((t) => t.id === cur)) setShared(KEYS.boardSel, targets[0]?.id ?? null);
    this.syncBoard();
    this.refresh("board", cx);
  }

  leaveBoardKeys() {
    this.dockKeys = false;
    setShared(KEYS.boardSel, null);
    this.syncBoard();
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

  // Keys while the room holds the keyboard. 1 2 3 (or [ ]) pick the dock's All / Needs you / PRs tab
  // and r refreshes. With the dock holding the keys (the board key), up/down (or k/j) walk its rows,
  // n (shift-n back) jumps to the next urgent row, Return opens one and Escape hands the keys back to
  // the room; otherwise the keys steer the camera.
  onKey(e, cx) {
    if (e.modifiers?.platform || e.modifiers?.control || e.modifiers?.alt) return;
    // The quota card, while open, takes Escape before the panel does.
    if (shared(KEYS.quotaCard) && closesCard(e)) { this.toggleQuotaCard(false); cx.notify(); cx.stop_propagation(); return; }
    const filter = filterKey(e.key, boardFilter());
    if (filter) { setBoardFilter(filter); this.syncBoard(); cx.stop_propagation(); return; }
    if (e.key === "r") { this.refresh("manual", cx); cx.stop_propagation(); return; }
    if (!this.dockKeys) { this.onCameraKey(e, cx); return; }
    this.snap(true);
    const shown = boardShown(this.liveBoard().model), targets = boardTargets(shown), cur = shared(KEYS.boardSel) ?? null;
    const step = { up: -1, k: -1, down: 1, j: 1 }[e.key];
    const key = String(e.key ?? "").toLowerCase(), back = !!e.modifiers?.shift || e.key === "N";
    if (step) setShared(KEYS.boardSel, moveSelection(targets.map((t) => t.id), cur, step));
    else if (key === "n") setShared(KEYS.boardSel, nextUrgent(targets.map((t) => t.id), urgentIds(shown), cur, back ? -1 : 1));
    else if (e.key === "home" || e.key === "end") setShared(KEYS.boardSel, targets.at(e.key === "home" ? 0 : -1)?.id ?? null);
    else if (e.key === "enter") {
      const t = targets.find((x) => x.id === cur);
      if (t?.address) openOnAgent(t.address);
      else if (t?.url) openGithub(t.url);
      else return;
    }
    else if (e.key === "escape") this.leaveBoardKeys();
    else { this.onCameraKey(e, cx); return; }
    this.syncBoard();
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

  // Whether a worker has sat idle (or done) long enough to nod off at their desk (pose.js asleep).
  dozing(a, now) {
    const s = this.since?.[a.address];
    return asleep(a.status, s ? now - s.at : null, seedOf(a.address));
  }

  // Who may get up now: idle or done, at their desk and not already out.
  seatedWalkers(list) { return list.filter((a) => canWalk(a) && this.seats[a.address] && !this.trips[a.address]); }

  startOuting(list, now) {
    // Leave most of the room at their desks, regardless of how many agents are idle. A scripted
    // demo (demoCommand) sends people out itself.
    if (this.scripted || Object.values(this.trips).some((trip) => trip.spot)) return false;
    const outing = chooseOuting(this.seatedWalkers(list).filter((a) => !this.dozing(a, now)), Math.random, { eager: this.demo ? 4 : 1 });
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

  // A name tag's words: the tab, and the state with how long it has held (the red tag says waiting, a
  // Stalled one says stalled), and its sub-agents' Rollup (rules.js workerTag).
  tagWords(a, now) {
    const s = this.since[a.address];
    return { name: a.name ?? "", ...workerTag({ status: a.status, sinceMs: s ? now - s.at : null,
      stalledMs: this.stalled.get(a.address) ?? null, subAgents: a.subAgents }) };
  }

  // Where a worker's tag sits before collisions: centred on x with its bottom at `bottom`, and its
  // width as Geist 12 sets it (about 6.6 px a letter), capped.
  tagBox(a, x, bottom, now) {
    const { name, state, rollup } = this.tagWords(a, now);
    const w = Math.min(TAG_MAX, 16 + (a.status === "blocked" ? 0 : 12) + name.length * 6.8 + 5 + state.length * 6.3
      + (rollup ? 15 + rollup.length * 6.3 : 0));
    return { cx: x, bottom, w, h: TAG_H };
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

  // Above the panel: the focused agent (space / tab, status) and close. The Board lives in the floor overlay.
  panelHeader() {
    const { view } = panelState(layout());
    const { list, office, board, places } = this.zonesNow(), sp = this.snap().spaces.find((x) => x.active), t = sp?.tabs.find((x) => x.active);
    // The demo names its own focused agent, never a real space or tab.
    const a = list.find((x) => x.address === this.focusedAgent() && (this.demo || view === "terminal" || x.tab === t?.id));
    const ctx = a && agentContext({ office, board, places, address: a.address });
    const chip = a?.status === "blocked" ? div().flex_none().px(8).py(1).rounded(10).bg(UI.alert).child(txt("Needs you", TYPE.small, UI.cream, 600))
      : a && div().flex_none().child(txt(STATUS_WORD[a.status] ?? a.status, TYPE.small, UI.soft));
    const where = a ? ctx?.space ?? a.space_name ?? "" : sp?.name ?? "", what = a ? a.name : t?.name ?? "";
    const info = !a && !t ? div().flex_1().child(txt("No agent", TYPE.small, UI.soft)) : h_flex().flex_1().min_w(0).gap(8).items_center()
      .child(h_flex().min_w(0).items_center()
        .when(!!where, (e) => e.child(div().flex_none().child(txt(`${where} / `, TYPE.small, UI.soft))))
        .child(div().min_w(0).child(txt(what, TYPE.small, UI.ink, 600).truncate())))
      .when(!!chip, (e) => e.child(chip));
    return h_flex().size_full().h(30).px(10).gap(10).items_center().bg(UI.panel).border_b(1).border_color(UI.edge)
      .child(info)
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

  // A Bar button: crisp label, shortcut in tooltip and accessibility label so the bar stays uncluttered.
  railButton(id, label, hint, a11y, act, active = false) {
    const spoken = withKey(a11y, hint), tip = hint ? `${a11y} (${hint.label})` : a11y;
    return h_flex().id(id).flex_none().h(20).px(7).items_center().rounded(5).cursor_pointer()
      .bg(active ? UI.toggleOn : "#00000000").hover((e) => e.bg(active ? UI.toggleOnHover : UI.chromeHover))
      .role("button").accessibility_label(spoken).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => act(cx))
      .child(txt(label, TYPE.small, active ? UI.toggleInk : UI.chromeInk, 500));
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
    if (!desk) return;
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
    if (e.key === "0") this.resetCamera(cx);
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

  // The camera controls live in the Bottom Bar by default; they float over the floor only when the
  // user hides the Bottom Bar (Settings > Look > Bottom bar: Hide), so the floor never stacks two
  // toolbars on top of each other.
  floatingViewToolbar() {
    if (layoutOptions()?.rail !== "hide") return [];
    const button = (id, label, description, active, action) => h_flex().id(`scene-${id}`).h(24).px(8).min_w(24).justify_center().items_center().rounded(5)
      .bg(active ? UI.toggleOn : "#00000000").hover((e) => e.bg(active ? UI.toggleOnHover : UI.chromeHover)).cursor_pointer()
      .role("button").accessibility_label(description).tooltip(description)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => action(cx))
      .child(txt(label, TYPE.small, active ? UI.toggleInk : UI.chromeInk, 600));
    return [h_flex().absolute().right(12).bottom(12).gap(2).p(3).items_center().rounded(8).bg(UI.queue).border(1).border_color(UI.queueEdge)
      .child(button("minus", "−", "Zoom out (minus)", false, (cx) => this.zoomCamera(1 / 1.2, cx)))
      .child(button("plus", "+", "Zoom in (plus)", false, (cx) => this.zoomCamera(1.2, cx)))
      .child(button("fit", "Fit", "Fit the office (0)", false, (cx) => this.resetCamera(cx)))
      .child(button("desk", "Focus desk", "Focus the active agent's desk (F)", !!this.cameraTarget?.address, (cx) => this.focusCamera(cx)))];
  }

  // The Bar's camera controls. The Bar is its own copy of the mod, so each runs an office command the
  // room copy answers.
  railViewControls() {
    const cam = (id, label, description, cmd) => h_flex().id(`rail-cam-${id}`).flex_none().h(20).px(6).min_w(20).justify_center().items_center().rounded(5)
      .cursor_pointer().hover((e) => e.bg(UI.chromeHover))
      .role("button").accessibility_label(description).tooltip(description)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => run(cmd))
      .child(txt(label, TYPE.small, UI.chromeText, 500));
    return h_flex().flex_none().gap(4).items_center()
      .child(cam("minus", "−", "Zoom out (-)", "office.zoom-out"))
      .child(cam("plus", "+", "Zoom in (+)", "office.zoom-in"))
      .child(cam("fit", "Fit", "Fit the office (0)", "office.fit"))
      .child(cam("desk", "Desk", "Focus the active agent's desk (F)", "office.focus-desk"));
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
  plaques(spots, add) {
    const items = spots.map(({ zone, group }, i) => {
      const people = group.agents, need = people.filter((a) => a.status === "blocked").length, work = people.filter((a) => a.status === "working").length;
      const size = plaqueWidth({ name: zone.name, need, work, count: people.length, menu: !this.demo && !!group.space });
      return { ...plaqueItem(spots[i].x, spots[i].y, size), need, work };
    });
    if (add) items.push(newSpaceItem(add.x, add.y));
    const { width, height } = this.size;
    const spotsTaken = placePlaques(items, { top: 0, bottom: height - 18, left: 0, right: width });
    return spotsTaken.flatMap((p, i) => {
      if (!p) return [];
      const it = items[i], x = it.cx + p.dx, w = p.compact ? it.compact.w : it.w;
      if (i === spots.length) return [this.newSpacePlaque(x, p.y, w, p.compact)];
      return [this.zonePlaque(spots[i].zone, spots[i].group, x, p.y, w, p.compact, it)];
    });
  }

  // A zone's plaque, `w` px wide at most, centred on x with its top at y. The name truncates if the
  // estimate in plaqueWidth falls short, and the box clips, so the plaque never takes more than its
  // placed room. A compact plaque shows only the swatch and the count that matters most: who needs
  // you, else who is working, else everyone.
  zonePlaque(zone, group, x, y, w, compact, { need, work }) {
    const people = group.agents, space = this.demo ? null : group.space;
    // A zone of a Herdr space carries an integrated trailing ⋯ segment (and right-click) for Herdr's
    // space menu, keeping each space to one clean pill instead of two detached boxes.
    const more = space && h_flex().id(`zone-menu-${group.key}`).flex_none().h_full().px(6).items_center().justify_center()
      .cursor_pointer().hover((el) => el.bg(UI.queueEdge))
      .role("button").accessibility_label(`${zone.name}: rename or close the space`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); this.spaceMenu(space); })
      .child(txt("⋯", TYPE.small, UI.chromeInk, 600));
    return h_flex().absolute().left(Math.round(x - w / 2)).top(Math.round(y)).w(Math.ceil(w)).h(PLAQUE_H).overflow_hidden().justify_center().items_center()
      .child(h_flex().min_w(0).h(PLAQUE_H).items_center().rounded(6).bg(UI.rail).border(1).border_color(UI.queueEdge).overflow_hidden()
        .child(h_flex().id(`zone-${group.key}`).min_w(0).h_full().px(8).gap(7).items_center()
          .role("button").accessibility_label(`Focus ${zone.name}`)
          .cursor_pointer().hover((el) => el.bg(UI.queueEdge)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => this.zoneCamera(group.key, zone, cx))
          .when(!!space, (e) => e.on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.spaceMenu(space); }))
          .child(div().flex_none().size(9).rounded(2).bg(zone.color))
          .when(compact, (e) => e.child(need > 0
            ? div().flex_none().px(6).rounded(8).bg(UI.alert).child(txt(String(need), TYPE.small, UI.cream, 600))
            : txt(String(work || people.length), TYPE.small, work ? UI.chromeText : UI.chromeQuiet)))
          .when(!compact, (e) => e.child(div().min_w(0).child(txt(zone.name, TYPE.small, UI.chromeInk, 600).truncate()))
            .when(work > 0, (e) => e.child(h_flex().flex_none().gap(4).items_center().child(div().size(6).rounded(3).bg(UI.workingOnChrome)).child(txt(String(work), TYPE.small, UI.chromeText))))
            .when(need > 0, (e) => e.child(div().flex_none().px(6).rounded(8).bg(UI.alert).child(txt(needWords(need), TYPE.small, UI.cream, 600))))
            .when(!work && !need, (e) => e.child(txt(String(people.length), TYPE.small, UI.chromeQuiet)))))
        .when(!!more, (e) => e.child(div().flex_none().w(1).h(12).bg(UI.divider)).child(more)));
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
    const mark = a.status === "blocked" ? div().flex_none().w(4).h(11).rounded(2).bg(UI.alert)
      : a.status === "done" ? div().flex_none().size(8).rounded(4).border(2).border_color(UI.info)
      : a.status === "working" ? div().flex_none().size(8).rounded(4).bg(UI.working)
      : div().flex_none().size(5).rounded(3).bg(UI.idle);
    return v_flex().absolute().left(Math.max(12, Math.min(x, this.size.width - 236))).top(Math.max(12, Math.min(y, this.size.height - 156)))
      .w(224).p(10).gap(6).rounded(8).bg(UI.paper).border(1).border_color(UI.edge)
      .child(v_flex().gap(1)
        .child(txt(a.name, TYPE.body, UI.ink, 600).truncate())
        .child(txt(this.spaceLabel(a.address), TYPE.small, UI.quiet).truncate())
        .when(!!a.title, (e) => e.child(txt(a.title, TYPE.small, UI.soft).truncate())))
      .child(div().h(1).bg(UI.edge))
      .child(v_flex().gap(2)
        .child(h_flex().gap(6).items_center()
          .child(mark)
          .child(txt(`${STATUS_WORD[a.status] ?? a.status} · ${stateAge(now - (this.since[a.address]?.at ?? now))}`, TYPE.small, a.status === "blocked" ? UI.alertInk : UI.ink, 500)))
        .when(!!tag.stalledLong, (e) => e.child(txt(tag.stalledLong, TYPE.small, UI.ink, 600)))
        .when(!!tag.rollupLong, (e) => e.child(txt(tag.rollupLong, TYPE.small, UI.soft).truncate())));
  }

  // The Whiteboard's text: one line per model group above the board, pinned to it as the camera
  // moves. GPUI cannot lay text on the wall itself (DESIGN.md), so it stands in front like a plaque,
  // framed to match zone plaques and clickable to open the full Quota Card.
  quotaCaption(camera, view, visible) {
    const { quota, quotaNote } = this.snap(), rows = quota ?? [], at = this.plan && boardCaptionPoint(this.plan);
    if ((!rows.length && !quotaNote) || !at || camera.view[1] <= 0.001) return [];
    const p = view(...at);
    if (!visible(p, 40)) return [];
    const maxW = 280, said = [...rows.map((r) => r.text), ...(quotaNote ? [quotaNote] : [])];
    return [h_flex().absolute().left(Math.round(p.x - maxW / 2)).bottom(Math.round(this.size.height - p.y)).w(maxW).justify_center()
      .child(v_flex().id("quota-caption").max_w_full().px(8).py(4).gap(1).rounded(6).bg(UI.rail).border(1).border_color(UI.queueEdge)
        .cursor_pointer().hover((e) => e.bg(UI.queueEdge)).role("button").accessibility_label(`Model quota: ${said.join("; ")}. Open details`)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { this.toggleQuotaCard(); cx.notify(); })
        .children(rows.map((r) => txt(r.text, TYPE.small, r.bars.some((b) => b.warn) ? UI.chromeInk : UI.chromeText,
          r.bars.some((b) => b.warn) ? 600 : 400).truncate()))
        .children(quotaNote ? [txt(quotaNote, TYPE.small, UI.chromeText, 400).italic().truncate()] : []))];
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
    // A piece of furniture, a desk, a seat, a walker or the cat also has a footprint for viewOrder: the
    // floor the furniture covers, the desk's two cells with its chair, a body's reach round its feet (a
    // seat's is its worker's, so it sorts against its desk as a walker in that chair does).
    const slot = (id, part, key, x, y, footprint) => ({ id, part, scene, key: `${viewKey}|${mood}|${dark}|${key}`,
      depth: x == null ? Infinity : project(camera, x, y, 0).depth, ...footprint });
    const parts = [slot("floor", { kind: "floor" }, JSON.stringify(scene.zones))];
    if (camera.view[0] > 0.001) parts.push(slot("wall-x", { kind: "wall", axis: "x" }, `${scene.door}:${scene.hour}:${scene.minute}`));
    if (camera.view[1] > 0.001) parts.push(slot("wall-y", { kind: "wall", axis: "y" }, quotaKey(scene.quota)));
    for (const { name, x, y, footprint } of sceneFurniture(plan)) parts.push(slot(`furniture-${name}`, { kind: "furniture", name }, "", x, y, footprint));
    // What each seated worker is doing this frame (pose.js): held still under reduced motion, and
    // unless the camera is zoomed in to a zone or a desk (POSE_ZOOM) and near enough to see hands.
    // posesMoving: whether any of them wants frames.
    const still = !!this.calm || (this.view?.current?.zoom ?? 1) < POSE_ZOOM || isDistant(camera);
    this.posesMoving = false;
    for (const [index, d] of desks.entries()) {
      const a = d.a, desk = { ...d, away: !!this.trips[a?.address] };
      if (a && !desk.away) {
        const s = this.since?.[a.address];
        desk.pose = seatedPose({ status: a.status, sinceMs: s ? now - s.at : null, now, seed: seedOf(a.address), still });
        if (desk.pose.moving) this.posesMoving = true;
      }
      // The desk changes only with its place and whether anyone works there (its power lights); the
      // seat (screen, chair and worker) with everything else, a pose included.
      parts.push(slot(`desk-${index}`, { kind: "desk", index, desk }, JSON.stringify([index, d.x, d.y, !!a]), d.x + 1, d.y + 0.88, deskFootprint(d)));
      const seat = seatOf(d), key = JSON.stringify([d.x, d.y, desk.away, a?.address, a?.status, a?.app, a?.program?.name, desk.pose?.key]);
      parts.push(slot(`seat-${index}`, { kind: "seat", index, desk }, key, seat.x, seat.y, bodyFootprint(seat.x, seat.y)));
    }
    for (const walker of walkers) {
      const key = [walker.x, walker.y, walker.facing, walker.step, walker.phase, walker.a.status].join("|");
      parts.push(slot(`walker-${walker.a.address}`, { kind: "walker", walker }, key, walker.x, walker.y, bodyFootprint(walker.x, walker.y)));
    }
    parts.push(slot("cat", { kind: "cat" }, JSON.stringify(cat), cat.x, cat.y, bodyFootprint(cat.x, cat.y)));
    // The building round the office (scene.js worldPiece): what the office can hide first, under the
    // backdrop's piece of it, and what can only hide the office last.
    return [slot("world-back", { kind: "world", side: "back" }, ""), ...viewOrder(parts, eyeOf(camera)), slot("world-front", { kind: "world", side: "front" }, "")];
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
      this.plan = fitOffice(counts, width, height, { pad: 16 });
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
      return this.floorRoot().child(drawScenePiece(scene, part)).child(this.boardView).children(this.floatingViewToolbar())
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
        if (visible(head, 55)) tags.push({ a, box: this.tagBox(a, head.x, head.y - 6, now) });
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
    const plaques = this.plaques(spots, add && visible(add, 15) ? add : null);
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
      .child(this.boardView).children(this.floatingViewToolbar())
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
      const open = panelState(layout()).open, keyHints = hints(), quotaOpen = !!shared(KEYS.quotaCard);
      const hasQuota = this.demo || !!this.office.usage;
      // Everything flows from the left so the far bottom-right stays clear of Herdr's toasts.
      return h_flex().size_full().bg(UI.rail).border_t(1).border_color(UI.divider).px(8).gap(6).items_center()
        .child(h_flex().id("rail-panel").flex_none().h(20).px(7).gap(6).items_center().rounded(5).cursor_pointer().hover((e) => e.bg(UI.chromeHover))
          .role("button").accessibility_label(withKey(`${open ? "Hide" : "Show"} the panel`, keyHints.panel))
          .tooltip(keyHints.panel ? `${open ? "Hide" : "Show"} the panel (${keyHints.panel.label})` : `${open ? "Hide" : "Show"} the panel`)
          // Decide on the press, act on the click: the press can move the keyboard off the room, and the
          // 250 ms focus-loss tick may open the panel before the click lands. The state seen at the press
          // (this Bar copy's own) is what the user meant to change.
          .on_mouse_down("left", (_e, cx) => { this.railWasOpen = panelState(layout()).open; cx.stop_propagation(); })
          .on_click(() => {
            const wasOpen = this.railWasOpen ?? panelState(layout()).open;
            this.railWasOpen = undefined;
            if (wasOpen) closePanel(); else if (focused()?.agent) openOnAgent(focused().agent); else this.revealActiveTab();
          })
          .child(txt(open ? "Hide panel" : "Show panel", TYPE.small, UI.chromeInk, 500))
          .when(!!keyHints.panel, (e) => e.child(txt(keyHints.panel.label, TYPE.small, UI.chromeQuiet))))
        .child(div().flex_none().w(1).h(14).bg(UI.divider))
        .child(this.railContext(s, tab))
        .child(div().flex_none().w(1).h(14).bg(UI.divider))
        .child(h_flex().flex_none().gap(2).items_center()
          .child(this.railButton("rail-start", "+ Agent", keyHints.start, "Start an agent in this space", () => run(OFFICE_ACTIONS.start)))
          .child(this.railButton("rail-space", "+ Space", keyHints.newSpace, "New space: pick its folder", () => run(OFFICE_ACTIONS.newSpace)))
          .when(hasQuota, (e) => e.child(this.railButton("rail-quota", "Quota", keyHints.quota, "Show or hide model quota", () => run(OFFICE_ACTIONS.quota), quotaOpen)))
          .child(this.railButton("rail-settings", "Settings", keyHints.settings, "Office settings", () => run(OFFICE_ACTIONS.settings))))
        .child(div().flex_none().w(1).h(14).bg(UI.divider))
        .child(this.railViewControls());
    }
    if (p.role === "panel-header") return this.panelHeader();
    // props.demo fills the desks with sample workers in every state (for previews).
    const { list, zones } = this.zonesNow();
    const now = new Date(), ts = Date.now();
    if (!this.sceneDisplayed) {
      const { geo, desks, groups } = this.floorPlan(list, zones, ts);
      this.scenePending = this.preparePerspective(geo, desks, groups, list, ts, now);
    }
    return this.perspectiveFloor(list, ts);
  }
}

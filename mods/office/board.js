import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, run, shared, setShared } from "herdr";
import { txt, UI, TYPE } from "./art.js";
import { boardSurface, isDark } from "./look.js";
import { formatAge, firstLine, spaceCounts, KEYS, withKey, OFFICE_ACTIONS } from "./rules.js";
import { syncStatus } from "./sync.js";
import { FILTERS, URGENT_REASONS, filterModel, filterCounts } from "./filters.js";
import { openBoard, openOnAgent } from "./panel.js";
import { openGithub } from "./github.js";

// The Wall Board in the HUD, top right: the sign, then one row per space (its agents as status
// marks, then needs-you / open PRs / issues). One click target: the board view.

// BOARD_LEFT keeps the HUD's left card clear of the macOS window buttons (top left, over the room).
export const BOARD_LEFT = 84, BOARD_W = 320, BOARD_COMPACT_W = 240;
export function floorHud(width, compact) {
  const narrow = width < 480, left = narrow ? 12 : BOARD_LEFT, top = narrow ? 42 : 12;
  const boardWidth = compact ? Math.min(BOARD_COMPACT_W, Math.floor(width * 0.43)) : BOARD_W;
  return { left, top, boardWidth, queueWidth: Math.max(0, Math.min(300, width - left - boardWidth - 24)) };
}
const { small: S, body: B, head: H } = TYPE;
// Read at draw time: UI changes with the appearance.
const DOT = { working: () => UI.working, blocked: () => UI.alert, done: () => UI.info, idle: () => UI.idle };
// Each status has its own shape as well as its colour, so it reads without telling red from green:
// working a solid dot, blocked a tall bar, done a ring, idle a small dot.
const dot = (status) => {
  const c = (DOT[status] ?? DOT.idle)();
  if (status === "blocked") return div().w(4).h(11).rounded(2).bg(c);
  if (status === "done") return div().size(8).rounded(4).border(2).border_color(c);
  if (status === "working") return div().size(8).rounded(4).bg(c);
  return div().size(5).rounded(3).bg(c);
};
const COUNT = [["You", "needs", () => UI.alert], ["PRs", "inflight", () => UI.info], ["Issues", "backlog", () => UI.soft]];
const ROW_H = 20, DOTS_W = 52, COUNT_W = 40;
const quiet = (row) => !row.other && !row.needs && !row.inflight && !row.backlog && !row.dots.length;

export class WallBoard extends View {
  init(p) { this.p = p; }
  update(p) { this.p = p; }

  dots(dots) {
    const shown = dots.slice(0, 4).map((d) => dot(d.status));
    return h_flex().flex_none().w(DOTS_W).gap(3).items_center().children(shown)
      .when(dots.length > 4, (e) => e.child(txt(`+${dots.length - 4}`, S, UI.soft)));
  }

  count(row, key, color) {
    const n = row[key];
    const cell = h_flex().flex_none().w(COUNT_W).justify_end().items_center();
    if (!n) return cell.child(txt("–", S, UI.quiet));
    if (key !== "needs") return cell.child(txt(String(n), B, color(), 500));
    // Needs-you is a filled chip: the one loud number on the card, readable without blinking.
    return cell.child(div().px(6).rounded(8).bg(UI.alert).child(txt(String(n), S, UI.cream, 600)));
  }

  row(row) {
    return h_flex().h(ROW_H).items_center().gap(6)
      .child(div().flex_1().min_w(0).child(txt(row.short, B, row.dim ? UI.quiet : UI.ink, row.dim ? 400 : 500).truncate()))
      .child(this.dots(row.dots))
      .when(!row.other, (e) => e.children(COUNT.map(([, key, color]) => this.count(row, key, color))))
      .when(!!row.other, (e) => e.child(div().w(COUNT_W * 3)));
  }

  render() {
    const { sign, count, rows, label, error, compact, summary, demo, width } = this.p;
    const hud = floorHud(width, compact);
    const title = h_flex().items_center().gap(8).pb(4)
      .child(div().min_w(0).child(txt(sign, H, UI.ink, 600).truncate())).child(div().flex_1())
      .child(txt(`${count} agent${count === 1 ? "" : "s"}`, S, UI.soft));
    const board = v_flex().id("wall-board").absolute().right(12).top(hud.top).px(12).py(10).gap(0)
      .bg(UI.paper).rounded(10).border(1).border_color(UI.edge).cursor_pointer()
      .role("button").accessibility_label(`Open the board: ${summary}`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => !demo && openBoard());
    if (compact) return board.w(hud.boardWidth).child(title).child(txt(summary, S, UI.soft));
    const heads = h_flex().h(16).items_center().gap(6).child(div().flex_1()).child(div().w(DOTS_W))
      .children(COUNT.map(([head]) => h_flex().flex_none().w(COUNT_W).justify_end().child(txt(head, S, UI.quiet))));
    return board.w(BOARD_W)
      .child(title).child(div().h(1).bg(UI.edge).mb(4))
      .child(heads)
      // Spaces with work or people show a row; the quiet ones share one line.
      .children(rows.filter((x) => !quiet(x)).map((x) => this.row(x)))
      .when(rows.some(quiet), (e) => e.child(div().pt(2).child(txt(`Quiet: ${rows.filter(quiet).map((x) => x.short).join(", ")}`, S, UI.quiet).truncate())))
      .child(div().pt(4).child(txt(error ?? label, S, error ? UI.alertInk : UI.quiet).truncate()));
  }
}

// ---- The board panel (role "board") and the header's Board-view part ----

const LABEL_MAX_W = 170; // a row's `repo#number` / `space / tab`: leaves room for the title and tag at 360 px
const stop = (_e, cx) => cx.stop_propagation();
const CLEAR = "#00000000";

// office.json's colors.board tints the list in the light appearance, lightened by boardSurface until
// its text is 4.5:1 on it; in the dark one the list is paper, so its text keeps its contrast.
const boardPaper = (colors) => (isDark() ? UI.paper : boardSurface(colors?.board));

function tag(reason, quiet) {
  const c = quiet ? UI.quiet : URGENT_REASONS.has(reason) ? UI.alertInk : UI.info;
  return div().flex_none().px(4).border(1).border_color(c).child(txt(reason, B, c).whitespace_nowrap());
}

// A row the arrow keys can land on: an option in the board's list, outlined in ink when selected
// (the border is always there, clear when not, so selecting moves nothing).
const option = (id, sel, label) => h_flex().id(id).w_full().px(4).py(2).cursor_pointer().border(1)
  .border_color(sel ? UI.ink : CLEAR).when(sel, (e) => e.bg(UI.hover)).hover((e) => e.bg(UI.hover))
  .role("list_box_option").aria_selected(sel).accessibility_label(label).on_mouse_down("left", stop);

// One row: `repo#number` (an agent: `space / tab`), title, age, reason. PRs and issues open on GitHub;
// a blocked agent opens the panel's Agent view on it. A bot PR's row is all quiet.
function itemRow(item, now, id, sel) {
  const quiet = !!item.bot;
  let label = `${item.repo}#${item.number}`, title = item.title ?? "";
  if (item.kind === "agent") {
    const a = agents().find((x) => x.address === item.address);
    label = `${a?.space_name ?? ""} / ${item.title ?? ""}`;
    title = item.repo ?? "";
  }
  const age = item.ts != null && !Number.isNaN(item.ts) ? formatAge(now - item.ts) : null;
  return option(id, sel, [label, title, item.reason, age].filter(Boolean).join(", ")).gap(8).items_center()
    .on_click(() => (item.kind === "agent" ? openOnAgent(item.address) : openGithub(item.url)))
    .when(quiet, (e) => e.pl(16))
    .child(div().flex_none().max_w(LABEL_MAX_W).child(txt(label, B, quiet ? UI.quiet : item.kind === "agent" ? UI.alertInk : UI.ink).truncate()))
    .child(div().flex_1().min_w(0).child(txt(title, B, quiet ? UI.quiet : UI.soft).truncate()))
    .when(!!age, (e) => e.child(div().flex_none().child(txt(age, B, quiet ? UI.quiet : UI.soft))))
    .when(!!item.reason, (e) => e.child(tag(item.reason, quiet)));
}

function moreRow(n, url, id, sel, quiet = false) {
  return option(id, sel, `${n} more on GitHub`).when(quiet, (e) => e.pl(16)).on_click(() => openGithub(url))
    .child(txt(`+${n} more`, B, quiet ? UI.quiet : UI.info));
}

const heading = (s) => div().pt(8).pb(2).aria_level(2).role("heading").child(txt(s, H, UI.ink).truncate());

// A space's heading with its counts beside it, zeros quiet, so a section is never blank.
function spaceHeading(p) {
  const counts = spaceCounts(p).flatMap((c, i) => [...(i ? [txt("·", B, UI.quiet)] : []), txt(c.text, B, c.zero ? UI.quiet : UI.soft).whitespace_nowrap()]);
  return h_flex().pt(8).pb(2).gap(6).items_center()
    .child(div().flex_none().max_w(LABEL_MAX_W).role("heading").aria_level(2).child(txt(p.name, H, UI.ink).truncate()))
    .child(h_flex().flex_1().min_w(0).gap(4).items_center().overflow_hidden().children(counts));
}

// The board's tab (FILTERS), shared so the room's keys and the board copy agree; and the model as
// that tab shows it. main.js walks boardTargets of boardShown, so the ids match what is drawn.
export const boardFilter = () => { const f = shared(KEYS.boardFilter); return FILTERS.some((x) => x.key === f) ? f : "all"; };
// A tab change drops the selection: row ids are positions, so the old id would land on another row.
export const setBoardFilter = (f) => {
  if (f === boardFilter()) return;
  setShared(KEYS.boardFilter, f);
  setShared(KEYS.boardSel, null);
};
export const boardShown = (model) => filterModel(model, boardFilter());

// The tab strip over the list: All, Needs you, PRs, each with its key (1 2 3, [ ] to step), then the
// urgent-jump hint, which is first to truncate at the 360 px minimum.
function filterTabs(model, filter) {
  const counts = filterCounts(model);
  const tab = (f) => {
    const sel = f.key === filter, n = counts[f.key];
    return h_flex().id(`board-filter-${f.key}`).flex_none().h(22).px(8).gap(4).items_center().rounded(5).border(1)
      .border_color(sel ? UI.ink : UI.edge).bg(sel ? UI.hover : CLEAR).hover((e) => e.bg(UI.hover)).cursor_pointer()
      .role("tab").aria_selected(sel).accessibility_label(`${f.label}${n != null ? `, ${n}` : ""} (${f.hotkey})`)
      .on_mouse_down("left", stop).on_click(() => setBoardFilter(f.key))
      .child(txt(f.label, S, UI.ink, sel ? 600 : 400).whitespace_nowrap())
      .when(n != null, (e) => e.child(txt(String(n), S, f.key === "needs" && n ? UI.alertInk : UI.soft, 500)));
  };
  return h_flex().flex_none().px(10).pt(8).pb(4).gap(4).items_center().role("tab_list").accessibility_label("Board filter: 1 2 3, or [ and ]")
    .children(FILTERS.map(tab))
    .child(div().flex_1().min_w(0).pl(4).child(txt("n next urgent", S, UI.quiet).truncate()));
}

// `selected`: the row id the arrow keys are on (boardTargets), or null. `scroll`, when given, is the
// list's ScrollHandle, and `out.index` gets the selected row's child index so the caller can reveal it.
export function renderBoardPanel(full, board, office, now, selected = null, scroll = null, out = {}) {
  const filter = boardFilter(), model = filterModel(full, filter);
  const is = (id) => id === selected;
  let n = 0;
  out.index = null;
  const list = v_flex().id("board-list").flex_1().min_h(0).w_full().overflow_y_scroll().when(!!scroll, (e) => e.track_scroll(scroll)).bg(boardPaper(office.colors)).px(10).pb(12).gap(1)
    .role("list_box").accessibility_label("Board: up and down to move, n to the next urgent row, Return to open");
  // Every child goes through add, so the selected row's index among the list's children is known.
  const add = (el, id = null) => { if (id != null && id === selected) out.index = n; n++; list.child(el); };
  if (!office.ok) add(div().pt(8).child(txt(firstLine(office.error), B, UI.alertInk).truncate()));
  // A failed sync says which kind and when it tries again, over the last good data it kept.
  const st = syncStatus(board, now);
  if (st.alert) add(v_flex().pt(8)
    .child(txt(board.ok ? "partly updated" : st.label, H, UI.alertInk))
    .child(txt(firstLine(st.detail), B, UI.soft).truncate()));
  add(heading(filter === "prs" ? "Pull requests that need you" : "Needs you"));
  if (!model.needsYou.length) add(div().px(4).child(txt(filter === "prs" ? "No pull request needs you." : "Nothing needs you.", B, UI.soft)));
  model.needsYou.forEach((item, i) => add(itemRow(item, now, `needs-${i}`, is(`needs-${i}`)), `needs-${i}`));
  model.spaces.forEach((p, pi) => {
    add(spaceHeading(p));
    for (const r of p.notFound) add(div().px(4).child(txt(`not found: ${r}`, B, UI.alertInk).truncate()));
    p.inflight.forEach((item, i) => add(itemRow(item, now, `pr-${pi}-${i}`, is(`pr-${pi}-${i}`)), `pr-${pi}-${i}`));
    if (p.inflightMore > 0) add(moreRow(p.inflightMore, p.moreUrl, `pr-more-${pi}`, is(`pr-more-${pi}`)), `pr-more-${pi}`);
    p.issues.forEach((item, i) => add(itemRow(item, now, `issue-${pi}-${i}`, is(`issue-${pi}-${i}`)), `issue-${pi}-${i}`));
    if (p.issuesMore > 0) add(moreRow(p.issuesMore, p.issuesMoreUrl, `issue-more-${pi}`, is(`issue-more-${pi}`)), `issue-more-${pi}`);
    // Bot PRs last, quiet and indented: listed, never counted.
    if (p.bots.length) {
      add(div().px(4).pl(8).pt(2).child(txt(`bots · ${p.bots.length + p.botsMore}`, B, UI.quiet)));
      p.bots.forEach((item, i) => add(itemRow(item, now, `bot-${pi}-${i}`, is(`bot-${pi}-${i}`)), `bot-${pi}-${i}`));
      if (p.botsMore > 0) add(moreRow(p.botsMore, p.moreUrl, `bot-more-${pi}`, is(`bot-more-${pi}`), true), `bot-more-${pi}`);
    }
  });
  return v_flex().size_full().bg(boardPaper(office.colors)).child(filterTabs(full, filter)).child(list);
}

export function renderHeaderBoard(board, now, colors = {}, refreshHint = null) {
  const st = syncStatus(board, now);
  return h_flex().flex_1().min_w(0).gap(8).items_center()
    .child(div().flex_none().child(txt(st.label, B, st.alert && !board?.ok ? UI.alertInk : UI.ink).whitespace_nowrap()))
    .child(div().flex_1().min_w(0).when(!!st.detail, (e) => e.child(txt(firstLine(st.detail), B, UI.soft).truncate())))
    .child(h_flex().id("panel-refresh").flex_none().h(22).px(10).items_center().rounded(5).border(1).border_color(UI.edge)
      .bg(UI.paper).hover((e) => e.bg(UI.hover)).cursor_pointer().role("button").accessibility_label(withKey("Refresh the board", refreshHint))
      .on_mouse_down("left", stop).on_click(() => run(OFFICE_ACTIONS.refresh))
      .child(txt("Refresh", S, UI.ink, 500)));
}

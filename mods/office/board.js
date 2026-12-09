import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { run, shared, setShared } from "herdr";
import { txt, UI, TYPE, ART } from "./art.js";
import { boardSurface, isDark } from "./look.js";
import { KEYS, withKey, OFFICE_ACTIONS } from "./rules.js";
import { FILTERS, URGENT_REASONS, filterModel } from "./filters.js";
import { openOnAgent } from "./panel.js";
import { openGithub } from "./github.js";

// The board: the Office HUD dock, top right of the floor. There is no board pane any more; this card
// is the whole of it. It answers, in the product's order, who needs me (the fleet line, then the
// waiting agents and PRs), who is working, done or idle (the fleet line, each space's marks), and how
// much GitHub work is open per space (each space's tally, which opens to its PRs and issues).
// All / Needs you / PRs filter it (1 2 3, [ ]). The board key (cmd-shift-2) expands it and hands it
// the keyboard: up/down (k/j) walk its rows, n (shift-n) jumps to the next urgent one, Return opens,
// Escape gives the keys back to the room. Row ids are boardTargets' own (rules.js), so the room's
// keys and this card agree.

// BOARD_LEFT reserves the macOS window-button area at top left when the floor narrows.
export const BOARD_LEFT = 84, BOARD_W = 320, BOARD_COMPACT_W = 264;
export function floorHud(width, compact) {
  const narrow = width < 480;
  const top = narrow ? 42 : 12;
  const maxW = narrow ? Math.max(200, width - 24) : Math.max(200, width - BOARD_LEFT - 24);
  const boardWidth = Math.min(compact ? BOARD_COMPACT_W : BOARD_W, maxW);
  return { left: narrow ? 12 : BOARD_LEFT, top, boardWidth, queueWidth: boardWidth };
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
const mark = (status) => div().flex_none().w(8).flex().justify_center().child(dot(status));
// 12 px chevrons (art/icon-chevron-*.svg), tinted like text.
const chevron = (dir, c) => svg(`${ART}icon-chevron-${dir}.svg`).flex_none().size(12).text_color(c);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const CLEAR = "#00000000";
const MARKS_MAX = 4;   // status marks beside a space's name before "+N"
const INDENT = 26;     // a space's PRs and issues line up with its name: row padding, chevron, gap
const KEY_HINT = "↑↓ move · ⏎ open · n next urgent · esc";
const stop = (_e, cx) => cx.stop_propagation();
const quiet = (row) => !row.other && !row.needs && !row.inflight && !row.backlog && !row.dots.length;

// office.json's colors.board tints the card in the light appearance, lightened by boardSurface until
// its text is 4.5:1 on it; in the dark one the card is paper, so its text keeps its contrast.
export const boardPaper = (colors) => (isDark() ? UI.paper : boardSurface(colors?.board));

// The dock's tab (FILTERS), shared so the room's keys and the dock agree.
export const boardFilter = () => { const f = shared(KEYS.boardFilter); return FILTERS.some((x) => x.key === f) ? f : "all"; };
// A tab change drops the selection: row ids are positions, so the old id would land on another row.
export const setBoardFilter = (f) => {
  if (f === boardFilter()) return;
  setShared(KEYS.boardFilter, f);
  setShared(KEYS.boardSel, null);
};
export const boardShown = (model) => filterModel(model, boardFilter());

// A quiet text button: the dock's one button style (header toggle, footer action).
const ghost = (id, label, hint, onClick) => h_flex().id(id).flex_none().h(22).px(6).gap(4).items_center().rounded(5)
  .cursor_pointer().hover((e) => e.bg(UI.hover)).role("button")
  .accessibility_label(withKey(label, hint)).tooltip(hint ? `${label} (${hint.label})` : label)
  .on_mouse_down("left", stop).on_click(onClick);

function reasonTag(reason, muted) {
  const c = muted ? UI.quiet : URGENT_REASONS.has(reason) ? UI.alertInk : UI.info;
  return div().flex_none().px(5).py(1).rounded(4).border(1).border_color(c).child(txt(reason, S, c, 500).whitespace_nowrap());
}

// A row the keys can land on: outlined in ink when selected (the border is always there, clear when
// not, so selecting moves nothing).
const option = (id, sel, label) => h_flex().id(id).w_full().px(8).gap(8).items_center().rounded(6).cursor_pointer().border(1)
  .border_color(sel ? UI.ink : CLEAR).when(sel, (e) => e.bg(UI.hover)).hover((e) => e.bg(UI.hover))
  .role("list_box_option").aria_selected(sel).accessibility_label(label).on_mouse_down("left", stop);

export class WallBoard extends View {
  init(p) {
    this.p = p;
    this.expanded = null;
    this.openSpaces = new Set();
    this.lastExpand = p?.hudExpand ?? 0;
    this.scroll = ScrollHandle.new();
    this.revealed = null;
  }
  update(p) {
    if ((p?.hudExpand ?? 0) !== this.lastExpand) {
      this.lastExpand = p?.hudExpand ?? 0;
      this.expanded = true;
    }
    this.p = p;
  }

  // Name and agent count, and the collapse toggle.
  header(sign, count, showBody) {
    const label = showBody ? "Collapse the board" : "Expand the board";
    return h_flex().pl(12).pr(6).pt(8).pb(2).gap(6).items_center()
      .child(div().min_w(0).child(txt(sign, H, UI.ink, 600).truncate()))
      .child(div().flex_none().child(txt(plural(count, "agent", "agents"), S, UI.quiet)))
      .child(div().flex_1())
      .child(ghost("wall-board-toggle", label, this.p.boardHint, (_e, cx) => { this.expanded = !showBody; cx.notify(); })
        .w(22).justify_center().child(chevron(showBody ? "up" : "down", UI.soft)));
  }

  // The fleet in one line: who needs you first, in words, then working, done and idle by their marks.
  fleetLine(fleet) {
    const n = fleet?.blocked ?? 0;
    const lead = n
      ? h_flex().flex_none().gap(5).items_center().child(mark("blocked")).child(txt(`${n} ${n === 1 ? "needs" : "need"} you`, S, UI.alertInk, 600))
      : div().flex_none().child(txt("Nobody waiting", S, UI.soft));
    const rest = ["working", "done", "idle"].filter((s) => fleet?.[s]).map((s) =>
      h_flex().flex_none().gap(5).items_center().child(mark(s)).child(txt(`${fleet[s]} ${s}`, S, UI.soft)));
    return h_flex().id("fleet").px(12).pb(9).gap(12).items_center().overflow_hidden().child(lead).children(rest);
  }

  // All, Needs you, PRs: a segmented control, 1 2 3 or [ ] from the room.
  tabs(filter, counts) {
    const tab = (f) => {
      const sel = f.key === filter, n = counts?.[f.key];
      return h_flex().id(`dock-tab-${f.key}`).flex_1().h(22).px(6).gap(4).justify_center().items_center().rounded(5).border(1)
        .when(sel, (e) => e.bg(UI.paper).border_color(UI.edge))
        .when(!sel, (e) => e.border_color(CLEAR).hover((el) => el.bg(UI.segHover)))
        .cursor_pointer().role("tab").aria_selected(sel)
        .accessibility_label(`${f.label}${n != null ? `, ${n}` : ""} (${f.hotkey})`)
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => { setBoardFilter(f.key); cx.notify(); })
        .child(txt(f.label, S, sel ? UI.ink : UI.soft, sel ? 600 : 500).whitespace_nowrap())
        .when(n != null && n > 0, (e) => e.child(txt(String(n), S, f.key === "needs" ? UI.alertInk : UI.soft, 500)));
    };
    return div().px(8).pb(8).child(h_flex().w_full().p(2).gap(2).items_center().rounded(7).bg(UI.hover)
      .role("tab_list").accessibility_label("Board filter: 1 2 3, or [ and ]").children(FILTERS.map(tab)));
  }

  // A waiting agent: the blocked bar, space / tab, how long it has waited. Opens its terminal.
  agentRow(item, id, sel, demo) {
    const label = item.space ? `${item.space} / ${item.title}` : item.title;
    return option(id, sel, `${label}: needs you, ${item.age ?? ""}. Open it`).py(5)
      .on_click(() => !demo && openOnAgent(item.address))
      .child(mark("blocked"))
      .child(div().flex_1().min_w(0).child(txt(label, B, UI.ink, 500).truncate()))
      .when(!!item.age, (e) => e.child(div().flex_none().child(txt(item.age, S, UI.soft))));
  }

  // A PR or issue. `compact`: one line (label, title, tag), for the needs list; otherwise the label and
  // its age over the title. `muted`: a bot PR, all quiet. Opens on GitHub.
  itemRow(item, id, sel, demo, { compact = false, muted = false } = {}) {
    const label = `${(item.repo ?? "").split("/").pop()}#${item.number}`, title = item.title ?? "";
    const labelEl = txt(label, B, muted ? UI.quiet : UI.ink, muted ? 400 : 500).whitespace_nowrap();
    const titleEl = txt(title, S, muted ? UI.quiet : UI.soft).truncate();
    const row = option(id, sel, [label, title, item.reason, item.age].filter(Boolean).join(", ")).py(compact ? 5 : 4)
      .on_click(() => !demo && item.url && openGithub(item.url));
    return (compact
      ? row.child(div().w(8).flex_none()).child(div().flex_none().child(labelEl)).child(div().flex_1().min_w(0).child(titleEl))
      : row.child(v_flex().flex_1().min_w(0)
        .child(h_flex().gap(6).items_center().child(labelEl)
          .when(!!item.age, (e) => e.child(txt(item.age, S, UI.quiet).whitespace_nowrap())))
        .when(!!title, (e) => e.child(titleEl))))
      .when(!!item.reason, (e) => e.child(reasonTag(item.reason, muted)));
  }

  moreRow(n, url, id, sel, demo, muted = false) {
    return option(id, sel, `${n} more on GitHub`).py(4)
      .on_click(() => !demo && url && openGithub(url))
      .child(txt(`+${n} more on GitHub`, S, muted ? UI.quiet : UI.info, 500));
  }

  // A space's open work, lined up under its name: not-found repos, PRs, issues, then bot PRs apart
  // and quiet. Every row goes through `add`, so each is a direct child of the scrolling list.
  spaceDetail(sp, add, demo) {
    const pi = sp.pi, is = this.is, wrap = (el) => div().pl(INDENT - 8).child(el);
    for (const r of sp.notFound) add(wrap(div().px(8).py(2).child(txt(`not found: ${r}`, S, UI.alertInk).truncate())));
    sp.inflight.forEach((item, i) => add(wrap(this.itemRow(item, `pr-${pi}-${i}`, is(`pr-${pi}-${i}`), demo)), `pr-${pi}-${i}`));
    if (sp.inflightMore > 0) add(wrap(this.moreRow(sp.inflightMore, sp.moreUrl, `pr-more-${pi}`, is(`pr-more-${pi}`), demo)), `pr-more-${pi}`);
    sp.issues.forEach((item, i) => add(wrap(this.itemRow(item, `issue-${pi}-${i}`, is(`issue-${pi}-${i}`), demo)), `issue-${pi}-${i}`));
    if (sp.issuesMore > 0) add(wrap(this.moreRow(sp.issuesMore, sp.issuesMoreUrl, `issue-more-${pi}`, is(`issue-more-${pi}`), demo)), `issue-more-${pi}`);
    if (sp.bots.length) {
      add(wrap(div().px(8).pt(4).child(txt(plural(sp.bots.length + sp.botsMore, "bot PR", "bot PRs"), S, UI.quiet))));
      sp.bots.forEach((item, i) => add(wrap(this.itemRow(item, `bot-${pi}-${i}`, is(`bot-${pi}-${i}`), demo, { muted: true })), `bot-${pi}-${i}`));
      if (sp.botsMore > 0) add(wrap(this.moreRow(sp.botsMore, sp.moreUrl, `bot-more-${pi}`, is(`bot-more-${pi}`), demo, true)), `bot-more-${pi}`);
    }
    if (!sp.notFound.length && !sp.inflight.length && !sp.issues.length && !sp.bots.length && !sp.inflightMore && !sp.issuesMore)
      add(wrap(div().px(8).py(2).child(txt("No open PRs or issues", S, UI.quiet))));
  }

  // What's open in a space, in words; zeros say nothing. Needs-you is the one filled chip.
  tally(r) {
    const parts = [];
    if (r.needs) parts.push(div().flex_none().px(6).rounded(8).bg(UI.alert).child(txt(String(r.needs), S, UI.cream, 600)));
    if (r.inflight) parts.push(txt(plural(r.inflight, "PR", "PRs"), S, UI.soft).whitespace_nowrap());
    if (r.backlog) parts.push(txt(plural(r.backlog, "issue", "issues"), S, UI.soft).whitespace_nowrap());
    return h_flex().flex_none().gap(8).items_center().children(parts);
  }

  marks(dots) {
    if (!dots?.length) return null;
    return h_flex().flex_none().gap(3).items_center().children(dots.slice(0, MARKS_MAX).map((d) => dot(d.status)))
      .when(dots.length > MARKS_MAX, (e) => e.child(txt(`+${dots.length - MARKS_MAX}`, S, UI.soft)));
  }

  // A space's row: chevron when it opens, name with its agents' marks, then its tally.
  spaceRow(r, si, { canExpand, isOpen, onToggle }) {
    const marks = this.marks(r.dots);
    return h_flex().id(`dock-space-${si}`).h(26).px(8).gap(6).items_center().rounded(6)
      .when(canExpand && !!onToggle, (e) => e.cursor_pointer().hover((el) => el.bg(UI.hover))
        .role("button").accessibility_label(`${r.name}: ${isOpen ? "hide" : "show"} its PRs and issues`)
        .on_mouse_down("left", stop).on_click(onToggle))
      .child(div().flex_none().w(12).when(canExpand && !!onToggle, (e) => e.child(chevron(isOpen ? "down" : "right", UI.quiet))))
      .child(div().flex_initial().min_w(0).child(txt(r.short ?? r.name, B, r.dim ? UI.quiet : UI.ink, r.dim ? 400 : 500).truncate()))
      .when(!!marks, (e) => e.child(marks.ml(2)))
      .child(div().flex_1())
      .when(!r.other, (e) => e.child(this.tally(r)));
  }

  // The needs-you rows, ids needs-0.. in the dock's order (rules.js needsRows).
  needsRows(needs, add, demo, compactPrs = true) {
    needs.forEach((item, i) => {
      const id = `needs-${i}`;
      add(item.kind === "agent" ? this.agentRow(item, id, this.is(id), demo) : this.itemRow(item, id, this.is(id), demo, { compact: compactPrs }), id);
    });
  }

  // All: needs you, then every space, each opening in place (the keys open the one they land in).
  allTab(add, { needs, rows, spaces, demo }) {
    if (needs.length) { this.needsRows(needs, add, demo); add(div().my(4).h(1).bg(UI.edge)); }
    const byName = new Map(spaces.map((s) => [s.name, s]));
    const active = rows.filter((x) => !quiet(x)), still = rows.filter(quiet);
    if (!active.length && !still.length) { add(div().px(8).py(4).child(txt("No spaces yet", S, UI.quiet))); return; }
    active.forEach((r, si) => {
      const sp = !r.other ? byName.get(r.name) : null;
      const canExpand = !!sp;
      const holdsSel = !!sp && this.p.selected != null && new RegExp(`^(pr|issue|bot)(-more)?-${sp.pi}(-|$)`).test(this.p.selected);
      const isOpen = canExpand && (this.openSpaces.has(r.name) || holdsSel);
      add(this.spaceRow(r, si, { canExpand, isOpen, onToggle: (_e, cx) => {
        if (this.openSpaces.has(r.name)) this.openSpaces.delete(r.name); else this.openSpaces.add(r.name);
        cx.notify();
      } }));
      if (isOpen) this.spaceDetail(sp, add, demo);
    });
    if (still.length) add(div().pl(INDENT).pr(8).pt(2).pb(2).child(txt(`Quiet: ${still.map((x) => x.short).join(", ")}`, S, UI.quiet).truncate()));
  }

  // Needs you: just those rows.
  needsTab(add, { needs, demo }) {
    if (!needs.length) { add(h_flex().px(8).py(6).child(txt("Nothing needs you", S, UI.soft))); return; }
    this.needsRows(needs, add, demo);
  }

  // PRs: the PRs that need you, then each space with PRs, open.
  prsTab(add, { needs, spaces, demo }) {
    if (!needs.length && !spaces.length) { add(h_flex().px(8).py(6).child(txt("No open pull requests", S, UI.soft))); return; }
    if (needs.length) { this.needsRows(needs, add, demo); add(div().my(4).h(1).bg(UI.edge)); }
    spaces.forEach((sp, si) => {
      add(this.spaceRow({ name: sp.name, short: sp.name, dots: [], needs: sp.needs, inflight: sp.inflightCount, backlog: 0 }, si, { canExpand: false }));
      this.spaceDetail(sp, add, demo);
    });
  }

  footer(label, error, demo, refreshHint, keys) {
    const left = error ?? (keys ? KEY_HINT : label);
    return h_flex().pl(12).pr(6).py(5).gap(2).items_center().border_t(1).border_color(UI.edge)
      .child(div().flex_1().min_w(0).child(txt(left, S, error ? UI.alertInk : keys ? UI.soft : UI.quiet).truncate()))
      .child(ghost("wall-board-refresh", "Refresh GitHub data", refreshHint, () => !demo && run(OFFICE_ACTIONS.refresh))
        .child(txt("Refresh", S, UI.soft, 500)));
  }

  render() {
    const { sign, count, fleet = null, rows = [], label, syncAlert = null, officeError = null, error, compact, demo, width,
      height = 720, needs = [], spaces = [], counts = null, selected = null, keys = false, refreshHint = null, colors = {} } = this.p;
    const filter = boardFilter();
    const hud = floorHud(width, compact);
    const showBody = this.expanded ?? !compact;
    const paper = boardPaper(colors);
    this.is = (id) => id === selected;
    const card = v_flex().id("wall-board").absolute().right(12).top(hud.top).w(hud.boardWidth).gap(0)
      .bg(paper).rounded(10).border(1).border_color(fleet?.blocked ? UI.alert : keys ? UI.ink : UI.edge)
      .on_mouse_down("left", stop)
      .child(this.header(sign, count, showBody))
      .child(this.fleetLine(fleet));
    if (!showBody) {
      const waiting = needs.filter((x) => x.kind === "agent");
      if (!waiting.length) return card;
      const list = v_flex().id("needs-you").px(4).py(4).gap(1);
      this.needsRows(waiting, (el) => list.child(el), demo);
      return card.child(div().h(1).bg(UI.edge)).child(list);
    }
    // Every row is a direct child of the list, so the selected one's index can be revealed.
    const list = v_flex().id("wall-board-body").max_h(Math.max(200, height - hud.top - 150)).overflow_y_scroll().track_scroll(this.scroll)
      .px(4).py(4).gap(1).role("list_box").accessibility_label("Board: up and down to move, n to the next urgent row, Return to open");
    let n = 0, selIndex = null;
    const add = (el, id = null) => { if (id != null && id === selected) selIndex = n; n++; list.child(el); };
    const data = { needs, rows, spaces, demo };
    if (filter === "needs") this.needsTab(add, data);
    else if (filter === "prs") this.prsTab(add, data);
    else this.allTab(add, data);
    // Reveal the keyboard's row once per move (scroll requests are consumed after layout).
    if (selected !== this.revealed) { this.revealed = selected; if (selIndex != null) this.scroll.scroll_to_item(selIndex); }
    return card
      .child(this.tabs(filter, counts))
      .when(!!officeError, (e) => e.child(div().px(12).py(6).border_t(1).border_color(UI.edge).child(txt(officeError, S, UI.alertInk).truncate())))
      .when(!!syncAlert, (e) => e.child(v_flex().px(12).py(6).gap(1).border_t(1).border_color(UI.edge)
        .child(txt(syncAlert.title, S, UI.alertInk, 600))
        .when(!!syncAlert.detail, (el) => el.child(txt(syncAlert.detail, S, UI.soft).truncate()))))
      .child(div().h(1).bg(UI.edge))
      .child(list)
      .child(this.footer(label, error, demo, refreshHint, keys));
  }
}

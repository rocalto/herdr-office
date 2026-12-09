import { div } from "gpui-kit";
import { txt, UI, TYPE, pressable } from "./art.js";

// The Quota Card (issue #30): a paper card over the room with the full readout for each model group,
// from usage.js quotaCard. A click on the 3D Whiteboard or the quota key opens and closes it; Escape
// closes it too while the room has the keyboard (main.js onKey, closesCard). Every text is a TEXT_PAIRS role on paper (look.js), at least 4.5:1 in both
// appearances, and nothing in it moves: no loops, whatever the motion setting.

export const QUOTA_CARD_W = 420;
// The bars are block characters, which Geist draws badly: they are set in Geist Mono, which ships
// with Herdr beside it, so every cell is the same width.
const MONO = "Geist Mono";

// Whether a key closes the open card.
export const closesCard = (e) => e?.key === "escape" && !e.modifiers?.platform && !e.modifiers?.control && !e.modifiers?.alt;

const col = () => div().flex().flex_col();
const row = () => div().flex().flex_row().items_center();

function group(g) {
  return col().id(`quota-${g.id}`).gap(2).pt(8).border_t(1).border_color(UI.edge)
    .role("group").accessibility_label(`${g.title}. ${g.models ? `Models: ${g.models}. ` : ""}${g.lines.map((l) => `${l.name} ${l.bar}, ${l.status}`).join(". ")}`)
    .child(txt(g.title, TYPE.body, UI.ink, 600))
    .when(!!g.models, (e) => e.child(txt(g.models, TYPE.small, UI.quiet)))
    .children(g.lines.map((l) => col().pt(5)
      .child(row().gap(8)
        .child(div().flex_none().w(76).child(txt(l.name, TYPE.small, UI.soft, 500)))
        .child(txt(l.bar, TYPE.body, UI.ink).font_family(MONO)))
      .child(div().pl(84).child(txt(l.status, TYPE.small, UI.soft)))));
}

// card: quotaCard(snapshot); width: the room's width; hint: the quota key ({ label, spoken }) or null;
// focus: the Close button's handle (quotaFocus), or null. Tab reaches Close, and Return or Space presses it (#37).
// Docked flush at bottom left (12 px inset, matching the top-right dock), clear of the back wall and plaques.
export function renderQuotaCard({ card, width, onClose, hint = null, focus = null }) {
  const w = Math.max(220, Math.min(QUOTA_CARD_W, width - 24));
  const button = div().id("quota-card-close").flex_none().px(8).py(2).rounded(6).cursor_pointer().bg(UI.paper)
    .border(1).border_color(UI.edge).hover((e) => e.bg(UI.hover)).role("button")
    .accessibility_label(`Close model quota (Escape${hint ? ` or ${hint.spoken}` : ""})`)
    .when(!!focus, (e) => e.track_focus(focus))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .child(txt(hint ? `Close  ${hint.label}` : "Close", TYPE.small, UI.ink, 500));
  const close = pressable(button, (_e, cx) => { cx.stop_propagation(); onClose(cx); });
  return col().id("quota-card").absolute().left(12).bottom(12).w(w).px(12).py(10).gap(6).rounded(10)
    .bg(UI.paper).border(1).border_color(UI.edge).role("dialog").accessibility_label("Model quota")
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .child(row().gap(8).pb(2)
      .child(div().flex_1().child(txt("Model quota", TYPE.head, UI.ink, 600)))
      .child(close))
    .when(!!card.empty, (e) => e.child(txt(card.empty, TYPE.body, UI.soft)))
    .when(!!card.note, (e) => e.child(txt(card.note, TYPE.small, UI.soft)))
    .children(card.groups.map(group));
}

// The click target over the 3D Whiteboard (box: scene.js whiteboardHitBox, in the room's pixels): a click
// opens the card or closes it. A button for screen readers too, named with the key that does the same,
// and a tab stop that Return or Space presses (#37). focus: its handle (quotaFocus), or null.
export function whiteboardButton({ box, open, hint = null, onToggle, focus = null }) {
  const label = `Model quota on the whiteboard: ${open ? "close" : "open"} the details`;
  const target = div().id("quota-board").absolute().left(box.left).top(box.top).w(box.width).h(box.height).cursor_pointer()
    .role("button").accessibility_label(hint ? `${label} (${hint.spoken})` : label)
    .when(!!focus, (e) => e.track_focus(focus))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation());
  return pressable(target, (_e, cx) => onToggle(cx));
}

// The room's keyboard reaches past its root: the Whiteboard target and the card's Close button each
// track a handle of their own, and the room still holds the keyboard while Tab is on either (so
// main.js watchPanel does not read it as lost). room: the root's handle; make: cx.focus_handle.
// Closing the card unmounts Close, so if Close had the keyboard it goes back to the room.
export function quotaFocus(room, make) {
  const board = make(), close = make();
  return {
    board, close,
    holds: () => room.is_focused() || board.is_focused() || close.is_focused(),
    cardClosed() { if (close.is_focused()) room.focus(); },
  };
}

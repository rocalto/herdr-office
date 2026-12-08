import { div } from "gpui-kit";
import { UI } from "./look.js";
import { seedOf, seeded, oneOf } from "./seeded.js";

// The office's type, people and zone palettes. The room itself is drawn in scene.js as GPUI paths.
// Interface text is Geist, which ships with Herdr. ART holds the HUD's one icon (icon-close.svg).
export const FONT = "Geist";
export const ART = "mods/office/art/";

// The interface's colours by role, for Herdr's light and dark appearances: see look.js.
export { UI };
// Type sizes: 12 is the smallest the interface sets.
export const TYPE = { small: 12, body: 13, head: 15 };

// A control Tab reaches, where Return or Space does what a click does (keyboard parity). A plain div
// gets no keyboard activation from GPUI, so the key handler does it, and stops the key there.
export const pressable = (el, on) => el.tab_index(0)
  .on_key_down((e, cx) => { if (e.keystroke === "enter" || e.keystroke === "space") { on(e, cx); cx.stop_propagation(); } })
  .on_click(on);

export const txt = (s, size = TYPE.body, c = UI.ink, weight = 400) => {
  const el = div().font_family(FONT).text_size(size).line_height(`${Math.round(size * 1.35)}px`).text_color(c).child(s);
  return weight >= 600 ? el.font_semibold() : weight >= 500 ? el.font_medium() : el;
};

// ---- people -----------------------------------------------------------------------------------

export const HAIR = ["#3b271a", "#b9803c", "#17161a", "#7a361c", "#e2c46e", "#56565f", "#cfcfcf", "#5c2a8a"];
export const SKIN = ["#f3cfae", "#e2ae86", "#c48960", "#98633f", "#6c432a", "#f6dac4"];
export const SHIRT = ["#3f6fb5", "#b8473f", "#4c9a6a", "#cf8a2e", "#7b5aa6", "#2f8f96", "#d4688a", "#6f7f34"];
export const HAIR_STYLES = ["short", "long", "bun", "bald", "curly"];
const LEGS = ["#3d4454", "#2b2f3a", "#4a4036", "#5b6270", "#25303f"];
// An agent's kind dresses its worker: Claude in clay, Codex in graphite, and so on.
const KIND = [["claude", "#d97757"], ["codex", "#3a414d"], ["gemini", "#4a7fd6"], ["opencode", "#7b5aa6"], ["pi", "#e08ab0"], ["grok", "#55555f"], ["hermes", "#cf8a2e"], ["cursor", "#2f8f96"], ["copilot", "#2c3139"]];

// The shirt an agent's kind wears, read from its app and program names; null for a kind with none.
function kindShirt(a) {
  const words = [a.app, a.program?.name].filter(Boolean).join(" ").toLowerCase();
  for (const [kind, shirt] of KIND) if (words.includes(kind)) return shirt;
  return null;
}

// A worker's look. It is drawn from a stream seeded by their address, always in the same order, so
// the same agent looks the same on every render and in every copy of the office.
export function look(a) {
  const random = seeded(seedOf(a.address)), from = (items) => oneOf(random, items);
  const skin = from(SKIN), hair = from(HAIR), style = from(HAIR_STYLES), legs = from(LEGS), spare = from(SHIRT);
  return { skin, hair, style, legs, shirt: kindShirt(a) ?? spare, bob: 320 + Math.floor(random() * 260) };
}

// ---- the office ---------------------------------------------------------------------------------

// Carpet colours for the spaces, muted so the workers and screens read on them.
export const ZONES = ["#7d93ad", "#93a57f", "#b88a7a", "#9a8db0", "#7aa3a0", "#b7a072", "#8c9aa6", "#a88a9c"];
export const CATS = ["#d98a3d", "#60606a", "#2b2a2c", "#efe9dc", "#9c6b47"];
// What sits on each desk (scene.js workstation): fixed per desk for as long as this office runs (`seed` is the room's own).
const DESK_THINGS = ["desk-mug", "desk-mug", "desk-papers", "desk-papers", "desk-plant", "desk-lamp", "desk-photo"];
export function deskLook(i, seed) {
  const random = seeded(seedOf(`${seed}/desk/${i}`));
  return { thing: oneOf(random, DESK_THINGS), tower: random() < 0.7 };
}

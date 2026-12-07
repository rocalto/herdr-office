// The Classic room's light for dusk and night, and which sprites take it as a file. Pure and free of
// Herdr: art/build.mjs uses it in Node to write the lit sprite copies, and art.js and main.js to light
// the colours the room fills in at draw time.
import { mixOklab } from "./look.js";

// The Classic view lights its room for dusk and night with the same mixOklab as the 3D view: every
// colour it draws is pulled toward the mood's tint, so hues hold their colour where a translucent
// overlay blended in sRGB greyed them. The tints and strengths are the ones the old overlays used
// (#f2a65a14 at dusk, #0c143044 at night), so the room is as dark as it was.
export const ROOM_LIGHT = { dusk: ["#f2a65a", 0x14 / 255], night: ["#0c1430", 0x44 / 255] };
export function shadeRoom(hex, mood) {
  const light = ROOM_LIGHT[mood];
  return light ? mixOklab(hex, ...light) : hex;
}
// A sprite's SVG text with every #rgb and #rrggbb lit for the mood (url(#id) references are left alone).
export function shadeSvg(text, mood) {
  return text.replace(/#([0-9a-f]{6}|[0-9a-f]{3})(?![0-9a-z_-])/gi, (m, h) =>
    shadeRoom("#" + (h.length === 3 ? [...h].map((c) => c + c).join("") : h).toLowerCase(), mood));
}
// Mask sprites are one flat shape that svg() fills with a colour (art.js tint), so the room lights that
// colour instead of the file: the carpet and the cat's coat, a worker's skin, hair, shirt and legs, and
// the HUD icons, which are not in the room at all.
export const isMaskSprite = (name) => /-(mask|legs|shirt|skin)$|-hair-|^icon-/.test(name);

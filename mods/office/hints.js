import { keys, window as appWindow } from "herdr";
import { officeHints } from "./rules.js";

// The office's key hints for this platform, read from the person's keys.json. The Bar and the room
// render many times a second and keys change rarely, so the reading is kept for a couple of seconds.
const KEEP_MS = 2_000;
let kept = null, keptAt = 0;
export function hints() {
  const now = Date.now();
  if (!kept || now - keptAt > KEEP_MS) {
    let bound = [];
    try { bound = keys() ?? []; } catch {}
    kept = officeHints(appWindow()?.platform, bound);
    keptAt = now;
  }
  return kept;
}

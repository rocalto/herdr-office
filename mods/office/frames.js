// The office's frame timer, run only while something on screen moves.

// How often the 3D office draws a walker or the cat between corners.
export const FRAME_MS = 42;
//
// `step(cx)` draws one frame and says whether another is wanted. The clock calls it every `ms`
// once woken and cancels its timer on the first step that answers false, so an idle office has no
// timer firing at all. `wake()` is cheap and safe to call from anywhere: while running it does
// nothing; stopped, it starts the timer again.
export function frameClock(timer, ms, step) {
  let task = null;
  return {
    wake() {
      if (task) return;
      task = timer.every(ms, (cx) => {
        if (step(cx)) return;
        task?.cancel();
        task = null;
      });
    },
    get running() { return task != null; },
  };
}

// Whether the office wants another frame from the timer. `movers` are the walkers' trips and the
// cat: each { path, i, startedAt } (iso.js walkPosition), mid-leg until a frame (`slack`) after its
// leg's ms is up, so the last step lands. A scene not drawn yet always wants one. Under reduced
// motion or in a hidden window the 3D scene holds still. The classic view only wants one while
// 3D pieces it left behind (`leftover`) are still to be released.
// A camera easing to a Fit, a desk or a plaque (`easing`: camera.js, not yet at its target) wants
// frames too; moving it to a new target wakes the clock (main.js moveCamera, through updatePerspective).
export function sceneBusy({ mode, leftover, displayed, visible, calm, movers, easing = false }, now, slack = FRAME_MS) {
  if (mode !== "3d") return leftover > 0;
  if (!displayed) return true;
  if (calm || !visible) return false;
  return easing || movers.some((m) => m.path?.[m.i] != null && m.startedAt != null && now - m.startedAt <= m.path[m.i].ms + slack);
}

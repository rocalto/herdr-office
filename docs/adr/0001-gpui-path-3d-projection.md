# The 3D View projects in plain JavaScript and paints with GPUI paths

A Herdr mod is drawn by GPUI: there is no browser, DOM, CSS or WebGL to draw into. So the 3D View does its own perspective in plain JavaScript (`camera.js` projects each room point to screen and depth) and paints the room's faces back to front as native GPUI paths (`scene.js`). It is the only native route the host offers, and it keeps the camera math pure and testable under `node --test`.

## Considered Options

- **WebGL, or a JS 3D library such as three.js**: Herdr gives a mod no GL context and no canvas, so neither can run.
- **The DOM with CSS 3D transforms**: there is no DOM. `gpui-kit`'s `div()` builder looks like CSS boxes but has no 3D transforms or `perspective`.
- **Prerendered sprites for a fixed set of angles**, like the isometric view the office first had: they would rule out free orbit and zoom, and multiply the art for every pose and angle.

## Consequences

- Depth is per face, not per pixel (the painter's algorithm), so intersecting or coplanar faces can sort wrongly. A face can sort by a chosen anchor point or with a small bias instead of its own centre, and `depthSort` ties coplanar faces stably so they don't swap places between frames.
- Every face is projected on the CPU each frame it changes. Static faces (floor, walls, lounge) keep their projection per camera, room, light and clock, so a walker's step doesn't reproject the room.
- Each face is shaded in JavaScript from a fixed light and the room's Mood; there are no shaders.
- `iso.js`'s `createDepthBatcher` merges neighbouring faces of one colour into one path to keep the path count down.
- The 3D View is now the only view: the sprite-drawn Classic View was removed, with its generated art.
- The building round the office (`world.js`) is drawn as two pieces, one under the office and one over it, split by which side of the office's walls the eye is on, so the painter's order holds without sorting it against the room's pieces.

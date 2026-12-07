# Office rules, the floor plan and the camera live in pure modules

Herdr's runtime modules (`herdr`, `gpui-kit`, `gpui-base`) exist only inside Herdr, so Node can't load a file that imports them. We keep every decision the office makes, from where an Agent sits and what the Wall Board counts to the floor plan and the 3D camera, in `rules.js`, `iso.js` and `camera.js`, and in the smaller modules split out beside them (`sync.js`, `filters.js`, `usage.js`, `lastgood.js`, `plaques.js`, `frames.js`, `look.js`, `roomlight.js`, `cmdline.js`, `officefile.js`): they import nothing from Herdr (look.js also holds the live UI palette that `applyLook` swaps), take and return plain data, and are tested with `node --test`. `main.js`, `board.js`, `panel.js`, `scene.js`, `art.js`, `settings.js` and `quotacard.js` are a thin shell that reads Herdr's state, calls those modules and draws the result.

## Considered Options

- **Logic next to the views that use it**: reads naturally, but then a rule can only be checked by running Herdr and looking at the room.
- **Testing through a mock of Herdr's modules**: we would have to keep a fake GPUI and a fake Herdr API in step with the real ones, and the tests would check the fake.

## Consequences

- A rule that needs Herdr state gets it as an argument (spaces, panes, terminals, times, `now`); it never calls Herdr itself. Pure modules never read the clock or the network. A pure module may hold state when it says so: `createDepthBatcher` keeps its grid between frames.
- New behaviour goes into a pure module first, with a test, and the shell only wires it up. A change that can only be seen in the shell (layout, colour, motion) is checked by eye in Herdr.
- Some rules are written and tested ahead of the shell: Urgency ranking (`rankNeedsYou`), Stalled detection (`detectStalledAgents`) and Sub-agent Rollups were in `rules.js` before anything drew them. The shell now uses all three (#34): the Needs-You Card orders by Urgency, a name tag says Stalled, and a parent's tag shows its Rollup.
- `rules.js` is large because it collects every rule. Split it by area when it grows unwieldy, but keep every piece free of Herdr imports: a piece may import another pure module, as `rules.js` takes its age wording from `lastgood.js` and its command-line parser from `cmdline.js`, and `roomlight.js` its colour mix from `look.js`.

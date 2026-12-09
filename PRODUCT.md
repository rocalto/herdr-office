# Product

## Platform

web

(Not a web page: a Herdr.app mod drawn with GPUI through `gpui-kit`'s div builder. Styling maps closely to CSS boxes, but there is no DOM, no CSS file and no browser; the web detector does not apply.)

## Users

Someone running many coding agents at once in Herdr.app, with the office open beside the focused agent's terminal all day. Other Herdr users and whole teams use it too, so names and colours come from `office.json` and the zones from Herdr spaces, not from code.

## Product Purpose

The office is the left side of the Herdr window: every agent is a worker at a desk, grouped by space, so the state of a whole fleet of agents reads at a glance. A wall board shows each space's open PRs and issues from GitHub. A panel on the right shows the focused agent with its whole tab (splits and shells included), or the full board.

Success: a glance answers, in this order of urgency, who needs me (blocked agents), who is working, idle or done (by space), and how much GitHub work is open per space. It is also meant to be pleasant company beside the terminal, not only a status screen.

## Positioning

Agents are people in a room. The office metaphor (desks, workers, a wall board, a door, the comings and goings) is the office's idea and stays; how the room is drawn is open.

## Operating Context

- Lives in Herdr.app beside a terminal for hours; light changes with the time of day.
- Keyboard-first workflow: cmd-shift-o (ctrl-shift-h on Linux and Windows) toggles the panel, cmd-shift-g (ctrl-shift-g) opens the board; jumps to an agent open its terminal.
- Clicking a desk opens that agent's terminal; clicking an empty desk starts an agent in that space's folder.
- GitHub data comes through the `gh` CLI, refreshed every few minutes; offline keeps the last good data.

## Capabilities and Constraints

- Layout: floor (the room) and a 28 px rail on the left column; a resizable right panel (360–1000 px) with a 30 px header and the Agent view (the agent's whole tab or a sub-agent's terminal). The Board lives in the floor's top-right HUD dock. The repository is laid out like `~/.config/herdr-app` (Herdr's gallery shape): the mod in `mods/office/`, the layout JSON and SVG preview in `layouts/`, the terminal themes in `themes/`, the keys in `keys.json` and `keys.macos.json`. The layout and keys must stay in step with `~/.config/herdr-app`.
- Agent statuses: working, blocked (shown as "needs you"), done, idle. Agent kinds (claude, codex, gemini, …) are distinguishable.
- Board per space: needs-you, in-flight and backlog counts, bot PRs listed apart.
- Rules live in `mods/office/rules.js` (the board sync's in `sync.js`, its tabs' in `filters.js`) as pure tested functions (`node --test`); rendering is in `main.js`, `art.js`, `board.js`, `scene.js` (the room and the building round it, planned in `world.js`), `settings.js` and `quotacard.js`. The demo (`props.demo`, for previews and screenshots) lives in `demo.js` and shows a made-up company, Bramble & Co., never real projects.
- A reduced-motion ("calm") mode keeps every state's look and drops the loops.
- Settings > Look has the layout's own options: Room light (time of day or daylight), Motion, Bottom bar and Pane gaps. The office follows Herdr's light or dark appearance.
- Interface text is Geist, which ships with Herdr. The room is drawn as GPUI paths, in 3D.

## Brand Commitments

- The company name and sign text come from the mod's `office.json`, made from `office.example.json` (the made-up Bramble & Co.) on first run; the zones are the Herdr spaces.
- The office metaphor is binding: agents remain workers at desks in a room.

## Evidence on Hand

- Herdr spaces as zones, with repos found from git and GitHub topics.
- No logo or brand assets beyond the sign text.

## Product Principles

1. Needs-you outranks everything: the one state that asks for action is the most legible thing on screen.
2. A glance, not a read: status by space must be clear from across the desk, without hovering.
3. Company, not a dashboard: the room may be alive and warm, but never at the cost of reading the terminal beside it.
4. Keyboard parity: anything the mouse can do in the office, a key can too.
5. Configurable, not hard-coded: names and colours come from the mod's `office.json`, zones from Herdr spaces.

## Accessibility & Inclusion

Text at least 4.5:1 on what it sits on; status never by colour alone; a reduced-motion path for every loop.

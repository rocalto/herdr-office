# <img src="layouts/office.svg" width="102" height="64" alt="" align="middle"> Office

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/office-loop.png">
  <source type="image/webp" srcset="docs/office-loop.webp">
  <img src="docs/office-loop.png" alt="The office in 3D: a worker stops and turns to you under a red badge, another walks to the cooler, and a click on the asking worker's desk opens their terminal in the panel on the right">
</picture>

A layout and mod for [Herdr](https://herdr.dev) that turns your coding agents into an office. Orbit the room in 3D, zoom in on a desk, or click a space plaque to inspect its zone. The office sits on the 12th floor of a building that carries on all round it: a corridor and lift core, other teams' rooms and open floor, an atrium down through the storeys below, and a city skyline fading into haze, so the office always has the light and the eye. It shows who needs you, who is working, and how much work is open on GitHub. The loop is also an [MP4](docs/office-loop.mp4) and a [still](docs/office-loop.png).

- **Workers show their state.** A working agent types in bursts at a screen of scrolling code, stopping now and then to think. One that needs you waves under a red badge, and its screen turns red. A finished one leans back beside a green check. Idle workers look round, check their phones, stretch and get up for the cooler, the coffee, a window or a chat; left idle for a few minutes they doze off at the desk, Zs rising. Zoom in on a space or a desk to see them move; from the overview they hold still, which keeps the room light on CPU. The office cat wanders between the desks.
- **Who needs you comes first.** The card top left lists every agent waiting on you, most urgent first: the longest wait leads, unless another agent's space has pull requests with failing checks or conflicts (or ready to merge) that answering it would likely clear. Click a row to open its terminal.
- **Stalled agents and sub-agents show on the tag.** A working agent that has reported nothing new for 15 minutes reads "stalled" on its name tag, in bold; it still counts as working, not as needing you. Each sub-agent has a desk of its own, beside its parent's, and the parent's tag also counts them ("+3 · 1 needs you").
- **Your spaces, live from GitHub.** The card top right shows each space's open pull requests and issues, and what needs your attention.
- **A desk is a door.** Click a worker to open their terminal beside the room. Click an empty desk to start a new agent in that space's folder.
- **A panel on the right** shows the focused agent with its whole tab, splits and shells included, or the full board.
- **Model quota on the wall.** The Whiteboard on the back wall shows how much of each model group's quota is left. Click it, or press cmd-shift-m, for the Quota Card: every group's Weekly and Five-Hour bars, and when each refreshes.

<p>
  <img src="docs/office-panel.webp" width="49%" alt="The panel open on the right beside the room: the asking worker's terminal, a made-up agent session waiting on a yes or no to run its tests">
  <img src="docs/office-quota.webp" width="49%" alt="The Quota Card open over the room's bottom left corner: Large, Medium and Small model groups, each with Weekly and Five-Hour bars and when they refresh">
</p>

## Install

### With your agent

Paste this into the coding agent you use with Herdr:

```text
Read ~/.config/herdr-app/AGENTS.md, then add this layout: herdr.dev/layouts/rocalto/herdr-office
```

Your agent reads the files first, installs the layout next to yours and switches to it. Your own layout stays as it is.

### By hand

This repository is laid out like `~/.config/herdr-app`, so each file has a matching place there.

1. Copy the `mods/office` folder to `~/.config/herdr-app/mods/office`.
2. Copy `layouts/office.json` and `layouts/office.svg` into `~/.config/herdr-app/layouts/`, and `themes/office.json` and `themes/office-light.json` into `~/.config/herdr-app/themes/`.
3. Add the `"layout:office"` section to `~/.config/herdr-app/keys.json`: from `keys.macos.json` on macOS, or from `keys.json` on Linux and Windows.
4. Switch to the layout:

   ```sh
   herdr-app do layout.switch --name office
   ```

The Wall Board reads GitHub through the [`gh` CLI](https://cli.github.com), so install it and run `gh auth login` once.

## Make it yours

**Each Herdr space gets a zone.** Make a space per project or stream of work, and name it. It gets a carpet zone in the room and a row on the Wall Board, in the same order as in Herdr. It can hold as many repos as you like.

**Make and manage spaces from the office.** Click **+ Space** in the bottom bar or on the floor past the last zone, or press cmd-n (ctrl-shift-n on Linux and Windows). Pick the space's folder: the office makes the space with an agent at a desk, and Herdr asks for its name, starting from the folder's. The **⋯** beside a zone's plaque (or a right-click on the plaque) opens Herdr's menu for that space: Rename, and Close, which asks before it closes anything.

The office finds a space's repos on its own:

- **From git.** It reads the git remote of the space's folder and of every terminal in it. Open a clone of `acme/storefront-api` in the Storefront space, and that repo's pull requests and issues show under Storefront.
- **From GitHub topics.** A named space also picks up every repo tagged with its name as a topic, with no clone open. The topic is the name in lowercase with hyphens, so a space named "Storefront Web" matches the topic `storefront-web`. Tag a repo with `gh repo edit acme/docs --add-topic storefront-web`, then press cmd-shift-r (ctrl-shift-r on Linux and Windows).

The rest lives in one file, `office.json`, in the mod's folder. It is yours: git ignores it, and the repository ships `office.example.json` beside it instead, for a made-up company, Bramble & Co. The first time the office starts without an `office.json`, it copies the example there, so a new install runs straight away under that name, and it never replaces an `office.json` that is already there. Change it from the office: press cmd-shift-, (ctrl-shift-s on Linux and Windows) or click **Settings** in the bottom bar. The dialog covers every key below, flags a wrong value in red before it saves, and suggests owners from the repos your open agents are in. You can still edit the file by hand. Saving it either way reloads the office straight away.

```json
{
  "name": "Acme Inc.",
  "refreshMinutes": 5,
  "owners": ["acme"]
}
```

| Key | What it sets |
|---|---|
| `name` | Your company or team, shown on the Wall Board. |
| `sign` | The plaque over the room. Default: the name in capitals. |
| `owners` | GitHub users or organisations whose repos the topic search covers. A space's search also covers the owners of the repos already in that space, so you only need this for an owner with no clone open there. |
| `refreshMinutes` | How often the Wall Board asks GitHub for fresh numbers (at least 1, default 5). |
| `motion` | `"full"` (default) or `"reduced"`. Reduced keeps everyone at their desk, the cat still and nothing blinking or bouncing, and still shows every state. The Motion option in Settings does the same; either one set to reduced wins. |
| `usage` | Where the Whiteboard on the 3D back wall reads model quota. `"command"` is a program and its arguments as a list, for example `["my-quota", "--json"]`, that prints usage JSON. `"file"` is a usage JSON file instead (`~/` is your home folder). `refreshMinutes` sets how often it is read (at least 1, default 5) and `timeoutSeconds` how long a read may take (1 to 60, default 10). The JSON is `{ "groups": [{ "id", "label", "weekly": { "remainingPct", "resetsInSec" }, "fiveHour": { … } }] }`. When a read fails, times out or comes back with a group or bar missing, the Whiteboard keeps the last good bars and its caption says they are stale, how old they are and why. With no good read yet it says the quota is offline. Leave `usage` out and the Whiteboard stays blank outside demo mode. In the Settings dialog, under Quota, pick None, Command or File: the command is one line, with quotes around an argument that has spaces. |
| `colors.board` | Background colour for the Board in the light appearance, as `#rrggbb`. If the Board's text would read at under 4.5:1 on it, as on a dark or strongly saturated colour, the office lightens it toward the default paper, keeping its hue, until all the text reaches 4.5:1. `colors.accent` and `colors.frame` are still read and kept, in the same form, but nothing draws them any more. |

**Settings.** With the layout in use, Settings > Look shows its options:

| Option | What it does |
|---|---|
| Room light | **Time of day** (default) dims the room at dusk and night. **Daylight** keeps it lit. |
| Motion | **Reduced** keeps everyone at their desk and nothing bouncing, like `"motion": "reduced"` in `office.json`. |
| Bottom bar | Shows or hides the bar under the room. The keys still work without it. |
| Pane gaps | The space between panes when an agent's tab is split: off, 6 or 12. |

The office follows Herdr's light or dark appearance. In light, the terminals use `office-light` and the backdrop, bar and needs-you card turn to warm paper.

**How agents find their zone.** An agent sits in the zone of the Herdr space it runs in. Every space has a zone, even an empty one, and every zone keeps one free desk. Click it to start a new agent in that space, in the folder of an agent already there or else in the space's own folder.

## Keys

| macOS | Linux and Windows | What they do |
|---|---|---|
| cmd-shift-o | ctrl-shift-h | Show or hide the panel |
| cmd-shift-1 | ctrl-shift-a | Agent view |
| cmd-shift-2 or cmd-shift-g | ctrl-shift-g | Board view |
| cmd-shift-r | ctrl-shift-r | Refresh the Wall Board from GitHub |
| cmd-shift-n | ctrl-shift-d | Start an agent in the focused agent's space, like clicking an empty desk in its zone |
| cmd-n | ctrl-shift-n | Make a new space: pick its folder, then name it |
| cmd-shift-, | ctrl-shift-s | Office settings: name, sign, GitHub refresh and owners, motion, colours, quota source |
| cmd-shift-m | ctrl-shift-m | Show or hide the model quota card: each group's models, Weekly and Five-Hour bars to two decimals, and when each refreshes. A click on the 3D whiteboard does the same, and Escape closes it |

On Linux and Windows the keys leave Herdr's own ctrl-shift keys alone (ctrl-shift-o still splits a pane), apart from ctrl-shift-n: in the office it makes the space through the office, as cmd-n does on macOS. The Bar and the screen-reader labels show the keys your keys.json binds on the platform you're on, so a key you rebind shows there too.

With the Board view open, up and down (or k and j) move through the rows, Home and End jump to either end, Return opens the selected row, r refreshes and Escape closes the panel. 1, 2 and 3 (or [ and ]) switch the tabs over the list: All, Needs you and PRs. n jumps to the next row that wants you (waiting on you, failing checks, conflicts, ready to merge), and shift-n to the one before.

### Camera

- Right-drag to orbit. Middle-drag or Shift-right-drag to pan. Scroll or pinch to zoom.
- Click **Fit** to see the whole floor or **Focus desk** to center the active agent's desk. Click a space plaque to center its zone. These moves and the camera keys ease into place, and snap when motion is reduced.
- With keyboard focus on the office, press **V** to switch views, **Q/E** to orbit, **W/S** to tilt, **+/-** to zoom, **0** to fit, or **F** to focus the desk. The arrow keys pan when the Board is closed. The command palette also offers the Office camera actions.

## For contributors

The office rules, floor plan, perspective camera, the walkers' and the cat's steps, zone plaque placement, GitHub sync backoff, board tabs, the quota source's stale and offline fallback, the first-run copy of `office.example.json` and the Settings dialog's save are tested with Node:

```sh
node --test
```

The tests need Node 22 or later and nothing else: there is nothing to install. A bare `node --test` finds every file in `test/`; older Nodes than 26 don't take the folder as an argument.

One test checks that the repository's `layouts/office.json`, `layouts/office.svg` and `"layout:office"` keys match the live copies in `~/.config/herdr-app`. It only runs where `~/.config/herdr-app` holds the office (its layout, its preview and a `keys.json`), as on the author's machine, and is skipped elsewhere, CI included. Where it runs, copy a changed layout or key into `~/.config/herdr-app` before you run the tests.

Another keeps private names out of the repository. Put the names of your own products, repos or people in `.private-names` at the root, one regular expression a line: git ignores that file, and `test/private.test.mjs` then fails if a tracked file matches one. Without the file it is skipped.

Check the whole mod against Herdr, the repository's copy or the installed one:

```sh
herdr-app check mods/office
herdr-app check ~/.config/herdr-app/mods/office
```

Use `herdr-app`, the Herdr app's own binary. A bare `herdr` or `Herdr` can resolve to an unrelated Homebrew tool.

### Art

The mod's code and art live in `mods/office/`. The room projects the geometry in `scene.js` through `camera.js` and draws it with Herdr's native GPUI paths; there are no images but the panel's close icon. `iso.js` plans the floor (zones, desks, walkways, what hangs on the walls) and the draw order, and `world.js` plans the building round the office (its other rooms, the atrium, the façades and skyline) and how far each piece fades into the haze. `DESIGN.md` describes the visual system: palette, type, the HUD and the rules the room follows.

### The loop and the stills

`docs/office-loop.webp`, `.mp4` and `.png` come from the demo, recorded in a throwaway Herdr home so none of your terminals show, and so do `docs/office-panel.webp` and `docs/office-quota.webp`:

```sh
scripts/capture-loop.sh          # the loop
scripts/capture-loop.sh stills   # the panel and the Quota Card
```

It opens a second Herdr window in front, so leave it there for the 20 seconds or so it records: macOS stops drawing a covered window. The script drives the demo with the mod's `demo-*` commands (no pointer automation), draws the cursor in afterwards, and closes the space and the window when it's done. It needs `ffmpeg`, `img2webp` and `cwebp` (`brew install ffmpeg webp`). `ZOOM_STEPS` sets how far past Fit the camera starts (one step by default). If the room's layout changes, set `CLICK_X` and `CLICK_Y` to where the asking worker now sits.

## Licence

The office is released under the MIT licence: see [LICENSE](LICENSE).

### What's bundled

The layout preview, the themes, and the pictures and recording in `docs/` and `preview.png` were made for the office: the pictures are captures of it running in Herdr. So was the code, apart from what the table lists. There are no sounds.

| What | Where it comes from | Licence |
|---|---|---|
| `test/herdr-themes.json` | The colours of Herdr 0.1.20's preset themes (graphite, ink, moss and paper) and of the office's two, as Herdr resolves them, read from a running mod. The tests check the Settings dialog's contrast against them. | Herdr, Apache License 2.0 ([copy](licenses/Apache-2.0.txt)) |
| `mods/office/jsconfig.json` | Written by Herdr's gpui-shell when the mod was made. | Herdr, Apache License 2.0 ([copy](licenses/Apache-2.0.txt)) |

Fonts are not bundled. The office asks Herdr for Geist and Geist Mono by name. The modules it imports, `herdr`, `gpui-kit` and `gpui-base`, are Herdr's own, provided when the mod runs.

`mods/office/seeded.js` implements two public-domain algorithms: the FNV-1a hash (Fowler, Noll and Vo) and the mulberry32 generator (Tommy Ettinger).

### Credit

The office began as a copy of the "Office" layout by `zuccs` in the Herdr gallery, and the idea of agents as workers at their desks, with a cat wandering between them, is theirs. The room, the art and the code have all been written again since, so none of that layout's files ship here.

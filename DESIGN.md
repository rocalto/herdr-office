---
name: Office
description: An isometric daylit office where every coding agent is a person at a workstation, with a quiet cream HUD in Geist.
colors:
  ink: "#24201b"
  ink-soft: "#574f45"
  ink-quiet: "#6a6257"
  cream: "#fffaf2"
  alert: "#c2341e"
  info: "#2b5797"
  ok: "#2f6e47"
  paper: "#fbf8f2"
  panel: "#f2ede4"
  edge: "#d8cfc0"
  hover: "#ede6da"
  rail: "#2a2622"
  name-tag: "#fffdf8"
  queue-card: "#2a2420"
  queue-edge: "#3d3630"
  queue-alert: "#ff6a4f"
  queue-text: "#d9cfc2"
  queue-head: "#ffd9cf"
  dark-quiet: "#b2a89b"
  dark-hover: "#ffffff17"
  divider: "#4a433c"
  alert-text: "#ffe9e2"
  working-green: "#3f9a5a"
  working-on-dark: "#5fbf7f"
  idle-grey: "#8a8174"
  leader: "#b9ad9a"
  oak: "#c99a64"
  plaster-right: "#efe6d6"
  plaster-left: "#ddd1bd"
  desk-top: "#f2efe9"
  frame-steel: "#3b3e44"
  screen-working: "#14202c"
  screen-blocked: "#d8432f"
  screen-done: "#1f5a3d"
  screen-idle: "#1b2027"
  carpet-slate-blue: "#7d93ad"
  carpet-sage: "#93a57f"
  carpet-clay-rose: "#b88a7a"
  carpet-lilac: "#9a8db0"
  carpet-teal: "#7aa3a0"
  carpet-sand: "#b7a072"
  carpet-steel: "#8c9aa6"
  carpet-mauve: "#a88a9c"
typography:
  head:
    fontFamily: "Geist, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: "20px"
  body:
    fontFamily: "Geist, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: "18px"
  small:
    fontFamily: "Geist, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: "16px"
rounded:
  xs: "2px"
  sm: "5px"
  md: "6px"
  lg: "8px"
  xl: "10px"
  dot: "4px"
spacing:
  xs: "2px"
  sm: "5px"
  md: "8px"
  lg: "10px"
  xl: "12px"
components:
  needs-you-card:
    backgroundColor: "{colors.queue-card}"
    textColor: "{colors.cream}"
    rounded: "{rounded.xl}"
    padding: "5px 10px"
    width: "300px"
  needs-you-row:
    textColor: "{colors.cream}"
    rounded: "{rounded.md}"
    padding: "5px 10px"
  name-tag:
    backgroundColor: "{colors.name-tag}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "2px 7px"
  name-tag-blocked:
    backgroundColor: "{colors.alert}"
    textColor: "{colors.cream}"
    rounded: "{rounded.sm}"
    padding: "2px 7px"
  zone-plaque:
    backgroundColor: "{colors.rail}"
    textColor: "{colors.cream}"
    rounded: "{rounded.md}"
    padding: "3px 8px"
  needs-you-chip:
    backgroundColor: "{colors.alert}"
    textColor: "{colors.cream}"
    rounded: "{rounded.xl}"
    padding: "1px 8px"
  segmented-control:
    backgroundColor: "{colors.hover}"
    rounded: "7px"
    padding: "2px"
  segment-selected:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "0 10px"
    height: "22px"
  panel-header:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    height: "30px"
    padding: "0 8px"
  spaces-card:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
    width: "320px"
  hover-note:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "10px"
    width: "220px"
  rail:
    backgroundColor: "{colors.rail}"
    textColor: "{colors.cream}"
    height: "28px"
    padding: "0 8px"
---

# Design System: Office

## Overview

**Creative North Star: "The Management-Sim Floor"**

The office is drawn the way a management sim draws it: a room seen from above at an angle, built cell by cell, warm oak floor, plaster walls in soft daylight, carpet zones in muted textiles, and furniture and people as shaded vector illustration lit from the upper left with soft contact shadows. Every agent is a person at a real workstation. Status lives where a sim puts it: in the monitor's own glow and in a floating badge over the worker, not in a dashboard.

Around the room sits a quiet HUD in Geist that follows Herdr's appearance: cards, rail and needs-you card in warm paper with ink text when Herdr is light, in warm umber with light ink when it is dark. The needs-you card holds the one loud accent. The room is warm and alive; the HUD is plain, small and legible so the terminal beside it stays the main job. It refuses the 8-bit sprite room that preceded it and the card dashboard alike.

Source of truth is the build, in the mod's folder `mods/office/`: `look.js` (UI roles in both appearances), `art.js` (type, zones, people palettes, `pressable` for controls Tab reaches), `scene.js` (every piece of the room, drawn as GPUI paths), `iso.js` (floor plan), `world.js` (the building round the office), `main.js` and `board.js` (HUD). Note: office.json `colors` is no longer drawn for the room or HUD (the pixel-art world used it). The one remaining reader is `board.js`, which still lets `colors.board` tint the Office HUD dock card background in the light appearance, falling back to paper. `look.js` `boardSurface` lightens it toward paper until all Board text is 4.5:1 on it.

**Key Characteristics:**
- A perspective camera over the room, one light from the upper left: tops lightest, side faces shaded by how they turn from it.
- Muted textile carpets per space so people and glowing screens carry the saturation.
- One loud colour: red-orange means needs-you and nothing else.
- Status by shape as well as colour on the board: solid dot working, tall bar blocked, ring done, small dot idle. In the room every name tag spells its state (Working, Needs you, Done, Idle), so no state rests on colour alone.
- Geist at three sizes only; 12 px is the floor.

## Colors

A daylit room of oak, plaster and cream paper, with one alarm red and screens that glow.

### Primary
- **Alarm Red** (alert): the needs-you colour. Blocked name tags, the needs-you chip, zone plaque "N needs you" pill, the blocked screen and badge, the blocked status bar, and a Rollup chip on a parent's tag when one of its sub-agents needs you. Used nowhere else.

### Secondary
- **Ledger Blue** (info): in-flight work and done status ring on the board; PR counts.
- **Ledger Green** (ok): done and healthy text where used.
- **Working Green** (working-green; #5fbf7f on dark surfaces and in the dark appearance): the working status dot, solid.

### Neutral
- **Ink** (ink): primary text on paper, the focus border on name tags. In the dark appearance ink is light and paper dark; the roles keep their jobs.
- **Soft Ink** (ink-soft) and **Quiet Ink** (ink-quiet): secondary and low-key text, each at least 4.5:1 on paper.
- **Cream** (cream): text on alert fills.
- **Paper** (paper): HUD cards, the selected segment.
- **Panel Linen** (panel): the panel header bar. **Edge** (edge): hairlines and tag borders. **Hover** (hover): a row under the pointer and the segmented control trough.
- **Rail Umber** (rail): the bar under the floor and the zone plaques.
- **Queue Card** (queue, queueEdge): the needs-you card and the view toolbar; its edge turns queueAlert when someone waits, and its title then turns queueHead.
- **On the chrome** (backdrop, rail, plaques, queue card): chromeInk for primary text, chromeText for secondary, chromeQuiet for the quietest (empty state, key hints, head counts), chromeHover under the pointer, divider for hairlines, workingOnChrome for the working dot. alertText is secondary text on an alert fill.
- All of these are roles in `look.js` `UI` (re-exported by `art.js`). The HUD sets no colour literal of its own.

### Light and Dark Appearances

The office follows Herdr's appearance (Settings > Look > Appearance, or the theme picker). Herdr re-renders every copy of the mod when the theme changes; each render reads `settings().dark`, and `applyLook` swaps every role in the shared `UI` at once. The room copy also checks on its 250 ms tick and rebuilds its retained scene pieces when the appearance flipped, so a switch restyles the whole office within a second. The layout pairs the `office-light` and `office` themes, so the terminals, the panel's background and the pane frames (all theme names: `background`, `input`, `accent`) follow too. The theme picker overrides that pair for this layout; the HUD still follows the appearance it reports.

- **Light.** Warm paper everywhere: cream cards, linen panel header, cream tags, and paper chrome (backdrop #e7dfd2, the 3D view's gradient #efe8dc to #ddd3c3, rail and plaques #efe9df). Text is ink, soft and quiet ink. The waiting title is #a3271a; the needs-you edge and dots are the alert red.
- **Dark.** Warm umber everywhere: the cards #26211d, the panel header #2b2622 (the theme's chrome), tags #2f2924, the rail #2a2622 and the queue card #2a2420. Text turns to light ink #f3ece2, soft #d3c9bb and quiet #aba194. Blue and green lighten (#8fb4ec, #86d1a0) to stay readable on umber. Alert text is #ff8f78; the alert fill brightens to #d43b22 so it shows on umber (3:1) and still carries cream text (4.5:1). `colors.board` from office.json tints the dock only in the light appearance.
- **The room keeps its own light.** The room is illustration lit by the hour (day, dusk, night) or held at daylight by the Room light option. The dark appearance does not darken it: night is a time, not a theme, and the room's colours carry worker state. Only what surrounds the room (the backdrop) follows the appearance. Text drawn on room art (the chat bubble) and the name tag's leader line use fixed room roles (`roomInk`, `leader`).
- **Contrast is tested.** `test/look.test.mjs` checks every text pair the HUD sets at 4.5:1 or better and every status mark at 3:1, in both appearances, and that no role but the needs-you ones is red. `test/contrast.test.mjs` goes further: it lays each translucent hover over its surface (chrome rows, the toolbar, the segmented control) and checks the hovered zone plaque (queueEdge) too, so dark chromeQuiet sits at #b2a89b (4.5:1 under the pointer) and the light working dot on chrome at #278346. The alert pill on a hovered plaque in the dark appearance is the one exception: it is read by its cream words, as no red can reach 3:1 on #3d3630 and still carry cream at 4.5:1. The light board's `colors.board` tint from office.json is audited as a surface too. The same test checks both terminal themes (foreground on the background and the input and every ANSI colour at 4.5:1 on the background, ANSI black on the dark theme excepted as a background colour; 3:1 on the selection), and that this file's front matter and role table match `look.js`. The settings dialog uses Herdr's `theme()` roles, not these: the same test checks every text pair it sets (`SETTINGS_TEXT_PAIRS`) at 4.5:1 in Herdr's graphite, ink, moss and paper themes and the office's two, from a snapshot of Herdr 0.1.20's colours (`test/herdr-themes.json`). Herdr's `dim` is under 4.5:1 on the popover in all of them, so the dialog does not use it. A failing token is fixed by moving its OKLab lightness only, so its hue and chroma, and the brand, stay put.

| Role | Light | Dark |
|---|---|---|
| ink | `#24201b` | `#f3ece2` |
| soft | `#574f45` | `#d3c9bb` |
| quiet | `#6a6257` | `#aba194` |
| cream | `#fffaf2` | `#fffaf2` |
| alert | `#c2341e` | `#d43b22` |
| alertInk | `#b0301b` | `#ff8f78` |
| alertText | `#ffe9e2` | `#fffaf2` |
| info | `#2b5797` | `#8fb4ec` |
| ok | `#2f6e47` | `#86d1a0` |
| paper | `#fbf8f2` | `#26211d` |
| panel | `#f2ede4` | `#2b2622` |
| tag | `#fffdf8` | `#2f2924` |
| hover | `#ede6da` | `#3a332d` |
| segHover | `#ffffff80` | `#ffffff14` |
| edge | `#d8cfc0` | `#4a433c` |
| backdrop | `#e7dfd2` | `#2e2823` |
| rail | `#efe9df` | `#2a2622` |
| queue | `#fbf8f2` | `#2a2420` |
| queueEdge | `#d8cfc0` | `#3d3630` |
| chromeHover | `#0000000d` | `#ffffff17` |
| divider | `#d3c9b9` | `#4a433c` |
| chromeInk | `#24201b` | `#fffaf2` |
| chromeText | `#4f483f` | `#d9cfc2` |
| chromeQuiet | `#5e564c` | `#b2a89b` |
| toggleOn | `#e2d7c6` | `#ede6da` |
| toggleOnHover | `#d6c8b2` | `#d8cfc0` |
| toggleInk | `#24201b` | `#24201b` |
| queueAlert | `#c2341e` | `#ff6a4f` |
| queueHead | `#a3271a` | `#ffd9cf` |
| working | `#3f9a5a` | `#5fbf7f` |
| workingOnChrome | `#278346` | `#5fbf7f` |
| idle | `#8a8174` | `#9a9184` |
| leader | `#b9ad9a` | `#b9ad9a` |
| roomInk | `#24201b` | `#24201b` |
| shadow | `#1a120a` | `#1a120a` |

### The Room Palette
- **Oak** (oak, four board tones #c99a64 #c4935c #cfa26c #c08d57), **Plaster** (plaster-right, plaster-left, cap #f8f3ea, skirting #8c6a48), **Desk Laminate** (desk-top, edge #d8d2c7, frame-steel).
- **Screens:** working is dark navy with green, blue and amber code lines; blocked is solid red with a white "!"; done is deep green with a white check; idle is near-black navy; off is black. Working, blocked and done also cast a soft glow on the desk (#7fb0ff, #ff6a4f, #6fe0a0 at 22% opacity).
- **Carpets** (eight, assigned per space in order): slate blue, sage, clay rose, lilac, teal, sand, steel, mauve. Drawn as a chamfered rug with a light inner border; up close, fine stripes give it a weave.
- **People:** hair, skin and shirt palettes are fixed per agent address; an agent's kind overrides the shirt (Claude clay #d97757, Codex graphite #3a414d, Gemini blue #4f7dc9, and so on).
- **Sky** in the window follows the hour: day, dusk (17-19h), night (19-6h). Night and dusk pull every face toward the mood's ink and light, colour by colour rather than as a wash over the floor.
- **Mood light is mixed perceptually.** The 3D room shades every face toward its mood's ink and light with `mixOklab` (`look.js`): an OKLab blend whose chroma runs straight from one end to the other. A plain sRGB or OKLab blend of warm oak toward the cool night ink cancels the two hues and greys out; this one keeps the oak warm at dusk and the carpets coloured at night. Plaques, name tags and the HUD are not lit.

### Named Rules
**The One Alarm Rule.** Red-orange belongs to needs-you. Working, done and idle never borrow it, and decoration never uses it.
**The Glow Is The Status Rule.** A worker's state is read first from the monitor (code, red, green check, dark) and the floating badge; text on the name tag confirms it.
**The Muted Carpet Rule.** Zone carpets stay desaturated so skin, shirts and screens read on top of them.

## Typography

**Display Font:** none; the room is illustration, not type.
**Body Font:** Geist (ships with Herdr), for every label. One exception: the Quota Card sets its bracketed bars in Geist Mono, which ships beside it, because Geist draws block characters badly.

**Character:** Plain and compact; a HUD that disappears next to a terminal.

### Hierarchy
- **Head** (400, 15px, 20px line): board space names and panel headings.
- **Body** (400-500, 13px, 18px line): queue rows, board rows, hover note title.
- **Small** (400-600, 12px, 16px line): everything else: name tags, state word and time, plaques, header breadcrumb, segmented control, counts. 12px is the smallest size the interface sets.
- Weight 600 marks names, plaque labels and the needs-you chip; 500 marks row labels and selected segments. Line height is always size x 1.35.

### Named Rules
**The Three Sizes Rule.** Only 12, 13 and 15. Name tags scale with the room but never below 12.

## Layout

The floor fills the left column; the 28 px rail runs under it and a resizable right panel (360-1000 px) holds a 30 px header and the Agent view (the agent's whole tab or a sub-agent's terminal). The room is a grid of cells: a walkway left by the door (2), a walkway behind the desks (2), zones of 2-cell-wide desks with a chair row and aisle (3 deep per row), a 1-cell gap between zones, and a 3-cell lounge on the right (cooler, coffee, plant). Every zone carries one spare desk, where a new agent starts. The plan picks the row count that draws largest, then centres it; scale is capped at 1.5 so a small office does not become a doll's house and floored at 0.3.

HUD chrome is consolidated into two anchors so the room stays unobstructed: one unified Office HUD dock at top-right (320 wide, 264 compact below 900 px floor width, dropping below the macOS window buttons under 480 px) combining the company header, the Needs-You queue and the collapsible Spaces summary on a single flat paper card; and the 28 px bottom bar carrying panel controls, actions, and the camera controls (floating only when the bottom bar is hidden). The optional Quota Card opens on demand at bottom-left (12 px inset). Spacing inside the HUD is a tight 2, 5, 8, 10, 12 px rhythm; rows are 5 px vertical padding with 8 px gaps.

## Elevation & Depth

### 3D view

The room is drawn in 3D. Its perspective camera can orbit the floor, tilt, pan, and zoom. Each back wall disappears when the camera crosses to its outside, so desks stay visible. The room uses the local hour for daylight, dusk, and night, unless the layout's Room light option holds it in daylight. The agent labels and the Needs you and Spaces cards stay at a readable size as the camera moves.

Depth is drawn, not styled. In the room: three-face shading from the upper-left light, a soft blurred contact shadow under every piece and person, and painter's-order drawing by footprint. In the HUD: flat, no drop shadows; cards separate by fill (paper on the floor) and a 1 px edge. The blocked worker adds one more layer: a floating alert badge above them.

### Named Rules
**The Flat HUD Rule.** HUD cards have a 1 px border and no shadow; all dimensionality belongs to the room.

## Shapes

The room is straight 2:1 diamonds and boxes with softly rounded people and limbs. The HUD uses small rounded rectangles: 5 px on tags and segments, 6 px on rows and plaques, 8 px on the hover note, 10 px on cards, full pills (8-10 px) on count and needs-you chips. Status marks are circles (8 px), a tall 4x11 bar for blocked, a ringed circle for done.

## Components

### Office HUD Dock (The Board)
The whole board lives here—there is no separate Board right pane. One flat paper card (lightened `colors.board` in light mode, umber in dark; 320 px full, 264 px compact, 10 px radius, 1 px edge that turns alert red while anyone waits, or ink while holding keyboard focus) answering the product's three questions in order:
- **Header:** company sign (15, 600), agent count (quiet), and a drawn chevron toggle (up to collapse, down to expand; `icon-chevron-*.svg`).
- **Fleet line:** who needs you first, in words ("2 need you" in alert ink with the blocked bar, or "Nobody waiting" in soft ink with no mark, since green means working), then "1 working", "done" and "idle" with their shape marks. Zero counts are left out.
- **Filter tabs:** segmented All / Needs you / PRs control (1 2 3 or [ ] from the room), showing counts only when non-zero.
- **Needs you rows** (in All and Needs you): agents most urgent first (`rules.js needsRows`) with the blocked bar, space / tab and wait age, then the PRs that need you on one line (`repo#n`, title, reason tag).
- **Spaces** (in All and PRs): one 26 px row per space: a right chevron when it has open work, the name, its agents' marks beside it (like the zone plaque), and on the right a tally in words ("1 PR", "5 issues"), with needs-you as the one filled alert chip. Zeros say nothing: no dashes, no column headers. A row opens in place to its PRs, issues (with age and "+N more on GitHub"), not-found repos, and quiet bot PRs under "1 bot PR". Spaces with nothing going on fold into one "Quiet: …" line.
- **Keyboard navigation:** pressing the board key (cmd-shift-2 / cmd-shift-g / ctrl-shift-g) expands the dock and hands it the keyboard: up/down (k/j) and Home/End walk `boardTargets` rows (auto-expanding a space when selection lands inside it and scrolling the list to keep the selected row in view), `n` / `shift-n` jump to the next urgent row, Return opens the agent or GitHub URL, `r` refreshes, and Escape returns keys to the room.
- **Footer:** the sync age ("updated 4 min ago", error in alert ink, or keyboard hints while holding focus) and a ghost Refresh button with its key in the tooltip.

Collapsed, the dock keeps the header, the fleet line and any waiting agents.

### Name Tag
Sits on the aisle under each desk: status dot, tab name (600, truncated) and state word with time in state. A Stalled working agent keeps its green dot and its state reads "stalled 25m" in ink at 600 (`rules.js workerTag`). A worker with sub-agents (each at its own desk beside it) adds a Rollup chip after the state: "+3" on hover tint, or "+3 · 1 needs you" in alert fill with cream text (cream fill with alert text on a blocked tag). Cream tag (umber in the dark appearance) with a 1 px edge; the focused agent gets a 2 px ink border. Blocked inverts to a solid alert fill with cream text and a pale pink time.

### Zone Plaque
Rail-umber pill hung just outside the room's front-left edge, centred under its zone and dropped by a quarter of its width so it clears the floor as the edge falls: a 9 px carpet-colour swatch, space name, a green dot with the working count, a red "N needs you" pill when any are blocked, otherwise the head count, and an integrated trailing `⋯` segment separated by a hairline for Herdr's space menu. 24 px tall. Plaques never overlap one another (`plaques.js`): a plaque that would run into another moves down, or up onto the floor if it must, to the nearest clear spot. If none is close it turns compact, showing just the swatch and the count that matters most (a red pill with the needs-you count, else the working count, else the head count), and it can sit beside a neighbour. The name truncates rather than overrun the plaque's room. The "+ Space" plaque goes through the same pass, and its compact form is a bare "+".

### Workstation
Desk, monitor in its state, keyboard, one desk thing (mug, plant, papers, lamp or photo), optional tower, chair, and a seated worker in one of four poses (work, idle, done, ask). A blocked worker turns in the chair toward the viewer under the floating badge.

### Whiteboard
The Whiteboard on the 3D back wall shows model quota (`usage.js`): demo data in demo mode, otherwise the `usage` source in the mod's `office.json`. A column per model group, each under a heading stripe: its Weekly bar above its slimmer Five-Hour bar. A bar is as long as what is left, in an empty track as long as a full one. Its fill gives the severity: ok (DESIGN ok green) above 25%, low (amber) from 25% down to 11%, critical (a deep crimson) at 10% and below. Each is darkened with the room's light (`BOARD_LOOK`: day, dusk, night) and is at least 3:1 on its track. Critical is never the needs-you red-orange: that stays the one alarm. A rail-coloured caption pinned above the board gives each group's line in words, for example "Large · Weekly 62% · 5h 8% critical, 4h 27m", so low quota reads without colour. Lines with a low or critical bar are set in semibold. When the source fails or answers in part, the board keeps the last good bars and an italic last line says "Stale · from 12 min ago", in the same words as the Wall Board's "updated 12 min ago" (`lastgood.js` `ageWords`), and why. Both count in minutes under an hour, then in hours under two days ("3 h ago"), then in days ("3 d ago"). With nothing good yet, the caption alone says "Model quota offline" and why. Nothing on the board moves, whatever the motion setting.

### Quota Card
A click on the 3D Whiteboard or its caption, the bottom bar's Quota button, or cmd-shift-m (ctrl-shift-m on Linux and Windows), opens a paper card docked at bottom-left (12 px inset) with the full readout (`quotacard.js`, from `usage.js quotaCard`). The same click or key closes it, and so do Escape and its Close button. The Whiteboard's click target and the Close button are Tab stops that Return or Space press, and the room keeps the keyboard while either has focus. Per group: the uppercase title in ink, its models in quiet, then a Weekly and a Five-Hour line, each a bracketed bar in Geist Mono (`[███████░░░░░] 62.00%`, 12 cells, the percentage to two decimals) over a soft status line: `Refreshes in 162h 27m`, or `Quota available` once a window is full or its refresh has come. Every text is a TEXT_PAIRS role on paper, so it is at least 4.5:1 in the dark and the warm-paper light appearance. With a live `usage` source the card shows the same snapshot as the Whiteboard: a stale one carries the Whiteboard's stale line over the groups, and an offline source says so in place of them. Severity stays out of the card's colours, and nothing in it moves.

### Panel Header and Rail
Linen header, 30 px, with a breadcrumb "space / agent", a needs-you chip (or status word) and a close button (a drawn 12 px cross, `mods/office/art/icon-close.svg`, tinted soft ink, on a 24 px target). Rail: rail umber with a top hairline divider, panel toggle with shortcut hint, active space / tab, compact actions (+ Agent, + Space, Quota, Settings with shortcuts in tooltips), and camera controls (−, +, Fit, Desk).

### Hover Note
Paper card, 224 px, 8 px radius, 10 px padding: grouped tab name, space and title above a hairline divider, then shape-coded status and time (alert-coloured when blocked), "Stalled: nothing new for 25m" (600) when stalled, and the Rollup in words ("3 sub-agents: 1 working, 1 needs you", soft) when it has sub-agents.

## Do's and Don'ts

### Do:
- **Do** keep red-orange for needs-you only, and pair every status colour with its shape.
- **Do** draw every new prop as boxes and faces in `scene.js`, lit by the one upper-left light, with a soft contact shadow.
- **Do** keep people's and carpets' colours as palettes in `art.js`, data rather than artwork.
- **Do** keep text at 12, 13 or 15 px in Geist (the Quota Card's bars in Geist Mono), at least 4.5:1 on its surface.
- **Do** keep a calm mode that drops loops but keeps every state's look.

### Don't:
- **Don't** return to pixel-art sprites or flat card dashboards.
- **Don't** put text on the isometric walls; GPUI cannot lay it there. The 3D whiteboard's quota text stands in front of it, pinned above the board like a plaque.
- **Don't** saturate carpets enough to compete with screens and workers.
- **Don't** add shadows to HUD cards or rely on the mod's `office.json` `colors` for the room.
- **Don't** treat the defects below as house style.

Not canonized (defects the build carries): the thought-bubble glyphs are characters, not drawn marks.

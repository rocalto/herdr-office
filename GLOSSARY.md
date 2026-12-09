# Office

A Herdr layout that shows every coding agent as a person at a desk in one room, grouped by the Herdr space it runs in, so a glance tells who needs you, who is working and how much GitHub work is open.

## Language

### The room

**Office**:
The whole layout: the room, the cards over it, the bar under it and the panel beside it.
_Avoid_: dashboard, app

**Room**:
The office's floor with its walls, zones, desks and lounge, drawn in 3D.
_Avoid_: floor (for the whole room), scene, canvas

**Space**:
A Herdr space: a named group of terminals with a folder, and the repos found for it.
_Avoid_: project, workspace, product

**Zone**:
The carpeted area of the room that belongs to one Space, with its own colour and plaque. Every Space has exactly one Zone, even an empty one.
_Avoid_: area, team, room (for one Space)

**Plaque**:
The label at the front of a Zone that names its Space.
_Avoid_: sign, zone label

**Other**:
The row on the Wall Board and the Board for agents and repos that belong to no listed Space.
_Avoid_: unassigned, misc

**Desk**:
A place to work in a Zone, where one Worker sits.
_Avoid_: seat, slot, workstation

**Free Desk**:
The empty Desk every Zone keeps; clicking it starts a new agent in that Space.
_Avoid_: empty slot, spare desk

**Lounge**:
The corner of the room past the Zones, with the cooler, the coffee and the plant.
_Avoid_: break room, kitchen

**Whiteboard**:
The board on the room's back wall that idle Workers walk up to. In the 3D view it shows model quota: demo data in demo mode, otherwise the `usage` source in the mod's `office.json`. A failed or partial read keeps the last good bars, marked stale; with none, it says the quota is offline. A click on it, or Return or Space once Tab reaches it, opens the Quota Card.
_Avoid_: board (on its own), wall board

**Quota Card**:
The card that a click on the Whiteboard, or the quota key, opens over the room: each model group's title, models, Weekly and Five-Hour bars and when each refreshes. Its Close button, Escape or the quota key closes it; Tab reaches Close, and Return or Space presses it.
_Avoid_: quota dialog, usage popup

**Mood**:
The room's light: day, dusk or night by the time of day, or always day.
_Avoid_: theme, lighting mode

### People

**Agent**:
A coding agent (Claude, Codex and the like) running in a Herdr terminal.
_Avoid_: bot, session, process

**Worker**:
The person in the room who stands for one Agent. An Agent and its Worker are one thing seen in two places.
_Avoid_: avatar, character, sprite, employee

**Kind**:
Which coding agent an Agent is (Claude, Codex, Gemini…), shown by its Worker's shirt.
_Avoid_: app, model, vendor

**Sub-agent**:
An Agent started by another Agent, with no pane of its own; it works under its parent.
_Avoid_: child, helper, subprocess

**Rollup**:
The count of a Worker's Sub-agents, at any depth: how many there are, how many are Working and how many Need You.
_Avoid_: summary, aggregate

**Trip**:
A Worker's walk away from their Desk to a Spot and back.
_Avoid_: wander, errand, break

**Spot**:
A place a Worker walks to on a Trip: the cooler, the coffee, a window, the Whiteboard, the bookcase, the door, a plant, open floor, or another Worker to chat with.
_Avoid_: destination, point of interest

**Away**:
A Worker on a Trip; their Desk shows an empty chair.
_Avoid_: absent, out

### States

**Status**:
What an Agent is doing now: Working, Needs You, Done or Idle. Each Status has its own pose, screen and mark, so it reads without colour.
_Avoid_: state (for this), phase

**Working**:
The Agent is busy on its task; its Worker types at a screen of code.
_Avoid_: running, active, busy

**Needs You**:
The Agent has stopped and waits on the person, so it outranks every other Status; its Worker turns round and raises a hand under a red badge.
_Avoid_: blocked (in anything a person reads), waiting, stuck

**Done**:
The Agent finished its task and has not been given another; its Worker leans back beside a tick, now and then looking round, and Dozes after twice an Idle Worker's while.
_Avoid_: complete, finished, idle

**Idle**:
The Agent is at a prompt with nothing to do; its Worker looks round, checks a phone or stretches at a quiet prompt, may go on a Trip, and Dozes after a few minutes.
_Avoid_: waiting, paused, off

**Dozing**:
An Idle Worker asleep at the Desk after five to seven minutes (pose.js asleep): slumped on folded arms, Zs rising, its screen Off. It goes on no Trip, and wakes the moment its Status changes. Not a Status.
_Avoid_: sleeping agent, suspended

**Off**:
The dark screen of a Desk with no Agent.
_Avoid_: idle, sleep

**Stalled**:
A Working Agent with no change of Status and no new report for 15 minutes (detectStalledAgents' default); a warning, never a fifth Status.
_Avoid_: stuck, hung, frozen

**Urgency**:
How soon a Needs You Agent should be answered: how long it has waited, plus credit when unblocking it would also clear Stuck or Ready work in its Space.
_Avoid_: priority, score, severity

### Cards and panel

**Needs-You Card**:
The card at the room's top left that lists the Agents that Need You, most Urgent first.
_Avoid_: queue, inbox, alerts

**Wall Board**:
The card at the room's top right: one row per Space with its Workers' Status marks and its Needs You, PR and issue counts.
_Avoid_: spaces card, HUD card, board (on its own)

**Panel**:
The resizable column on the right of the Office that shows either the Agent View or the Board.
_Avoid_: sidebar, drawer, pane

**Agent View**:
The Panel showing the focused Agent with its whole tab, splits and shells included.
_Avoid_: terminal view, tab view

**Board**:
The Panel's full list of every Space's GitHub work and the Agents that Need You, one row each.
_Avoid_: Wall Board (that is the card), dashboard, kanban

**Bar**:
The strip under the room: the focused Agent's Space, tab, Status and branch, and the Office's buttons.
_Avoid_: rail, footer, toolbar

### GitHub work

**In-flight**:
An open pull request someone is still on: an Agent works on its branch, its checks are running, or it is a draft.
_Avoid_: open PR (for this), WIP

**Stuck**:
An open pull request nobody is on whose checks fail or that has conflicts.
_Avoid_: broken, blocked, red

**Ready**:
An open pull request nobody is on, not a draft, with no checks running, failing or in conflict: waiting to be merged.
_Avoid_: mergeable, approved

**Backlog**:
A Space's open issues.
_Avoid_: todo, tickets

**Bot PR**:
A pull request opened by an automated account (Dependabot and the like), listed apart from people's work.
_Avoid_: automated PR, dependency PR

### Views and motion

**3D View**:
The room drawn in perspective, which the person can orbit, tilt, pan and zoom.
_Avoid_: WebGL view, 3D mode

**Building**:
Everything round the Room on its storey and beyond: corridor, lift core, neighbouring rooms, the atrium and the storeys below it, the façades and the skyline. Scenery only: nothing in it can be clicked, and it fades into the haze with distance.
_Avoid_: environment, background, scenery. In the code it is the world (`world.js`).

**Fit**:
The 3D View's camera framing the whole room.
_Avoid_: reset, overview

**Focus Desk**:
The 3D View's camera centred on the active Agent's Desk.
_Avoid_: zoom to agent

**Calm**:
The Office with reduced motion: nothing loops, bobs, blinks or wanders, Workers stay at their Desks, and every Status still shows in full.
_Avoid_: reduced motion (except when naming the setting), static mode, still mode

## Relationships

- A **Space** has exactly one **Zone**; a **Zone** has one or more **Desks**, always including one **Free Desk**.
- An **Agent** is shown as exactly one **Worker**, at a **Desk** in the **Zone** of its **Space**, or in **Other**.
- A **Sub-agent** has a **Desk** of its own, right after the nearest Agent above it in its **Zone**, and counts towards its parent's **Rollup**.
- An **Agent** has one **Status**; **Stalled** is a flag on a **Working** Agent, not a Status.
- A **Needs You** Agent appears on the **Needs-You Card**, the **Wall Board** and the **Board**. **Urgency** orders who to answer first.
- A **Space's** open pull requests are each one of **In-flight**, **Stuck** or **Ready**; **Bot PRs** are counted apart.
- **Calm** changes motion only, never what a **Status** looks like.

## Flagged ambiguities

- "Board" has meant three things: the **Wall Board** card, the **Board** in the Panel, and the **Whiteboard** on the wall. Use the three names; never "board" on its own.
- "Blocked" is Herdr's word for **Needs You**. Anything a person reads says **Needs You**.
- A Needs You Worker's name tag says "waiting 5m". That is display copy for **Needs You**, not a term: an **Idle** Agent is never "waiting".
- "Spaces card" has been used for the **Wall Board**, "queue" for the **Needs-You Card** and "rail" for the **Bar**. Use the canonical names.

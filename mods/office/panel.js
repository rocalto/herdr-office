import { run, panes } from "herdr";
import { IDS } from "./rules.js";

// The right panel: the Agent view or the board, in one stack. The Agent view is the agent's whole tab
// (its splits and shells, panel-tab); a sub-agent, which has no pane of its own, shows its terminal
// alone (panel-terminal). Which one is the panel's business, never the person's.

function agentChild(address) {
  return address && !panes().some((p) => p.terminal === address) ? IDS.terminal : IDS.tab;
}

export function openOnAgent(address) {
  run("layout.show", { id: IDS.panel });
  run("layout.select", { stack: IDS.body, child: agentChild(address) });
  run("agent.focus", { terminal: address });
}

// Show the panel on the Agent view without touching the keyboard (the focus-loss rule): no agent.focus.
// Returns the view it shows, "tab" or "terminal" (panelState's names).
export function revealAgent(address) {
  const child = agentChild(address);
  run("layout.show", { id: IDS.panel });
  run("layout.select", { stack: IDS.body, child });
  return child === IDS.terminal ? "terminal" : "tab";
}

// The same on the active tab as it is split: a shell holding the keyboard is shown.
export function revealTab() {
  run("layout.show", { id: IDS.panel });
  run("layout.select", { stack: IDS.body, child: IDS.tab });
}

export function showAgentView(address) {
  run("layout.select", { stack: IDS.body, child: agentChild(address) });
}

export function openBoard() {
  run("layout.show", { id: IDS.panel });
  run("layout.select", { stack: IDS.body, child: IDS.board });
}

export function closePanel() {
  run("layout.hide", { id: IDS.panel });
}

export function togglePanel() {
  run("layout.toggle", { id: IDS.panel });
}

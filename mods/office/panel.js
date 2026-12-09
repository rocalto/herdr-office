import { run, panes } from "herdr";
import { IDS } from "./rules.js";

// The right panel: the Agent view, one stack of the agent's whole tab (its splits and shells, panel-tab)
// or, for a sub-agent, which has no pane of its own, its terminal alone (panel-terminal). Which one is
// the panel's business, never the person's. The board is the floor's dock (board.js), not a view here.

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

export function closePanel() {
  run("layout.hide", { id: IDS.panel });
}

export function togglePanel() {
  run("layout.toggle", { id: IDS.panel });
}

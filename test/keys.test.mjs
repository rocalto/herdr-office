import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { OFFICE_ACTIONS, DEFAULT_BINDINGS, KEYS_SECTION, officeKey, keyLabel, keySpoken, officeHints, openUrlCommand } from "../mods/office/rules.js";

const file = (name) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), "utf8"))[KEYS_SECTION];
const MAC = file("keys.macos.json"), OTHER = file("keys.json");
const bindings = (section) => Object.entries(section).map(([keys, action]) => ({ section: KEYS_SECTION, keys, action }));

// Herdr's own Linux and Windows keys (herdrdev/herdr-app defaults/keys.json), and keys other software takes:
// IBus's ctrl-shift-u (Unicode) and ctrl-shift-e (emoji), Windows' ctrl-shift-escape (Task Manager).
const HERDR_LINUX = ["ctrl-shift-tab", "ctrl-shift-pagedown", "ctrl-shift-pageup", "ctrl-shift-/", "ctrl-shift-?", "ctrl-shift-b",
  "ctrl-shift-n", "ctrl-shift-t", "ctrl-shift-k", "ctrl-shift-p", "ctrl-shift-o", "ctrl-shift-e", "ctrl-shift-w", "ctrl-shift-x",
  "ctrl-shift-z", "ctrl-shift-l", "ctrl-shift-c", "ctrl-shift-v", "ctrl-shift-f"];
const OTHER_SOFTWARE = ["ctrl-shift-u", "ctrl-shift-e", "ctrl-shift-escape"];

test("every office action has a key on each platform, in the shipped files", () => {
  for (const [platform, section] of [["macos", MAC], ["other", OTHER]]) {
    const bound = new Set(Object.values(section));
    for (const [name, command] of Object.entries(OFFICE_ACTIONS)) {
      assert.ok(bound.has(command), `${platform}: ${name} (${command}) has no key`);
      assert.equal(section[DEFAULT_BINDINGS[platform][name]], command, `${platform}: the default key for ${name} is in the file`);
    }
  }
});

test("Linux and Windows keys are ctrl-shift and clash with nothing", () => {
  for (const keys of Object.keys(OTHER)) {
    assert.match(keys, /^ctrl-shift-[a-z]$/, `${keys}: a ctrl-shift letter, no cmd (Super on Linux) and no shifted digit`);
    assert.ok(!OTHER_SOFTWARE.includes(keys), `${keys} is taken by the input method or the system`);
  }
  // ctrl-shift-n is Herdr's space.new; the office's new space takes it over, as cmd-n does on macOS.
  for (const keys of Object.keys(OTHER).filter((k) => HERDR_LINUX.includes(k)))
    assert.deepEqual([keys, OTHER[keys]], ["ctrl-shift-n", OFFICE_ACTIONS.newSpace]);
  assert.equal(MAC["cmd-n"], OFFICE_ACTIONS.newSpace);
});

test("macOS keys stay cmd", () => {
  for (const keys of Object.keys(MAC)) assert.match(keys, /^cmd-/);
});

test("officeKey: what the person bound, else the platform's default", () => {
  assert.equal(officeKey("panel", "macos", bindings(MAC)), "cmd-shift-o");
  assert.equal(officeKey("panel", "linux", bindings(OTHER)), "ctrl-shift-h");
  assert.equal(officeKey("panel", "windows", bindings(OTHER)), "ctrl-shift-h");
  assert.equal(officeKey("board", "macos", bindings(MAC)), "cmd-shift-2");      // the default of two bound keys
  // A rebinding shows: the person's own key wins.
  const mine = [{ section: KEYS_SECTION, keys: "ctrl-alt-p", action: OFFICE_ACTIONS.panel }];
  assert.equal(officeKey("panel", "linux", mine), "ctrl-alt-p");
  assert.equal(officeKey("panel", "linux", [{ section: "global", keys: "f6", action: OFFICE_ACTIONS.panel }]), "f6");
  // Keys bound but none for this action: no key works, so no hint.
  assert.equal(officeKey("panel", "linux", [{ section: "global", keys: "ctrl-shift-t", action: "tab.new" }]), null);
  // No bindings at all (herdr-app check): the platform's default.
  assert.equal(officeKey("start", "linux", []), "ctrl-shift-d");
  assert.equal(officeKey("start", "macos", undefined), "cmd-shift-n");
  // Another layout's section doesn't count.
  assert.equal(officeKey("panel", "linux", [{ section: "layout:terminals", keys: "f7", action: OFFICE_ACTIONS.panel }]), null);
});

test("keyLabel: macOS symbols, Herdr's Ctrl ⇧ labels elsewhere", () => {
  assert.equal(keyLabel("cmd-shift-o", "macos"), "⌘⇧O");
  assert.equal(keyLabel("cmd-n", "macos"), "⌘N");
  assert.equal(keyLabel("cmd-shift-2", "macos"), "⌘⇧2");
  assert.equal(keyLabel("ctrl-shift-h", "linux"), "Ctrl ⇧ H");
  assert.equal(keyLabel("ctrl-shift-n", "windows"), "Ctrl ⇧ N");
  assert.equal(keyLabel("secondary-shift-o", "linux"), "Ctrl ⇧ O");
  assert.equal(keyLabel("secondary-shift-o", "macos"), "⌘⇧O");
  assert.equal(keyLabel("cmd-shift-o", "linux"), "Super ⇧ O");         // the macOS file merged on Linux: says what works
  assert.equal(keyLabel("ctrl--", "linux"), "Ctrl -");
  assert.equal(keyLabel("ctrl-alt-pageup", "windows"), "Ctrl Alt Page Up");
  assert.equal(keyLabel("ctrl-alt-pageup", "macos"), "⌃⌥Page Up");
  assert.equal(keyLabel("f6", "linux"), "F6");
  assert.equal(keyLabel("ctrl-k ctrl-o", "linux"), "Ctrl K, Ctrl O");
});

test("keySpoken: keys.json words for the platform, for accessibility labels", () => {
  assert.equal(keySpoken("cmd-shift-o", "macos"), "cmd-shift-o");
  assert.equal(keySpoken("ctrl-shift-h", "linux"), "ctrl-shift-h");
  assert.equal(keySpoken("secondary-shift-o", "windows"), "ctrl-shift-o");
  assert.equal(keySpoken("secondary-shift-o", "macos"), "cmd-shift-o");
  assert.equal(keySpoken("cmd-shift-o", "linux"), "super-shift-o");
  assert.equal(keySpoken("win-shift-o", "windows"), "super-shift-o");
});

test("officeHints: a label and an accessible text per action", () => {
  const h = officeHints("linux", bindings(OTHER));
  assert.deepEqual(h.panel, { label: "Ctrl ⇧ H", spoken: "ctrl-shift-h" });
  assert.deepEqual(h.newSpace, { label: "Ctrl ⇧ N", spoken: "ctrl-shift-n" });
  assert.deepEqual(officeHints("macos", bindings(MAC)).start, { label: "⌘⇧N", spoken: "cmd-shift-n" });
  assert.equal(officeHints("linux", [{ section: "global", keys: "f1", action: "app.help" }]).panel, null);
  // No window (herdr-app check) reads as macOS, Herdr's main platform.
  assert.equal(officeHints(undefined, []).panel.label, "⌘⇧O");
});

test("openUrlCommand: the platform's opener", () => {
  const url = "https://github.com/a/b/pull/1?x=1&y=2";
  assert.deepEqual(openUrlCommand(url, "macos"), ["open", [url]]);
  assert.deepEqual(openUrlCommand(url, "linux"), ["xdg-open", [url]]);
  assert.deepEqual(openUrlCommand(url, "windows"), ["rundll32", ["url.dll,FileProtocolHandler", url]]);
});

test("the quota card has a key on each platform and a palette entry, so it never needs the mouse (#30)", () => {
  assert.equal(OFFICE_ACTIONS.quota, "office.quota");
  assert.equal(MAC[DEFAULT_BINDINGS.macos.quota], OFFICE_ACTIONS.quota);
  assert.equal(OTHER[DEFAULT_BINDINGS.other.quota], OFFICE_ACTIONS.quota);
  const mod = JSON.parse(readFileSync(new URL("../mods/office/mod.json", import.meta.url), "utf8"));
  assert.ok(mod.palette.some((p) => p.command === OFFICE_ACTIONS.quota), "in the command palette");
  assert.deepEqual(officeHints("macos", bindings(MAC)).quota, { label: "⌘⇧M", spoken: "cmd-shift-m" });
});

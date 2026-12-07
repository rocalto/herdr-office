import { test } from "node:test";
import assert from "node:assert/strict";
import { settingsForm, checkSettings, ownerSuggestions, parseOffice } from "../mods/office/rules.js";

const FILE = `{
  "name": "Northwind Inc.",
  "sign": "NORTHWIND INC.",
  "refreshMinutes": 5,
  "colors": { "accent": "#e2a465", "board": "#fbfbf6", "frame": "#6b3f1f" },
  "owners": ["northwind", "tessa"]
}
`;

test("an unchanged form saves the same settings it read", () => {
  const { errors, text } = checkSettings(settingsForm(FILE));
  assert.deepEqual(errors, {});
  assert.deepEqual(JSON.parse(text), { name: "Northwind Inc.", sign: "NORTHWIND INC.", refreshMinutes: 5, motion: "full",
    colors: { accent: "#e2a465", board: "#fbfbf6", frame: "#6b3f1f" }, owners: ["northwind", "tessa"] });
});

test("invalid input is caught per field and nothing is written", () => {
  const form = settingsForm(FILE);
  for (const [edit, field] of [
    [(f) => { f.refreshMinutes = "0"; }, "refreshMinutes"],
    [(f) => { f.refreshMinutes = "soon"; }, "refreshMinutes"],
    [(f) => { f.refreshMinutes = ""; }, "refreshMinutes"],
    [(f) => { f.colors.accent = "orange"; }, "colors.accent"],
    [(f) => { f.colors.board = "#abc"; }, "colors.board"],
    [(f) => { f.owners = ["northwind", "a/b"]; }, "owner:1"],
    [(f) => { f.owners = ["northwind", "Northwind"]; }, "owner:1"],
    [(f) => { f.owners = [""]; }, "owner:0"],
  ]) {
    const f = structuredClone(form);
    edit(f);
    const { errors, text } = checkSettings(f);
    assert.equal(text, null, field);
    assert.deepEqual(Object.keys(errors), [field]);
  }
});

test("every key can be set, and what it writes parseOffice reads back", () => {
  const f = settingsForm(FILE);
  Object.assign(f, { name: " Acme ", sign: "", refreshMinutes: "2.5", motion: "reduced", owners: ["acme", "Tessa"] });
  f.colors = { accent: "#aabbcc", board: "#ffffff", frame: "#000000" };
  const { errors, text } = checkSettings(f);
  assert.deepEqual(errors, {});
  const o = parseOffice(text);
  assert.equal(o.ok, true);
  assert.equal(o.name, "Acme");
  assert.equal(o.sign, "ACME"); // an empty sign is left out: the name in capitals
  assert.equal(o.refreshMinutes, 2.5);
  assert.equal(o.motion, "reduced");
  assert.deepEqual(o.colors, { accent: "#aabbcc", board: "#ffffff", frame: "#000000" });
  assert.deepEqual(o.owners, ["acme", "tessa"]);
});

test("keys the office doesn't know are written back as they were", () => {
  const { text } = checkSettings(settingsForm(JSON.stringify({ name: "A", "// note": ["keep"], colors: { accent: "#111111", glow: "#222" } })));
  const out = JSON.parse(text);
  assert.deepEqual(out["// note"], ["keep"]);
  assert.equal(out.colors.glow, "#222");
});

test("a missing or broken office.json starts from the defaults", () => {
  const missing = settingsForm(null);
  assert.equal(missing.broken, null);
  assert.deepEqual(JSON.parse(checkSettings(missing).text), { name: "", refreshMinutes: 5, motion: "full",
    colors: { accent: "#e2a465", board: "#fbfbf6", frame: "#6b3f1f" }, owners: [] });
  assert.match(settingsForm("{ nope").broken, /JSON|Expected|property/);
  assert.equal(settingsForm("[1]").broken, "not an object");
});

test("a key of the wrong shape is reported, since saving leaves it out", () => {
  assert.equal(settingsForm(JSON.stringify({ owners: "acme" })).broken, "owners isn't a list");
  assert.equal(settingsForm(JSON.stringify({ colors: "red" })).broken, "colors isn't an object");
});

test("owners are suggested from the repos of open agents, once each, minus those listed", () => {
  const repoOf = { "/w/a": "acme/web", "/w/b": "acme/api", "/w/c": "Tessa/nook", "/w/d": "octo/x", "/w/e": null };
  assert.deepEqual(ownerSuggestions(["TESSA"], repoOf), ["acme", "octo"]);
  assert.deepEqual(ownerSuggestions([], {}), []);
});

test("usage can be set to a command, with its refresh and timeout, and parseOffice reads it", () => {
  const f = settingsForm(FILE);
  assert.equal(f.usage.kind, "none");
  Object.assign(f.usage, { kind: "command", command: `my-quota --json "two words"`, refreshMinutes: "2", timeoutSeconds: "30" });
  const { errors, text } = checkSettings(f);
  assert.deepEqual(errors, {});
  assert.deepEqual(JSON.parse(text).usage, { command: ["my-quota", "--json", "two words"], refreshMinutes: 2, timeoutSeconds: 30 });
  assert.deepEqual(parseOffice(text).usage, { command: "my-quota", args: ["--json", "two words"], file: null, refreshMs: 120_000, timeoutMs: 30_000 });
});

const WITH_USAGE = (usage) => JSON.stringify({ ...JSON.parse(FILE), usage });

test("usage can be set to a file, and a source read from office.json shows and saves as it was", () => {
  const f = settingsForm(FILE);
  Object.assign(f.usage, { kind: "file", file: " ~/quota.json " });
  assert.deepEqual(JSON.parse(checkSettings(f).text).usage, { file: "~/quota.json" });

  const listed = { command: ["q", "--label", "a b", 'say "hi"', ""], refreshMinutes: 3, timeoutSeconds: 12, note: "kept" };
  const g = settingsForm(WITH_USAGE(listed));
  assert.equal(g.usage.kind, "command");
  assert.equal(g.usage.command, `q --label "a b" "say \\"hi\\"" ""`);
  assert.deepEqual(JSON.parse(checkSettings(g).text).usage, listed);
});

test("usage can be cleared: none leaves the key out", () => {
  const f = settingsForm(WITH_USAGE({ file: "~/quota.json" }));
  assert.equal(f.usage.kind, "file");
  f.usage.kind = "none";
  const { text } = checkSettings(f);
  assert.equal("usage" in JSON.parse(text), false);
  assert.equal(parseOffice(text).usage, null);
});

test("a bad usage is flagged on its field with parseOffice's own reason, and nothing is written", () => {
  // [what is typed, the field flagged, the same usage written to office.json (null: none can be written)]
  for (const [typed, field, written] of [
    [{ kind: "command", command: "" }, "usage.command", { command: [] }],
    [{ kind: "command", command: `q "open` }, "usage.command", null],
    [{ kind: "file", file: "  " }, "usage.file", { file: "" }],
    [{ kind: "file", file: "q.json", refreshMinutes: "0" }, "usage.refreshMinutes", { file: "q.json", refreshMinutes: 0 }],
    [{ kind: "file", file: "q.json", refreshMinutes: "soon" }, "usage.refreshMinutes", { file: "q.json", refreshMinutes: "soon" }],
    [{ kind: "file", file: "q.json", timeoutSeconds: "61" }, "usage.timeoutSeconds", { file: "q.json", timeoutSeconds: 61 }],
    [{ kind: "command", command: "q", timeoutSeconds: "0.5" }, "usage.timeoutSeconds", { command: ["q"], timeoutSeconds: 0.5 }],
  ]) {
    const f = settingsForm(FILE);
    Object.assign(f.usage, typed);
    const { errors, text } = checkSettings(f);
    assert.equal(text, null, field);
    assert.deepEqual(Object.keys(errors), [field]);
    if (written) assert.equal(parseOffice(WITH_USAGE(written)).error, `office.json: ${errors[field]}`, field);
  }
});

test("any list of arguments shows as a line that saves back as the same list", () => {
  const bits = ["a", " ", '"', "'", "\\", "$", "x y", "\n", "C:\\p", ""];
  let seed = 7;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2 ** 31) % n;
  for (let i = 0; i < 2000; i++) {
    const command = Array.from({ length: 1 + rnd(4) }, () => Array.from({ length: rnd(4) }, () => bits[rnd(bits.length)]).join(""));
    command[0] = "q" + command[0];
    const { text } = checkSettings(settingsForm(WITH_USAGE({ command })));
    assert.deepEqual(JSON.parse(text).usage.command, command, JSON.stringify(command));
  }
});

test("a usage of a shape the form reshapes is reported with parseOffice's reason", () => {
  assert.equal(settingsForm(WITH_USAGE("my-quota")).broken, "usage must be an object");
  assert.equal(settingsForm(WITH_USAGE({ command: ["q"], file: "q.json" })).broken, "usage takes a command or a file, not both");
  assert.equal(settingsForm(WITH_USAGE({ command: ["q"] })).broken, null);
  // A bad value the form shows as it is is flagged on its field instead, and nothing is written:
  // a number out of range, or a string command that doesn't split into a list.
  for (const [usage, field] of [[{ file: "q.json", timeoutSeconds: 90 }, "usage.timeoutSeconds"],
    [{ command: `quota "open` }, "usage.command"], [{ command: "" }, "usage.command"]]) {
    const f = settingsForm(WITH_USAGE(usage));
    assert.equal(f.broken, null, field);
    const { errors, text } = checkSettings(f);
    assert.deepEqual(Object.keys(errors), [field], field);
    assert.equal(text, null, field);
  }
  // An object with neither is shown as an empty command, flagged until one is filled in.
  const f = settingsForm(WITH_USAGE({ refreshMinutes: 5 }));
  assert.deepEqual(Object.keys(checkSettings(f).errors), ["usage.command"]);
});

test("a string usage.command read from office.json shows the notice, no field in red, and saves as a list", () => {
  // settings.js shows the notice for form.broken, a field in red per error, and Save writes checkSettings' text.
  for (const [command, list] of [["quota", ["quota"]], [`quota --json "two words"`, ["quota", "--json", "two words"]]]) {
    const read = WITH_USAGE({ command, refreshMinutes: 3, note: "kept" });
    const f = settingsForm(read);
    assert.equal(`office.json: ${f.broken}`, parseOffice(read).error, command);
    assert.deepEqual([f.usage.kind, f.usage.command], ["command", command]);
    const { errors, text } = checkSettings(f);
    assert.deepEqual(errors, {}, command);
    assert.deepEqual(JSON.parse(text).usage, { command: list, refreshMinutes: 3, note: "kept" });
    const o = parseOffice(text);
    assert.equal(o.ok, true, command);
    assert.deepEqual([o.usage.command, ...o.usage.args], list);
  }
});

test("a typed Windows path keeps its backslashes, and a number field takes plain decimals only", () => {
  const f = settingsForm(FILE);
  Object.assign(f.usage, { kind: "command", command: String.raw`C:\tools\q.exe "C:\Program Files\x" "say \"hi\""` });
  assert.deepEqual(JSON.parse(checkSettings(f).text).usage.command, [String.raw`C:\tools\q.exe`, String.raw`C:\Program Files\x`, 'say "hi"']);
  for (const n of ["0x10", "Infinity", "1e999", "5 min"]) {
    Object.assign(f.usage, { refreshMinutes: n });
    assert.deepEqual(Object.keys(checkSettings(f).errors), ["usage.refreshMinutes"], n);
  }
});

test("a null or other non-string usage.command argument never shows or saves as its index", () => {
  // settings.js opens the dialog on settingsForm, and Save writes checkSettings' text.
  for (const [command, shown, saved] of [
    [["quota", null], `quota ""`, ["quota", ""]],
    [["quota", "--json", null, 7], `quota --json "" 7`, ["quota", "--json", "", "7"]],
  ]) {
    const read = WITH_USAGE({ command });
    const f = settingsForm(read);
    assert.equal(`office.json: ${f.broken}`, parseOffice(read).error, shown);
    assert.equal(f.usage.command, shown);
    const { errors, text } = checkSettings(f);
    assert.deepEqual(errors, {}, shown);
    assert.deepEqual(JSON.parse(text).usage, { command: saved });
  }
});

test("a usage.command that is neither a string nor a list shows empty, flagged in red, and Save is refused", () => {
  // settings.js shows a field in red per error, and Save writes checkSettings' text (null refuses it).
  for (const command of [{ a: 1 }, 5, true, false]) {
    const read = JSON.stringify(command), f = settingsForm(WITH_USAGE({ command }));
    // The field is red, not the repair notice: nothing is repaired.
    assert.equal(f.broken, null, read);
    assert.deepEqual([f.usage.kind, f.usage.command], ["command", ""], read);
    const { errors, text } = checkSettings(f);
    assert.deepEqual(Object.keys(errors), ["usage.command"], read);
    assert.equal(text, null, read);
    // Fixed by typing a command, it saves.
    f.usage.command = "quota";
    assert.deepEqual(JSON.parse(checkSettings(f).text).usage, { command: ["quota"] });
  }
});

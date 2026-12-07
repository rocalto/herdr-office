// office.json is the person's own and stays out of git; the repo ships office.example.json, and the
// office copies it to office.json on first run (#50).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { firstRunOffice, saveOffice, shownPath } from "../mods/office/officefile.js";
import { parseOffice } from "../mods/office/rules.js";

const EXAMPLE = '{ "name": "Bramble & Co." }\n';
const MINE = '{ "name": "My team" }\n';

// A folder of files the office reads and writes as Herdr's readTextFile and writeTextFile do:
// absent reads as null, and a write only lands while the file still holds what it expects.
const folder = (files) => {
  const writes = [];
  return {
    files, writes,
    read: async (name) => files[name] ?? null,
    write: async (name, text, expected) => {
      if ((files[name] ?? null) !== expected) throw new Error("stale snapshot");
      writes.push(name);
      files[name] = text;
    },
  };
};

test("with no office.json, the example is copied to office.json and read from there", async () => {
  const f = folder({ "office.example.json": EXAMPLE });
  assert.deepEqual(await firstRunOffice(f), { text: EXAMPLE, own: EXAMPLE });
  assert.equal(f.files["office.json"], EXAMPLE);
});

test("an existing office.json is read as it is and never written", async () => {
  const f = folder({ "office.example.json": EXAMPLE, "office.json": MINE });
  assert.deepEqual(await firstRunOffice(f), { text: MINE, own: MINE });
  assert.deepEqual(f.writes, []);
});

test("an office.json another copy made meanwhile is kept, and it is that one that is read", async () => {
  const f = folder({ "office.example.json": EXAMPLE });
  const read = f.read;
  let first = true;
  // Between this copy's read and its write, another copy writes office.json.
  f.read = async (name) => {
    const text = await read(name);
    if (name === "office.json" && first) { first = false; f.files["office.json"] = MINE; }
    return text;
  };
  assert.deepEqual(await firstRunOffice(f), { text: MINE, own: MINE });
  assert.equal(f.files["office.json"], MINE);
});

test("while Herdr only checks the mod, the example is read but nothing is written", async () => {
  const f = folder({ "office.example.json": EXAMPLE });
  assert.deepEqual(await firstRunOffice({ ...f, checking: true }), { text: EXAMPLE, own: null });
  assert.deepEqual(f.writes, []);
});

// own is office.json as it is on disk: what the Settings dialog's save expects to replace, so with no
// office.json written it saves a new one rather than failing as changed.
test("with neither file, or a write that fails, it still reads what there is, and there is no office.json of its own", async () => {
  assert.deepEqual(await firstRunOffice(folder({})), { text: null, own: null });
  const f = folder({ "office.example.json": EXAMPLE });
  f.write = async () => { throw new Error("read-only folder"); };
  assert.deepEqual(await firstRunOffice(f), { text: EXAMPLE, own: null });
});

// ---- The Settings dialog's Save (#56) ----

const EDITED = '{ "name": "Edited in the dialog" }\n';

test("Save writes over the office.json the dialog read, and makes one when there was none", async () => {
  const f = folder({ "office.json": MINE });
  assert.deepEqual(await saveOffice({ ...f, text: EDITED, loaded: { text: MINE, own: MINE } }), { saved: true });
  assert.equal(f.files["office.json"], EDITED);
  const none = folder({});
  assert.deepEqual(await saveOffice({ ...none, text: EDITED, loaded: { text: null, own: null } }), { saved: true });
  assert.equal(none.files["office.json"], EDITED);
});

// The dialog read before the room's first-run copy landed: it holds the example's text and no file
// of its own. The file that then appears is that same example, so the save goes over it.
test("Save lands when office.json appeared after the dialog read it, as the first-run copy of the example", async () => {
  const f = folder({ "office.example.json": EXAMPLE });
  const loaded = await firstRunOffice({ ...f, write: async () => { throw new Error("not yet"); } });
  assert.deepEqual(loaded, { text: EXAMPLE, own: null });
  f.files["office.json"] = EXAMPLE; // the room's copy lands
  assert.deepEqual(await saveOffice({ ...f, text: EDITED, loaded }), { saved: true });
  assert.equal(f.files["office.json"], EDITED);
  assert.deepEqual(f.writes, ["office.json"]);
});

test("Save refuses, as changed, an office.json that is no longer what the dialog read, and leaves it alone", async () => {
  // Someone edited it meanwhile.
  const edited = folder({ "office.json": '{ "name": "Edited by hand" }\n' });
  assert.deepEqual(await saveOffice({ ...edited, text: EDITED, loaded: { text: MINE, own: MINE } }), { saved: false, why: "changed" });
  assert.equal(edited.files["office.json"], '{ "name": "Edited by hand" }\n');
  // It appeared with other words than the example the dialog showed.
  const appeared = folder({ "office.json": MINE });
  assert.deepEqual(await saveOffice({ ...appeared, text: EDITED, loaded: { text: EXAMPLE, own: null } }), { saved: false, why: "changed" });
  assert.equal(appeared.files["office.json"], MINE);
  // It was deleted.
  const gone = folder({});
  assert.deepEqual(await saveOffice({ ...gone, text: EDITED, loaded: { text: MINE, own: MINE } }), { saved: false, why: "changed" });
  assert.deepEqual(gone.writes, []);
});

test("Save says the folder can't be written when the file is as the dialog read it and the write still fails", async () => {
  const readOnly = (files) => ({ ...folder(files), write: async () => { throw new Error("Permission denied (os error 13)"); } });
  assert.deepEqual(await saveOffice({ ...readOnly({ "office.json": MINE }), text: EDITED, loaded: { text: MINE, own: MINE } }),
    { saved: false, why: "unwritable", detail: "Permission denied (os error 13)" });
  // No office.json at all, in a folder that can't take one.
  assert.deepEqual(await saveOffice({ ...readOnly({}), text: EDITED, loaded: { text: EXAMPLE, own: null } }),
    { saved: false, why: "unwritable", detail: "Permission denied (os error 13)" });
  // The first-run copy is there, but read-only: the second try fails too, and it is still unwritable, not changed.
  assert.deepEqual(await saveOffice({ ...readOnly({ "office.json": EXAMPLE }), text: EDITED, loaded: { text: EXAMPLE, own: null } }),
    { saved: false, why: "unwritable", detail: "Permission denied (os error 13)" });
});

test("Save reports a change that lands between its two tries as changed", async () => {
  const f = folder({ "office.json": EXAMPLE });
  const write = f.write;
  let tries = 0;
  // The second try (over the first-run copy) loses to a hand edit made just before it.
  f.write = async (name, text, expected) => { if (++tries === 2) f.files[name] = MINE; return write(name, text, expected); };
  assert.deepEqual(await saveOffice({ ...f, text: EDITED, loaded: { text: EXAMPLE, own: null } }), { saved: false, why: "changed" });
  assert.equal(f.files["office.json"], MINE);
});

test("shownPath writes a path under the home folder with ~, and leaves any other as it is", () => {
  assert.equal(shownPath("/Users/sam/.config/herdr-app/mods/office", "/Users/sam"), "~/.config/herdr-app/mods/office");
  assert.equal(shownPath("/Users/sam/.config/herdr-app/mods/office", "/Users/sam/"), "~/.config/herdr-app/mods/office");
  assert.equal(shownPath("/Users/samantha/office", "/Users/sam"), "/Users/samantha/office");
  assert.equal(shownPath("/srv/herdr/mods/office", "/home/sam"), "/srv/herdr/mods/office");
  assert.equal(shownPath("C:\\Users\\sam\\herdr\\mods\\office", "C:\\Users\\sam"), "~\\herdr\\mods\\office");
  assert.equal(shownPath("/x/office", null), "/x/office");
});

// ---- What the repo ships: the example, and no office.json of its own ----

const ROOT = new URL("..", import.meta.url);
const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" });

test("the shipped example is a whole office for a made-up company, naming nobody real", () => {
  const text = readFileSync(new URL("mods/office/office.example.json", ROOT), "utf8");
  const office = parseOffice(text);
  assert.equal(office.ok, true, office.error);
  assert.equal(office.name, "Bramble & Co.");
  assert.equal(office.sign, "BRAMBLE & CO.");
  assert.deepEqual(office.owners, ["bramble-co"]);
  // Nothing but the made-up company: its name, its sign, its one owner, and settings.
  assert.deepEqual(Object.keys(JSON.parse(text)).sort(), ["colors", "name", "owners", "refreshMinutes", "sign"]);
});

test("git ignores the person's office.json and the repo no longer tracks it", () => {
  assert.equal(git("ls-files", "--", "mods/office/office.json"), "");
  assert.equal(git("check-ignore", "mods/office/office.json").trim(), "mods/office/office.json");
  assert.equal(git("ls-files", "--", "mods/office/office.example.json").trim(), "mods/office/office.example.json");
});

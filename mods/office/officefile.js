// office.json is the person's own: git ignores it, and the repo ships office.example.json, a made-up
// company, beside it. The first office to start with no office.json copies the example there, so a new
// install runs at once and the Settings dialog edits the person's own copy. Import-free: read and
// write are Herdr's readTextFile and writeTextFile on a file in the mod's folder.

export const OFFICE_FILE = "office.json";
const EXAMPLE_FILE = "office.example.json";

// { text, own }: text is office.json's, copied from the example first if it is missing (the example's
// when it can't be written, null when neither can be read); own is office.json as it is on disk (null
// when there is none), what a later save expects to replace. The copy is written only where no file is
// (writeTextFile's expected null), so an office.json that exists, or that another copy of the office
// writes meanwhile, is never replaced: that one is read. While Herdr only checks the mod (checking)
// nothing is written, and the example is read in its place.
export async function firstRunOffice({ read, write, checking = false }) {
  const tryRead = async (name) => { try { return await read(name); } catch { return null; } };
  let own = await tryRead(OFFICE_FILE);
  if (own != null) return { text: own, own };
  const example = await tryRead(EXAMPLE_FILE);
  if (example == null || checking) return { text: example, own: null };
  try { await write(OFFICE_FILE, example, null); } catch { /* written meanwhile, or not writable */ }
  own = await tryRead(OFFICE_FILE);
  return { text: own ?? example, own };
}

// The Settings dialog's Save: write `text` over the office.json the dialog read. `loaded` is what
// firstRunOffice gave the dialog: { text, own }. The write only lands while the file still holds
// `own` (null: no file), so nobody's edit is ever written over unseen. Resolves with
//   { saved: true }
//   { saved: false, why: "changed" }             office.json is no longer what the dialog read: it
//                                                reloads rather than overwrite it
//   { saved: false, why: "unwritable", detail }  the file is as the dialog read it and still can't
//                                                be written: the folder or the file is read-only
// One change is saved over all the same: an office.json that appeared after the dialog read the
// example in its place (the room's first-run copy landing a moment later) and holds exactly that
// text. The dialog's fields came from those very words, so nothing in the file is unseen.
export async function saveOffice({ read, write, text, loaded }) {
  const tryRead = async () => { try { return await read(OFFICE_FILE); } catch { return null; } };
  const attempt = async (expected) => {
    try { await write(OFFICE_FILE, text, expected); return null; } catch (e) { return String(e?.message ?? e); }
  };
  let expected = loaded.own ?? null, detail = await attempt(expected);
  if (detail == null) return { saved: true };
  let now = await tryRead();
  if (expected == null && now != null && now === loaded.text) {
    expected = now;
    detail = await attempt(expected);
    if (detail == null) return { saved: true };
    now = await tryRead();
  }
  return now === expected ? { saved: false, why: "unwritable", detail } : { saved: false, why: "changed" };
}

// A path as people write it: under their home folder, with ~ for it.
export function shownPath(path, home) {
  const root = String(home ?? "").replace(/[\\/]+$/, "");
  if (!root || !(path === root || path.startsWith(`${root}/`) || path.startsWith(`${root}\\`))) return path;
  return `~${path.slice(root.length)}`;
}

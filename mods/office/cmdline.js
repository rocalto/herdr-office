// A command line and the list of words it stands for, both ways, as a shell reads one. Pure and
// import-free: rules.js reads and writes office.json's usage.command through it.

// A command line as a list: words split on spaces, and '…' or "…" keep spaces. Inside "…", \" is a quote
// and \\ a backslash; any other backslash is itself, so a Windows path needs no escaping. null when a
// quote is left open.
export function splitArgs(line) {
  const out = [];
  let cur = null, quote = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote === "'") { if (c === "'") quote = null; else cur += c; continue; }
    if (quote === '"' && c === "\\" && (line[i + 1] === '"' || line[i + 1] === "\\")) { cur += line[++i]; continue; }
    if (quote === '"') { if (c === '"') quote = null; else cur += c; continue; }
    if (c === "'" || c === '"') { quote = c; cur ??= ""; continue; }
    if (/\s/.test(c)) { if (cur !== null) out.push(cur); cur = null; continue; }
    cur = (cur ?? "") + c;
  }
  if (quote) return null;
  if (cur !== null) out.push(cur);
  return out;
}

// The other way: a list as a line splitArgs reads back, quoting a word only when it must.
export function joinArgs(args) {
  return args.map((a) => (/^[\w@%+=:,./~\\-]+$/.test(a) ? a : `"${a.replace(/["\\]/g, (m) => "\\" + m)}"`)).join(" ");
}

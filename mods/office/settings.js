import { View, div } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { theme, props, closeOverlay, readTextFile, writeTextFile, appHome, home, shared, setShared, checking } from "herdr";
import { FONT, pressable } from "./art.js";
import { KEYS, settingsForm, checkSettings, ownerSuggestions } from "./rules.js";
import { hints } from "./hints.js";
import { firstRunOffice, saveOffice, shownPath } from "./officefile.js";

// Save: cmd on macOS, ctrl on Linux and Windows (neither is taken by the other platform).
const SAVE_KEYS = new Set(["cmd-s", "cmd-enter", "ctrl-s", "ctrl-enter"]);

// The office's settings, in a dialog over Herdr: every key of office.json, the quota's usage source included, checked as parseOffice
// will read it before anything is written. Saving writes the file only if it hasn't changed since the
// dialog read it (officefile.js saveOffice); Herdr then reloads the office with it. If it has changed,
// the dialog says so and offers to reload; if the folder can't be written, it says that instead.
// Colours come from Herdr's theme(), so the dialog follows its light or dark appearance.

// A file in the mod's folder: office.json, office.example.json.
const modFile = (name) => `${appHome()}/mods/office/${name}`;
// office.json, made from office.example.json on first run (officefile.js): { text, own }.
const officeFiles = {
  read: (name) => readTextFile(modFile(name)),
  write: (name, text, expected) => writeTextFile(modFile(name), text, expected),
};
export const readOffice = () => firstRunOffice({ checking: checking(), ...officeFiles });
// The mod's folder as people write it, for a message: ~/.config/herdr-app/mods/office.
const folderShown = () => shownPath(`${appHome()}/mods/office`, home());
export const SETTINGS_OVERLAY = { kind: "dialog", width: 560, height: 680, modal: true };

const TEXT_FIELDS = [["name", "Acme Inc."], ["sign", ""], ["refreshMinutes", "5"]];
const COLOR_FIELDS = [["accent", "Accent"], ["board", "Board background"], ["frame", "Frame"]];
const USAGE_FIELDS = [["command", "my-quota --json"], ["file", "~/quota.json"], ["refreshMinutes", "5"], ["timeoutSeconds", "10"]];
const USAGE_KINDS = [["none", "None"], ["command", "Command"], ["file", "File"]];

export class SettingsPanel extends View {
  init(_p, cx) {
    this.form = null;      // settingsForm, once office.json is read
    this.loaded = { text: null, own: null }; // office.json as read (readOffice): what a save expects to replace
    this.saving = false;
    this.saveError = null;
    this.changed = false;  // office.json changed under the dialog: Save gives way to Reload
    this.ownerError = null;
    this.focused = null;
    this.handle = cx.focus_handle();
    if (props()?.overlay && !checking()) setShared(KEYS.settingsOpen, props().overlay);
    this.inputs = {};
    const field = (key, placeholder, set) => {
      const s = InputState.new({ placeholder });
      s.on("change", (_e, cx) => { set(s.value()); this.clearSaveError(); cx.notify(); });
      s.on("focus", (_e, cx) => { this.focused = key; cx.notify(); });
      s.on("blur", (_e, cx) => { if (this.focused === key) this.focused = null; cx.notify(); });
      s.on("submit", (_e, cx) => (key === "newOwner" ? this.addOwner(this.inputs.newOwner.value(), cx) : this.save(cx)));
      this.inputs[key] = s;
    };
    for (const [k, ph] of TEXT_FIELDS) field(k, ph, (v) => { this.form[k] = v; });
    for (const [k] of COLOR_FIELDS) field(`colors.${k}`, "#rrggbb", (v) => { this.form.colors[k] = v; });
    for (const [k, ph] of USAGE_FIELDS) field(`usage.${k}`, ph, (v) => { this.form.usage[k] = v; });
    field("newOwner", "GitHub user or organisation", () => { this.ownerError = null; });
    this.reload(cx);
  }

  // An edit clears a failed save's message, but not the one that says the file changed: that one
  // stays until Reload, since Save can't work before it.
  clearSaveError() { if (!this.changed) this.saveError = null; }

  // Read office.json (again) and fill the fields from it.
  reload(cx) {
    cx.spawn(async (cx) => {
      this.load(await readOffice()); // text null (unreadable): start from the defaults
      cx.notify();
    });
  }

  load({ text, own }) {
    this.loaded = { text, own }; // own null: no office.json yet, so saving writes a new one
    this.changed = false;
    this.saveError = null;
    this.form = settingsForm(text);
    for (const [k] of TEXT_FIELDS) this.inputs[k].set_value(this.form[k]);
    for (const [k] of COLOR_FIELDS) this.inputs[`colors.${k}`].set_value(this.form.colors[k]);
    for (const [k] of USAGE_FIELDS) this.inputs[`usage.${k}`].set_value(this.form.usage[k]);
    this.inputs.name.focus();
  }

  // Herdr calls this as the overlay goes (Esc, Cancel, Save, a click beside it).
  async close() {
    if (shared(KEYS.settingsOpen) === props()?.overlay) setShared(KEYS.settingsOpen, null);
  }

  dismiss() { if (props()?.overlay) closeOverlay(props().overlay); }

  addOwner(value, cx) {
    const owner = value.trim();
    if (!owner) return;
    const owners = [...this.form.owners, owner];
    const err = checkSettings({ ...this.form, owners }).errors[`owner:${owners.length - 1}`];
    if (err) this.ownerError = err;
    else { this.form.owners = owners; this.inputs.newOwner.set_value(""); this.ownerError = null; }
    cx.notify();
  }

  removeOwner(i, cx) { this.form.owners = this.form.owners.filter((_, j) => j !== i); cx.notify(); }

  save(cx) {
    const { text } = checkSettings(this.form);
    if (!text || this.saving || checking()) return;
    this.saving = true;
    cx.notify();
    cx.spawn(async (cx) => {
      const result = await saveOffice({ ...officeFiles, text, loaded: this.loaded });
      if (result.saved) { this.dismiss(); return; }
      this.saving = false;
      this.changed = result.why === "changed";
      this.saveError = this.changed
        ? "office.json changed after this opened, so nothing was saved. Reload to see it as it is now; what you typed here will be lost."
        : `Couldn't save: ${folderShown()} can't be written to. Check that the folder and office.json aren't read-only, then save again.`;
      cx.notify();
    });
  }

  render() {
    const t = theme();
    const root = v_flex().id("office-settings").track_focus(this.handle).size_full().min_h(0).bg(t.popover).text_color(t.foreground)
      .font_family(FONT).text_size(13)
      .on_key_down((e, cx) => {
        if (e.keystroke === "escape" || e.keystroke === hints().settings?.spoken) { this.dismiss(); cx.stop_propagation(); }
        else if (SAVE_KEYS.has(e.keystroke)) { this.save(cx); cx.stop_propagation(); }
      });
    if (!this.form) return root.p(18).child(div().text_color(t.muted).child("Reading office.json…"));
    const { errors, text } = checkSettings(this.form);
    const errLine = (s) => div().pt(4).text_size(12).text_color(t.blocked).child(s);
    const withErr = (el, k) => el.when(!!errors[k], (e) => e.child(errLine(errors[k])));
    const input = (k, el = (x) => x) => el(Input.new(this.inputs[k]).h(32).px(10).items_center().rounded(7).border_1()
      .border_color(errors[k] ? t.blocked : this.focused === k ? t.accent : t.input).bg(t.background).text_color(t.foreground));
    const label = (title, hint) => v_flex().pb(6).child(div().text_size(13).font_medium().child(title))
      .when(!!hint, (e) => e.child(div().text_size(12).text_color(t.muted).child(hint)));
    const field = (k, title, hint, el) => withErr(v_flex().child(label(title, hint)).child(input(k, el)), k);
    const section = (title, first = false) => div().when(!first, (e) => e.mt(18).pt(14).border_t_1().border_color(t.border))
      .when(first, (e) => e.pt(14)).pb(8).text_size(12).font_medium().text_color(t.muted).child(title.toUpperCase());
    const button = (id, text, on, { primary = false, disabled = false } = {}) => h_flex().id(id).h(32).px(14).items_center().rounded(7)
      .text_size(13).font_medium().role("button").accessibility_label(text)
      .bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
      .when(!primary, (e) => e.border_1().border_color(t.input))
      .when(disabled, (e) => e.opacity(0.4)).when(!disabled, (e) => pressable(e.cursor_pointer().hover((h) => h.opacity(0.85)), on))
      .child(text);

    const segmented = (id, spoken, options, current, set) => h_flex().gap(0).rounded(7).border_1().border_color(t.input).overflow_hidden().children(
      options.map(([v, text]) => pressable(h_flex().id(`${id}-${v}`).h(30).px(14).items_center().cursor_pointer()
        .role("button").accessibility_label(`${spoken}: ${text}`)
        .bg(current === v ? t.selected : t.background).text_color(current === v ? t.foreground : t.muted),
        (_e, cx) => { set(v); this.clearSaveError(); cx.notify(); }).child(text)));
    const u = this.form.usage;
    const usage = v_flex().gap(12)
      .child(v_flex().child(label("Source", "Where the Whiteboard on the 3D back wall reads model quota. None leaves it blank outside demo mode."))
        .child(h_flex().child(segmented("usage", "Quota source", USAGE_KINDS, u.kind, (v) => { u.kind = v; }))))
      .when(u.kind === "command", (e) => e.child(field("usage.command", "Command", "A program and its arguments that prints usage JSON. Quote an argument with spaces.")))
      .when(u.kind === "file", (e) => e.child(field("usage.file", "File", "A usage JSON file. ~/ is your home folder.")))
      .when(u.kind !== "none", (e) => e.child(h_flex().gap(12).items_start()
        .child(div().flex_1().child(field("usage.refreshMinutes", "Read every (minutes)", "At least 1. Empty for 5.")))
        .child(div().flex_1().child(field("usage.timeoutSeconds", "Give up after (seconds)", "1 to 60. Empty for 10.")))));

    const motion = segmented("motion", "Motion", [["full", "Full"], ["reduced", "Reduced"]], this.form.motion, (v) => { this.form.motion = v; });

    const owners = v_flex().gap(4).children(this.form.owners.map((o, i) => withErr(v_flex()
      .child(h_flex().h(30).px(10).gap(8).items_center().rounded(7).bg(t.raised)
        .child(div().flex_1().min_w(0).truncate().child(o))
        .child(pressable(h_flex().id(`owner-rm-${i}`).px(6).py(2).rounded(5).cursor_pointer().text_size(12).text_color(t.muted)
          .role("button").accessibility_label(`Remove ${o}`).hover((h) => h.bg(t.hover).text_color(t.foreground)),
          (_e, cx) => this.removeOwner(i, cx)).child("Remove"))), `owner:${i}`)));
    const suggestions = ownerSuggestions(this.form.owners, shared(KEYS.repoOf) ?? {});

    const colors = v_flex().gap(10).children(COLOR_FIELDS.map(([k, title]) => {
      const v = this.form.colors[k].trim(), ok = !errors[`colors.${k}`];
      return withErr(v_flex().child(h_flex().gap(10).items_center()
        .child(div().w(150).flex_none().child(title))
        .child(div().size(22).flex_none().rounded(5).border_1().border_color(t.input).when(ok, (e) => e.bg(v)))
        .child(input(`colors.${k}`, (x) => x.flex_1()))), `colors.${k}`);
    }));

    const body = v_flex().id("office-settings-body").flex_1().min_h(0).overflow_y_scroll().px(18).pb(18)
      .when(!!this.form.broken, (e) => e.child(div().mt(12).p(10).rounded(7).bg(t.raised).text_size(12).text_color(t.blocked)
        .child(`office.json has a problem (${this.form.broken}). Saving replaces it with these settings.`)))
      .child(section("Company", true))
      .child(v_flex().gap(12)
        .child(field("name", "Name", "Shown on the Wall Board."))
        .child(field("sign", "Sign", `The plaque over the room. Leave it empty for ${JSON.stringify((this.form.name.trim() || "the office").toUpperCase())}.`)))
      .child(section("GitHub"))
      .child(v_flex().gap(12)
        .child(field("refreshMinutes", "Refresh every (minutes)", "How often the Wall Board asks GitHub for fresh numbers. At least 1.", (x) => x.w(120)))
        .child(v_flex().child(label("Owners", "Users or organisations whose repos the topic search covers."))
          .child(owners)
          .child(h_flex().pt(6).gap(8).child(input("newOwner", (x) => x.flex_1()))
            .child(button("owner-add", "Add", (_e, cx) => this.addOwner(this.inputs.newOwner.value(), cx))))
          .when(!!this.ownerError, (e) => e.child(errLine(this.ownerError)))
          .when(suggestions.length > 0, (e) => e.child(h_flex().pt(8).gap(6).flex_wrap().items_center()
            .child(div().text_size(12).text_color(t.muted).child("From your open agents:"))
            .children(suggestions.map((o) => pressable(h_flex().id(`owner-suggest-${o}`).h(24).px(8).items_center().rounded(12)
              .border_1().border_color(t.input).text_size(12).cursor_pointer().role("button").accessibility_label(`Add ${o}`)
              .hover((h) => h.bg(t.hover)), (_e, cx) => this.addOwner(o, cx)).child(`+ ${o}`)))))))
      .child(section("Look"))
      .child(v_flex().gap(12)
        .child(v_flex().child(label("Motion", "Reduced keeps everyone at their desk and nothing bouncing. States still show.")).child(h_flex().child(motion)))
        .child(v_flex().child(label("Colours")).child(colors)))
      .child(section("Quota"))
      .child(usage);

    const problems = Object.keys(errors).length;
    const footer = h_flex().px(18).py(12).gap(8).items_center().border_t_1().border_color(t.border)
      .child(div().flex_1().min_w(0).text_size(12).text_color(this.saveError || problems ? t.blocked : t.muted)
        .child(this.saveError ?? errors.form ?? (problems ? `Fix ${problems === 1 ? "the field" : `the ${problems} fields`} in red to save.` : "Saving reloads the office.")))
      .child(button("settings-cancel", "Cancel", () => this.dismiss()))
      .child(this.changed
        ? button("settings-reload", "Reload", (_e, cx) => this.reload(cx), { primary: true })
        : button("settings-save", this.saving ? "Saving…" : "Save", (_e, cx) => this.save(cx), { primary: true, disabled: !text || this.saving }));

    return root
      .child(h_flex().px(18).py(12).items_center().border_b_1().border_color(t.border).child(div().flex_1().text_size(15).font_semibold().child("Office settings"))
        .child(div().id("settings-esc").px(6).py(2).rounded(5).text_size(12).text_color(t.muted).cursor_pointer()
          .hover((h) => h.bg(t.hover).text_color(t.foreground)).on_click(() => this.dismiss()).child("Esc")))
      .child(body).child(footer);
  }
}

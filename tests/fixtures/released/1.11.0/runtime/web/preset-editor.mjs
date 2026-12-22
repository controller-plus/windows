import { BUILT_INS, BUTTONS, DIRECTIONS, targetLabel, supportedKeys } from "./preset-model.mjs";
import { confirmDelete } from "./confirm.mjs";

const $ = (id) => document.getElementById(id);
const builtin = (id) => BUILT_INS.some((p) => p.id === id);
function option(value, label) { const el = document.createElement("option"); el.value = value; el.textContent = label; return el; }
function button(label, fn, className = "btn light") {
  const el = document.createElement("button"); el.type = "button"; el.textContent = label; el.className = className; el.addEventListener("click", fn); return el;
}

export function createPresetEditor({ request, changed, askDelete = confirmDelete }) {
  let catalog = { presets: structuredClone(BUILT_INS), defaultId: "gamepad" }, selected = "arrows", capturing = null, last = "";
  let pending = Promise.resolve(), saving = 0;
  const current = () => catalog.presets.find((p) => p.id === selected) || catalog.presets[0];
  function update(next) {
    if (!next) return;
    const key = JSON.stringify(next);
    if (key === last) return;
    last = key;
    catalog = next;
    if (!catalog.presets.some((p) => p.id === selected)) selected = "gamepad";
    $("preset-default").replaceChildren(...catalog.presets.map((p) => option(p.id, p.kind === "gamepad" ? "Game controller" : "Keys and mouse · " + p.name)));
    const nativeOption = [...$("preset-default").children].find(o => o.value === "gamepad");
    if (nativeOption) nativeOption.disabled = catalog.nativeAvailable === false;
    $("preset-default").value = catalog.defaultId === "gamepad" && catalog.nativeAvailable === false ? "arrows" : catalog.defaultId;
    $("preset-warning").textContent = catalog.warning || "";
    $("middle-unavailable").hidden = catalog.mouseButtons?.includes(2) !== false;
    const middle = $("capture-options").querySelector('[data-mouse-button="2"]');
    if (middle) {
      middle.disabled = catalog.mouseButtons?.includes(2) === false;
      middle.title = middle.disabled ? "This Mac can't send a middle click." : "";
    }
    changed(catalog);
    render();
  }
  function mutate(body, selectResult = false, applied = async () => {}) {
    // A name change fires on blur, just before the next button's click. Queue both actions.
    saving++;
    $("preset-dialog").setAttribute("aria-busy", "true");
    $("preset-saved").textContent = "Saving...";
    const operation = pending.then(async () => {
      $("preset-error").textContent = "";
      try {
        const result = await (await request("/api/action", typeof body === "function" ? body() : body)).json();
        if (selectResult) selected = result.id;
        // The WebSocket may already have supplied this revision; still render a new selection.
        update(result.presets);
        render();
        await applied(result);
        $("preset-saved").textContent = "Saved";
        return true;
      } catch (error) {
        render();
        $("preset-error").textContent = error.message;
        $("error").textContent = error.message;
        $("preset-saved").textContent = "Not saved";
        $("preset-default").value = catalog.defaultId;
        return false;
      } finally {
        saving--;
        $("preset-dialog").setAttribute("aria-busy", String(saving > 0));
        if (saving) $("preset-saved").textContent = "Saving...";
      }
    });
    pending = operation;
    return operation;
  }
  function save(edit) {
    const id = current().id;
    return mutate(() => {
      // Apply queued changes to the last saved revision, not a stale copy from the click.
      const preset = structuredClone(catalog.presets.find((p) => p.id === id));
      if (!preset) throw new Error("This key layout was deleted.");
      edit(preset);
      return { action: "preset-save", id, preset };
    });
  }
  function assign(target) {
    if (!capturing) return;
    const { group, index, stick } = capturing;
    capturing = null;
    $("key-capture").close();
    save((p) => { if (group === "sticks") p.sticks[stick].directions[index] = target; else p[group][index] = target; });
  }
  function capture(group, index, stick, label) {
    if (builtin(selected)) return;
    capturing = { group, index, stick };
    $("capture-label").textContent = label;
    $("capture-error").textContent = "";
    $("key-capture").showModal();
    $("capture-cancel").focus();
  }
  $("key-capture").addEventListener("keydown", (event) => {
    if (!capturing) return;
    // Escape closes the capture. A separate button assigns Escape itself.
    if (event.code === "Escape") return;
    // Keep the dialog's buttons reachable; these three keys also have assignment buttons.
    if (event.code === "Tab" && !event.ctrlKey && !event.altKey && !event.metaKey) return;
    if (["Enter", "Space"].includes(event.code) && event.target?.tagName?.toLowerCase() === "button") return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    if (!supportedKeys(catalog).includes(event.code)) {
      $("capture-error").textContent = "That key is not on this computer. Choose another key.";
      return;
    }
    assign({ type: "key", code: event.code });
  });
  $("key-capture").addEventListener("close", () => { capturing = null; });
  $("capture-cancel").addEventListener("click", () => $("key-capture").close());
  $("capture-options").append(
    button("None", () => assign(null)),
    button("Use Escape", () => assign({ type: "key", code: "Escape" })),
    ...["Tab", "Enter", "Space"].map(code => button("Use " + code, () => assign({ type: "key", code }))),
    ...["Left click", "Right click", "Middle click"].map((label, i) => {
      const chip = button(label, () => assign({ type: "mouse", button: i }));
      chip.dataset.mouseButton = i;
      return chip;
    }),
  );
  function control(group, index, stick, label, target, locked) {
    const row = document.createElement("div"), name = document.createElement("span");
    row.className = "mapping";
    name.textContent = label;
    const missing = target?.type === "key" && !supportedKeys(catalog).includes(target.code);
    const chip = button(targetLabel(target) + (missing ? " · not on this computer" : ""), () => capture(group, index, stick, label), "key-chip");
    chip.disabled = locked;
    chip.setAttribute("aria-label", label + ": " + targetLabel(target));
    if (target?.type === "mouse") {
      chip.classList.add("mouse-target");
      chip.title = "Mouse needs the Controller+ app on the phone";
    }
    row.append(name, chip);
    return row;
  }
  function group(title) {
    const block = document.createElement("div"), heading = document.createElement("h3");
    block.className = "mapping-group";
    heading.textContent = title;
    block.append(heading);
    return block;
  }
  function render() {
    const p = current(), locked = builtin(p.id), gamepad = p.kind === "gamepad";
    $("preset-select").replaceChildren(...catalog.presets.map((p) => option(p.id, p.name + (builtin(p.id) ? " (built-in)" : ""))));
    $("preset-select").value = p.id;
    $("preset-name").value = p.name;
    $("preset-name").readOnly = locked;
    $("preset-kind").value = p.kind;
    $("preset-kind").disabled = locked;
    $("preset-delete").disabled = locked;
    $("preset-reset").disabled = locked;
    $("preset-set-default").disabled = p.id === catalog.defaultId;
    $("preset-set-default").textContent = p.id === catalog.defaultId ? "Used for new phones" : "Use for new phones";
    $("preset-help").textContent = locked ? "This is a built-in layout. Click Make a copy to change its keys." : "Click a key, then press the keyboard key it should send. Changes save right away. Face buttons go by their position, whatever letters the phone shows.";
    $("preset-gamepad").hidden = !gamepad;
    $("preset-grid").hidden = gamepad;
    $("preset-grid").replaceChildren();
    if (gamepad) return;
    const dpad = group("D-pad"), buttons = group("Buttons");
    p.dpad.forEach((target, i) => dpad.append(control("dpad", i, null, DIRECTIONS[i], target, locked)));
    p.buttons.forEach((target, i) => buttons.append(control("buttons", i, null, BUTTONS[i], target, locked)));
    buttons.classList.add("face-mappings");
    if (p.buttons.some((target) => target?.type === "mouse")) {
      const note = document.createElement("p");
      note.className = "mouse-note";
      note.textContent = "Mouse needs the Controller+ app on the phone";
      buttons.append(note);
    }
    const sticks = p.sticks.map((stick, i) => {
      const block = group(i ? "Right stick" : "Left stick"), mode = document.createElement("select");
      mode.setAttribute("aria-label", (i ? "Right" : "Left") + " stick behavior");
      mode.replaceChildren(option("keys", "Keys"), option("mouse", "Mouse pointer"), option("off", "Off"));
      mode.value = stick.mode;
      mode.disabled = locked;
      mode.addEventListener("change", () => save((p) => { p.sticks[i].mode = mode.value; }));
      block.append(mode);
      if (stick.mode === "keys") stick.directions.forEach((target, d) => block.append(control("sticks", d, i, DIRECTIONS[d], target, locked)));
      else {
        const note = document.createElement("p");
        note.className = "hint";
        note.textContent = stick.mode === "mouse" ? "Push the stick a little to move slowly, farther to move faster. Moving the mouse needs the Controller+ app on the phone." : "This stick sends nothing in this layout.";
        block.append(note);
      }
      if (!i && stick.mode === "keys") {
        const share = button("Use the D-pad's keys", () => save((p) => { p.sticks[0].directions = structuredClone(p.dpad); }), "copy-directions");
        share.disabled = locked;
        block.append(share);
      }
      return block;
    });
    $("preset-grid").append(dpad, buttons, ...sticks);
  }
  // The phone whose Edit button opened the editor (null from the general Presets button).
  let phone = null;
  function open(id, playerId = null) {
    phone = playerId;
    if (id && catalog.presets.some((p) => p.id === id)) selected = id;
    render();
    $("preset-dialog").showModal();
  }
  $("preset-open").addEventListener("click", () => open());
  $("preset-close").addEventListener("click", () => $("preset-dialog").close());
  $("preset-select").addEventListener("change", () => { selected = $("preset-select").value; render(); });
  $("preset-name").addEventListener("change", () => {
    const name = $("preset-name").value.trim();
    return save((p) => { p.name = name; });
  });
  $("preset-kind").addEventListener("change", () => {
    const kind = $("preset-kind").value;
    return save((p) => { p.kind = kind; });
  });
  $("preset-duplicate").addEventListener("click", () => {
    const playerId = phone;
    return mutate({ action: "preset-duplicate", id: selected }, true, async (result) => {
      // Opened from a phone's Edit: that phone uses the editable copy at once, so every change
      // made next applies to it.
      if (playerId) await request("/api/action", { action: "mode", playerId, presetId: result.id });
      $("preset-name").focus();
      $("preset-name").select();
    });
  });
  $("preset-reset").addEventListener("click", () => mutate({ action: "preset-reset", id: selected }));
  $("preset-delete").addEventListener("click", async () => {
    // Delete the layout the dialog names, even if an import selects another one meanwhile.
    const id = selected, name = current().name;
    if (await askDelete("Delete “" + name + "”? Phones using it will switch to Gamepad.")) return mutate({ action: "preset-delete", id });
  });
  $("preset-default").addEventListener("change", () => mutate({ action: "preset-default", id: $("preset-default").value }));
  $("preset-set-default").addEventListener("click", () => mutate({ action: "preset-default", id: selected }));
  $("preset-export").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ version: 1, presets: [current()] }, null, 2) + "\n"], { type: "application/json" });
    const url = URL.createObjectURL(blob), link = document.createElement("a");
    link.href = url;
    link.download = "controller-plus-" + selected + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  $("preset-import").addEventListener("click", () => $("preset-file").click());
  $("preset-file").addEventListener("change", async () => {
    const file = $("preset-file").files[0];
    $("preset-file").value = "";
    if (!file) return;
    try {
      if (file.size > 131072) throw new Error("Choose a key layout file smaller than 128 KB.");
      await mutate({ action: "preset-import", data: JSON.parse(await file.text()) }, true);
    } catch { $("preset-error").textContent = "Choose a Controller+ key layout file smaller than 128 KB."; }
  });
  update(catalog);
  return { update, open };
}

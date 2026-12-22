import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { BUILT_INS, MAX_PRESETS, validId, validName, validatePreset } from "./web/preset-model.mjs";
import { MAX_REMEMBERED_PHONES } from "./limits.mjs";

// Every write of a phone's layout choice makes room first: past the remembered-phone bound the
// oldest choice goes (its phone falls back to the default layout; it stays paired).
function room(next, pairing) {
  if (!Object.hasOwn(next.assignments, pairing) && Object.keys(next.assignments).length >= MAX_REMEMBERED_PHONES) delete next.assignments[Object.keys(next.assignments)[0]];
}
const empty = () => ({ version: 1, custom: [], defaultId: "gamepad", assignments: {} });
const builtin = (id) => BUILT_INS.find((p) => p.id === id);
function validateLibrary(value) {
  if (!value || value.version !== 1 || !Array.isArray(value.custom) || value.custom.length > MAX_PRESETS) throw new Error("Invalid preset library.");
  const custom = value.custom.map(validatePreset), ids = new Set(BUILT_INS.map((p) => p.id));
  for (const p of custom) {
    if (ids.has(p.id)) throw new Error("Preset IDs must be unique.");
    ids.add(p.id);
  }
  if (!ids.has(value.defaultId) || !value.assignments || typeof value.assignments !== "object" || Array.isArray(value.assignments) || Object.keys(value.assignments).length > MAX_REMEMBERED_PHONES) throw new Error("Invalid saved preset choices.");
  const assignments = {};
  for (const [pairing, id] of Object.entries(value.assignments)) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(pairing) || pairing === "__proto__" || !ids.has(id)) throw new Error("Invalid phone preset.");
    assignments[pairing] = id;
  }
  const layoutGrants = value.layoutGrants || [];
  if (!Array.isArray(layoutGrants) || layoutGrants.length > MAX_REMEMBERED_PHONES || layoutGrants.some(id => !/^[A-Za-z0-9_-]{1,64}$/.test(id))) throw new Error("Invalid layout approvals.");
  return { version: 1, custom, defaultId: value.defaultId, assignments, layoutGrants };
}

export function createPresetStore({ initial = empty(), write = async () => {}, warning = "" } = {}) {
  let state = validateLibrary(initial), pending = Promise.resolve();
  const get = (id) => structuredClone(builtin(id) || state.custom.find((p) => p.id === id) || null);
  const snapshot = () => ({ version: 1, presets: structuredClone([...BUILT_INS, ...state.custom]), defaultId: state.defaultId, warning });
  function change(edit) {
    const operation = pending.then(async () => {
      const next = structuredClone(state), result = edit(next);
      const checked = validateLibrary(next);
      await write(checked);
      state = checked;
      warning = "";
      return result;
    });
    pending = operation.catch(() => {});
    return operation;
  }
  const copy = (source, name) => validatePreset({ ...structuredClone(source), id: "p-" + crypto.randomBytes(12).toString("hex"), name });
  return {
    get, snapshot,
    // The original mode IDs remain valid, including old profile.mode values.
    resolve(profile = {}) { return get(profile.presetId || profile.mode) || get("gamepad"); },
    forPhone(pairing) { return get(state.assignments[pairing]) || get(state.defaultId); },
    layoutApproved: pairing => state.layoutGrants.includes(pairing),
    grantLayout(pairing, enabled = true) { return change(next => { next.layoutGrants = next.layoutGrants.filter(id => id !== pairing); if (enabled) next.layoutGrants.push(pairing); next.layoutGrants = next.layoutGrants.slice(-MAX_REMEMBERED_PHONES); }); },
    async action(body) {
      return change((next) => {
        let id = body.id;
        if (body.action === "preset-import") {
          const data = body.data;
          if (!data || data.version !== 1 || !Array.isArray(data.presets) || data.presets.length < 1 || data.presets.length > MAX_PRESETS) throw new Error("Import a Controller+ preset JSON file.");
          const imported = data.presets.map(validatePreset);
          if (next.custom.length + imported.length > MAX_PRESETS) throw new Error("Keep at most 32 custom presets.");
          const copies = imported.map((p) => copy(p, p.name));
          next.custom.push(...copies);
          return { id: copies[0].id, count: copies.length };
        }
        if (!validId(id) || !get(id)) throw new Error("Choose an existing preset.");
        if (body.action === "preset-edit") {
          const edited = validatePreset(body.preset);
          if (edited.kind !== "keys") throw new Error("Choose a keys and mouse layout.");
          let p = edited;
          if (body.copy || builtin(id)) {
            if (next.custom.length >= MAX_PRESETS) throw new Error("Keep at most 32 custom presets.");
            p = copy(edited, body.name || edited.name);
            next.custom.push(p);
          } else {
            const index = next.custom.findIndex(p => p.id === id);
            if (edited.id !== id || edited.base !== next.custom[index].base) throw new Error("The layout source cannot change.");
            next.custom[index] = p;
          }
          if (body.pairing) { room(next, body.pairing); next.assignments[body.pairing] = p.id; }
          return { id: p.id };
        }
        const index = next.custom.findIndex((p) => p.id === id);
        if (body.action === "preset-default") next.defaultId = id;
        else if (body.action === "preset-duplicate") {
          if (next.custom.length >= MAX_PRESETS) throw new Error("Keep at most 32 custom presets.");
          const source = get(id), name = body.name ?? (Array.from(source.name).slice(0, 35).join("") + " copy");
          if (!validName(name)) throw new Error("Use 1 to 40 printable characters for the name.");
          const p = copy(source, name);
          next.custom.push(p);
          id = p.id;
        } else {
          if (index < 0) throw new Error("Duplicate a built-in preset to edit it.");
          if (body.action === "preset-save") {
            const p = validatePreset(body.preset);
            if (p.id !== id || p.base !== next.custom[index].base) throw new Error("A preset's ID and built-in source cannot change.");
            next.custom[index] = p;
          } else if (body.action === "preset-reset") {
            next.custom[index] = { ...structuredClone(builtin(next.custom[index].base)), id, name: next.custom[index].name };
          } else if (body.action === "preset-delete") {
            next.custom.splice(index, 1);
            if (next.defaultId === id) next.defaultId = "gamepad";
            for (const pairing of Object.keys(next.assignments)) if (next.assignments[pairing] === id) next.assignments[pairing] = "gamepad";
          } else throw new Error("Unknown preset action.");
        }
        return { id };
      });
    },
    assign(pairing, id) {
      return change((next) => {
        if (!validId(id) || !get(id)) throw new Error("Choose an existing preset.");
        room(next, pairing);
        next.assignments[pairing] = id;
      });
    },
    forget(pairing) { return change((next) => { delete next.assignments[pairing]; next.layoutGrants = next.layoutGrants.filter(id => id !== pairing); }); },
    flush: () => pending,
  };
}

export async function openPresets(directory) {
  if (!directory) return createPresetStore();
  const file = path.join(directory, "presets.json");
  let initial = empty(), warning = "";
  try {
    const info = await fs.lstat(file);
    if (!info.isFile() || info.size > 131072) throw new Error("Invalid file.");
    initial = validateLibrary(JSON.parse(await fs.readFile(file, "utf8")));
  } catch (error) {
    if (error.code !== "ENOENT") {
      // Keep the unreadable file (a newer version's, or damaged) instead of saving over it.
      const backup = file + ".unreadable-" + new Date().toISOString().replace(/[:.]/g, "-");
      try { await fs.rename(file, backup); } catch {}
      warning = "Saved presets could not be read; they were kept as " + path.basename(backup) + ". Built-in presets are available.";
    }
  }
  return createPresetStore({ initial, warning, write: async (state) => {
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    const temporary = file + "." + crypto.randomBytes(6).toString("hex") + ".tmp";
    try {
      await fs.writeFile(temporary, JSON.stringify(state, null, 2) + "\n", { flag: "wx", mode: 0o600 });
      await fs.rename(temporary, file);
    } finally { await fs.rm(temporary, { force: true }); }
  } });
}

// Input values are already validated by the protocol. Sets keep shared D-pad/stick keys held
// until every control using that key is released. Mouse motion is time based, not packet based.
export function presetOutput(preset, axes, buttons, mouseAllowed, elapsedMs = 16) {
  const keys = new Set(), mouse = new Set(), movement = [0, 0], scroll = [0, 0];
  function add(target) {
    if (target?.type === "key") keys.add(target.code);
    else if (target?.type === "mouse" && mouseAllowed) mouse.add(target.button);
  }
  for (let i = 0; i < 12; i++) if (buttons[i] > 0.5) add(preset.buttons[i]);
  for (let i = 0; i < 4; i++) if (buttons[i + 12] > 0.5) add(preset.dpad[i]);
  preset.sticks.forEach((stick, i) => {
    const x = axes[i * 2], y = axes[i * 2 + 1];
    if (stick.mode === "keys") {
      [y < -0.35, y > 0.35, x < -0.35, x > 0.35].forEach((down, d) => { if (down) add(stick.directions[d]); });
    } else if (["mouse", "scroll"].includes(stick.mode) && mouseAllowed) {
      const magnitude = Math.hypot(x, y);
      if (magnitude <= 0.15) return;
      const speed = (stick.mode === "scroll" ? 400 : 900) * (stick.speed ?? 1) * Math.pow((Math.min(1, magnitude) - 0.15) / 0.85, 2);
      const distance = speed * Math.max(0, Math.min(50, elapsedMs)) / 1000;
      const delta = stick.mode === "scroll" ? scroll : movement;
      delta[0] += x / magnitude * distance;
      delta[1] += (stick.mode === "scroll" ? -y : y) / magnitude * distance;
    }
  });
  return { keys, mouse, movement, scroll };
}

// Computer-side recognition: unchanged phones already send L3/R3. No delay unless
// this stick has a double-tap assignment. Call on input and on the bridge's ticker.
export function createStickTaps() {
  const state = [{ down: false, first: null }, { down: false, first: null }];
  return { update(preset, buttons, now) {
    const result = [...buttons], pulses = [], doubleTaps = [];
    state.forEach((s, i) => {
      const index = i + 10, down = buttons[index] > 0.5, double = preset.sticks[i].doubleTap;
      if (!double) { s.first = null; s.down = down; return; }
      result[index] = 0;
      if (s.first !== null && now - s.first > 300) {
        if (preset.buttons[index]) pulses.push(preset.buttons[index]);
        s.first = null;
      }
      if (down && !s.down) {
        if (s.first !== null) { pulses.push(double); doubleTaps.push(i); s.first = null; }
        else s.first = now;
      }
      s.down = down;
    });
    return { buttons: result, pulses, doubleTaps };
  } };
}

// Physical KeyboardEvent.code names, shared by the owner editor and bridge validation.
export const LEGACY_KEYS = Object.freeze([
  ...Array.from({ length: 26 }, (_, i) => "Key" + String.fromCharCode(65 + i)),
  ...Array.from({ length: 10 }, (_, i) => "Digit" + i),
  ...Array.from({ length: 12 }, (_, i) => "F" + (i + 1)),
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "Enter", "Escape", "Tab", "Backspace",
  "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight", "AltLeft", "AltRight",
  "Minus", "Equal", "BracketLeft", "BracketRight", "Semicolon", "Quote", "Comma", "Period", "Slash", "Backquote",
]);
// Saved layouts travel between computers. Availability belongs to the helper,
// rather than the file format or the intersection of all platforms' tables.
export const ALLOWED_KEYS = Object.freeze([...LEGACY_KEYS,
  ...Array.from({ length: 8 }, (_, i) => "F" + (i + 13)),
  "MetaLeft", "MetaRight", "Delete", "Home", "End", "PageUp", "PageDown", "Backslash", "CapsLock",
  ...Array.from({ length: 10 }, (_, i) => "Numpad" + i),
  "NumpadDecimal", "NumpadMultiply", "NumpadAdd", "NumpadSubtract", "NumpadDivide", "NumpadEnter", "NumpadEqual", "NumLock",
]);
const keys = new Set(ALLOWED_KEYS);
export function supportedKeys(backend = {}) {
  return Array.isArray(backend.supportedKeys) ? backend.supportedKeys.filter(code => keys.has(code)) : [...LEGACY_KEYS];
}
export const DIRECTIONS = Object.freeze(["Up", "Down", "Left", "Right"]);
export const BUTTONS = Object.freeze([
  "South / A", "East / B", "West / X", "North / Y", "L", "R", "L2", "R2", "Select", "Start", "L3", "R3",
]);
export const MAX_PRESETS = 32;
const key = (code) => ({ type: "key", code });
const click = (button) => ({ type: "mouse", button });
const arrows = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].map(key);
function builtin(id, name, directions, buttons, right = "off") {
  return {
    id, name, base: id, kind: id === "gamepad" ? "gamepad" : "keys",
    dpad: directions,
    buttons: Array.from({ length: 12 }, (_, i) => buttons[i] || null),
    sticks: [
      { mode: id === "gamepad" ? "off" : "keys", directions: structuredClone(directions) },
      { mode: right, directions: [null, null, null, null] },
    ],
  };
}
function freeze(value) {
  if (value && typeof value === "object") { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}
export const BUILT_INS = freeze([
  builtin("gamepad", "Gamepad", [null, null, null, null], []),
  builtin("arrows", "Arrows", arrows, [key("Space"), key("Enter"), key("ControlLeft"), key("AltLeft"), key("KeyQ"), key("KeyE"), null, null, key("Escape"), key("Enter")]),
  builtin("wasd", "WASD", ["KeyW", "KeyS", "KeyA", "KeyD"].map(key), [key("Space"), key("KeyE"), key("KeyR"), key("KeyF"), key("KeyQ"), key("ShiftLeft"), click(1), click(0), key("Tab"), key("Escape")], "mouse"),
  builtin("retro", "Retro", arrows, [key("KeyZ"), key("KeyX"), key("KeyA"), key("KeyS"), key("KeyQ"), key("KeyW"), null, null, key("ShiftRight"), key("Enter")]),
]);
export function validId(value) { return typeof value === "string" && /^[a-z0-9][a-z0-9_-]{0,39}$/.test(value); }
export function validName(value) { return typeof value === "string" && value.length > 0 && value.length <= 40 && value.trim() === value && !/[\p{C}\p{Zl}\p{Zp}]/u.test(value); }
function shape(value, fields) {
  return value && !Array.isArray(value) && typeof value === "object" &&
    Object.keys(value).length === fields.length && fields.every((field) => Object.hasOwn(value, field));
}
export function validateTarget(target) {
  if (target === null) return null;
  if (shape(target, ["type"]) && target.type === "double-click") return { type: "double-click" };
  if (shape(target, ["type", "code"]) && target.type === "key" && keys.has(target.code)) return key(target.code);
  if (shape(target, ["type", "button"]) && target.type === "mouse" && Number.isInteger(target.button) && target.button >= 0 && target.button <= 2) return click(target.button);
  throw new Error("Choose an allowed key, mouse button or None.");
}
function targets(value, count) {
  if (!Array.isArray(value) || value.length !== count || Object.keys(value).length !== count) throw new Error("Every control needs exactly one target.");
  return value.map(validateTarget);
}
export function validatePreset(value) {
  if (!shape(value, ["id", "name", "base", "kind", "dpad", "buttons", "sticks"]) ||
      !validId(value.id) || !validName(value.name) || !BUILT_INS.some((p) => p.id === value.base) ||
      !["gamepad", "keys"].includes(value.kind)) throw new Error("Invalid preset. Names must be 1 to 40 printable characters.");
  if (!Array.isArray(value.sticks) || value.sticks.length !== 2 || Object.keys(value.sticks).length !== 2) throw new Error("A preset needs two sticks.");
  return {
    id: value.id, name: value.name, base: value.base, kind: value.kind,
    dpad: targets(value.dpad, 4), buttons: targets(value.buttons, 12),
    sticks: value.sticks.map((stick) => {
      if (!stick || Object.keys(stick).some(k => !["mode", "directions", "speed", "doubleTap"].includes(k)) || !["keys", "mouse", "scroll", "off"].includes(stick.mode)) throw new Error("Choose keys, mouse pointer, scroll or off for each stick.");
      if (stick.speed !== undefined && (!Number.isFinite(stick.speed) || stick.speed < 0.25 || stick.speed > 3)) throw new Error("Choose a speed from 0.25 to 3.");
      return { mode: stick.mode, directions: targets(stick.directions, 4), ...(stick.speed !== undefined ? { speed: stick.speed } : {}), ...(stick.doubleTap !== undefined ? { doubleTap: validateTarget(stick.doubleTap) } : {}) };
    }),
  };
}
export function keyLabel(code) {
  return ({ MetaLeft: "Left Command / Win", MetaRight: "Right Command / Win", PageUp: "Page Up", PageDown: "Page Down", CapsLock: "Caps Lock", NumLock: "Num Lock / Clear", Backslash: "\\", ControlLeft: "Left Ctrl", ControlRight: "Right Ctrl", ShiftLeft: "Left Shift", ShiftRight: "Right Shift", AltLeft: "Left Alt", AltRight: "Right Alt", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Backquote: "`" })[code] || code.replace(/^Numpad/, "Pad ").replace(/^(Key|Digit|Arrow)/, "");
}
export function targetLabel(target) { return !target ? "Nothing" : target.type === "double-click" ? "Double click" : target.type === "mouse" ? ["Left click", "Right click", "Middle click"][target.button] : keyLabel(target.code); }
export function nativeReady(backend = {}) {
  return backend.gamepadAvailable === true && !(backend.os === "macOS" && backend.gamepadEntitled === false);
}
// Resolve at use time. Never overwrite the owner's saved native-mode choice.
export function effectivePreset(saved, backend = {}) {
  return saved.kind === "gamepad" && backend.os && !nativeReady(backend) ? structuredClone(BUILT_INS[1]) : saved;
}
export function layoutUsesMouse(preset) {
  const mouse = t => t?.type === "mouse" || t?.type === "double-click";
  return preset.kind !== "gamepad" && (preset.buttons.some(mouse) || preset.dpad.some(mouse) || preset.sticks.some(s => ["mouse", "scroll"].includes(s.mode) || mouse(s.doubleTap) || s.mode === "keys" && s.directions.some(mouse)));
}
// What each phone control does under a key layout, as the short captions a gamepad view prints
// beside the controls (the phone's own A/B swap included: `map` is the seat's button map, where
// output button j comes from phone button map[j]). A gamepad layout prints nothing.
const CAPTION_IDS = ["face.south", "face.east", "face.west", "face.north", "shoulder.left", "shoulder.right", "trigger.left", "trigger.right", "menu.select", "menu.start"];
const SHORT = { "Left Ctrl": "Ctrl", "Right Ctrl": "Ctrl", "Left Shift": "Shift", "Right Shift": "Shift", "Left Alt": "Alt", "Right Alt": "Alt", Escape: "Esc", Backspace: "Bksp", "Left click": "Click", "Right click": "R-click", "Middle click": "M-click", "Double click": "Dbl-click" };
const short = (target) => { const name = targetLabel(target); return SHORT[name] || name; };
function crossCaption(directions) {
  const codes = directions.map((t) => (t?.type === "key" ? t.code : "")).join();
  if (codes === "ArrowUp,ArrowDown,ArrowLeft,ArrowRight") return "Arrows";
  if (codes === "KeyW,KeyS,KeyA,KeyD") return "WASD";
  const set = directions.filter(Boolean).map(short);
  return set.length ? set.join(" ") : null;
}
export function presetCaptions(preset, map = Array.from({ length: 16 }, (_, i) => i)) {
  if (!preset || preset.kind === "gamepad") return null;
  const from = (k) => { const j = map.indexOf(k); return j < 0 ? null : j; };
  const out = {};
  CAPTION_IDS.forEach((id, k) => { const j = from(k), t = j === null ? null : preset.buttons[j]; if (t) out[id] = short(t); });
  // The D-pad: phone buttons 12-15 send the layout's directions (after the seat's map).
  const dpad = crossCaption([12, 13, 14, 15].map((k) => { const j = from(k); return j === null || j < 12 ? null : preset.dpad[j - 12]; }));
  if (dpad) out.dpad = dpad;
  for (const [i, side] of [[0, "left"], [1, "right"]]) {
    const stick = preset.sticks[i];
    const name = stick?.mode === "mouse" ? "Mouse" : stick?.mode === "scroll" ? "Scroll" : stick?.mode === "keys" ? crossCaption(stick.directions) : null;
    const index = from(10 + i), tap = index === null ? null : index < 12 ? preset.buttons[index] : preset.dpad[index - 12];
    const caption = [name, tap ? "Tap " + short(tap) : null, stick?.doubleTap ? "2× " + short(stick.doubleTap) : null].filter(Boolean).join(" · ");
    if (caption) out["stick." + side] = caption;
  }
  return Object.keys(out).length ? out : null;
}

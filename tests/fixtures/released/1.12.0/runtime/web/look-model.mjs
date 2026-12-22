// These IDs are the existing phone settings wire, shared by the bridge and studio.
export const FREE_FINISHES = new Set(["classic", "classic_dual", "graphite", "snow", "brick"]);
export const FINISHES = ["classic", "graphite", "snow", "brick", "neon", "crystal", "afterglow", "indigo", "super-purple", "eight-bit", "cube", "spice", "robot-white", "midnight-six", "swirl", "red-visor", "arcade", "atomic", "ice", "fire", "jungle", "smoke", "mint", "bubblegum", "lavender", "peach", "gold", "chrome", "split-neon", "woodgrain", "carbon", "camo", "galaxy", "lava", "synthwave", "aurora", "rainbow"];
export const finishName = id => id === "classic_dual" ? "Classic, two sticks" : id === "eight-bit" ? "Eight-Bit" : id.split("-").map(w => w[0]?.toUpperCase() + w.slice(1)).join(" ");
export const isColourKey = id => /^(?:(?:custom|controller|shell|lcd|button|accent|background|text)-colou?r|colou?r-(?:controller|shell|lcd|buttons|accent|background|text))$/.test(id);
export function proSetting(id, value) {
  if (isColourKey(id)) return true;
  if (id === "finish") return !FREE_FINISHES.has(value);
  if (["effects", "pixel-fx"].includes(id)) return !["off", "none", "0"].includes(value);
  if (["button-sound", "sound-pack"].includes(id)) return !["off", "click", "retro", "default"].includes(value);
  return false;
}
export function settingsKeys(value) {
  if (value === undefined) return null;
  if (!Array.isArray(value) || value.length > 64 || value.some(k => typeof k !== "string" || !/^[a-z][a-z0-9-]{0,31}$/.test(k)) || new Set(value).size !== value.length) throw new Error("Invalid settings keys.");
  return [...value];
}
export function supportedSettings(rows, keys) {
  return (rows || []).filter(row => keys ? keys.includes(row.id) : true);
}

// Older native apps filter their settings report to choices they already permit. Preserve that
// contract on an encrypted direct link; it grants no desktop entitlement or unreported choice.
export function legacySettingAllowed(phone, id, value) {
  return phone.pro == null && phone.settingsKeys == null &&
    (phone.inApp || ["ios", "android"].includes(phone.app?.platform)) &&
    (phone.secure ?? phone.ws?.secure) && !(phone.remote ?? phone.ws?.remote) &&
    phone.settings?.some(row => row.id === id && (row.type === "color" ? /^#[a-f0-9]{6}$/i.test(value) : row.options.some(([v]) => v === value)));
}

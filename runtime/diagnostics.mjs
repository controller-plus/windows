// Saying what is happening on this computer: short codes, a log of connection steps, Connection
// details and Report a problem.
//
// The codes are the shared table's (SDK docs/status-codes.md): one meaning on every platform,
// worded here from the computer's side. Only codes the desktop can see are listed; it adds none.
// Every line of text below is fixed or built from fixed words and numbers: nothing a phone, a
// service, an OS error, a profile or a saved pairing supplies ever enters the log or the report.
import os from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

// code: [level, what happened, what to do]
export const CODES = Object.freeze({
  S3: ["warning", "A phone tried a join code that is no longer valid.", "Scan the code shown on this computer now."],
  J1: ["info", "This phone is waiting for you to let it in.", "Check the code on its screen, then click Let in."],
  J2: ["info", "You removed this phone.", "It can join again by scanning this computer's code."],
  J3: ["info", "This computer forgot this phone.", "It can pair again by scanning this computer's code."],
  J5: ["warning", "A phone could not join: all 8 seats are in use.", "Remove a phone that is not here, then scan the code again."],
  L4: ["info", "Connected through controller.plus, not directly on this Wi-Fi.", "Gamepad buttons work. Trackpad, Keyboard and the deck need the phone app on this computer's Wi-Fi."],
  N3: ["warning", "This phone disconnected. Its seat is kept for 5 minutes.", "Keep Controller+ open on the phone. It reconnects by itself."],
  N4: ["warning", "This phone's connection is slow.", "Move closer to the router, or switch the phone from mobile data to Wi-Fi."],
  R1: ["info", "Linked to controller.plus. Phones on other networks can connect.", "Nothing to do."],
  R2: ["info", "Connecting to controller.plus.", "Phones on this Wi-Fi can connect meanwhile."],
  R3: ["warning", "The link to controller.plus dropped. Reconnecting.", "Phones on this Wi-Fi keep playing. Check this computer's internet."],
  R4: ["error", "Cannot reach controller.plus.", "Check this computer's internet. Controller+ keeps trying; phones on this Wi-Fi still work."],
  R5: ["info", "The link to controller.plus is off.", "Phones on this Wi-Fi can connect. Phones on other networks cannot."],
  D1: ["warning", "This computer does not let Controller+ press keys or move the pointer yet.", "Allow Controller+ in System Settings › Privacy & Security › Accessibility."],
  D2: ["info", "This computer cannot create a gamepad, so gamepad buttons do nothing.", "Choose keys for those buttons. Keys and the mouse work."],
  D3: ["error", "Computer input stopped.", "Quit and reopen Controller+."],
  D5: ["warning", "This phone is waiting for you to allow the mouse and keyboard.", "Click Allow on this phone's page."],
  D6: ["info", "Trackpad, Keyboard and the deck need a direct connection.", "Open the Controller+ app on this computer's Wi-Fi and scan this computer's code."],
  V1: ["warning", "This phone's Controller+ is too old for this mode.", "Update Controller+ on the phone."],
});
// What to do differs by computer for the input codes; each code keeps its one shared meaning.
// Windows needs no permission for keys and the mouse, and makes gamepads through the bundled Xbox
// controller driver; Linux makes gamepads, keys and the mouse all through /dev/uinput.
const OS_ACTIONS = {
  Windows: {
    D1: "Quit and reopen Controller+. Windows needs no setting for keys and the mouse.",
    D2: "Install the Xbox controller driver from the studio, or choose keys for those buttons. Keys and the mouse work.",
  },
  Linux: {
    D1: "Allow your user account to use /dev/uinput (the studio shows the commands), then reopen Controller+.",
    D2: "Allow your user account to use /dev/uinput (the studio shows the commands), then reopen Controller+. Or choose keys for those buttons.",
  },
};
const OTHER_OS = { D1: "Allow Controller+ in this computer's input settings, then reopen Controller+." };
/** One code as shown: its level, what happened and what to do (with this computer's steps). */
export function codeInfo(code, system = "macOS") {
  if (!Object.hasOwn(CODES, code)) return null;
  const [level, text, action] = CODES[code];
  return { code, level, text, action: OS_ACTIONS[system]?.[code] || system !== "macOS" && OTHER_OS[code] || action };
}
// The runtime's own problem words (bridge inputProblem) and the shared code each one means.
export const PROBLEM_CODES = Object.freeze({ disconnected: "N3", helper: "D3", accessibility: "D1", system: "D1", uinput: "D1", direct: "D6", "layout-approval": "D5", "system-approval": "D5", gamepad: "D2", "old-app": "V1" });
export const relayCode = (state) => ({ ready: "R1", connecting: "R2", renewing: "R2", reconnecting: "R3", error: "R4", off: "R5" })[state] || null;
const ORDER = { error: 0, warning: 1, info: 2 };
const byLevel = (a, b) => ORDER[CODES[a][0]] - ORDER[CODES[b][0]];

/** The codes for one phone, worst first, from its row in the studio's state. */
export function phoneCodes(p) {
  if (!p || p.kicked) return [];
  if (!p.connected) return ["N3"];
  if (p.approved === false) return ["J1"];
  const out = new Set();
  const problem = PROBLEM_CODES[p.inputProblem?.code];
  if (problem) out.add(problem);
  if (p.remote) out.add("L4");
  if (Number.isFinite(p.pingMs) && p.pingMs >= 150) out.add("N4");
  return [...out].sort(byLevel);
}
/** The computer's own codes: its input helper, gamepads and the link to controller.plus. */
export function computerCodes(backend = {}, remote = {}) {
  const out = [];
  if (["stopped", "unavailable"].includes(backend.phase)) out.push("D3");
  if (backend.phase === "ready" && backend.os && !backend.gamepadAvailable) out.push("D2");
  const relay = relayCode(remote.state);
  if (relay) out.push(relay);
  return out.sort(byLevel);
}

// How a phone reached this computer, in words.
export const ROUTE_TEXT = Object.freeze({ local: "Directly on this Wi-Fi", lan: "Through controller.plus, then across this network", p2p: "Through controller.plus, then peer to peer", turn: "Through controller.plus and a nearby relay", relay: "Through the controller.plus server" });
const routeOf = (p) => p.remote ? (Object.hasOwn(ROUTE_TEXT, p.route) && p.route !== "local" ? p.route : "relay") : "local";
const APP_TEXT = { ios: "iPhone app", android: "Android app", web: "phone browser" };
const appText = (app) => (APP_TEXT[app?.platform] || "unknown app") + (/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(app?.version || "") ? " " + app.version : "");
const playerOf = (p) => /^p[1-8]$/.test(p.id) ? Number(p.id.slice(1)) : null;
const NETWORKS = ["wifi", "cellular", "ethernet", "other", "unknown"];
const NETWORK_TEXT = { wifi: "Wi-Fi", cellular: "mobile data", ethernet: "Ethernet", other: "other network", unknown: "unknown network" };
// Connection errors are reported by kind, never by message (which can carry addresses or text a
// service chose).
export const ERROR_TEXT = Object.freeze({ ECONNREFUSED: "the connection was refused", ENOTFOUND: "the address was not found", EAI_AGAIN: "the address lookup failed", ETIMEDOUT: "the connection timed out", ECONNRESET: "the connection was reset", ENETUNREACH: "the network is unreachable", EHOSTUNREACH: "the server is unreachable", CERT: "the server's certificate was not accepted", TimeoutError: "the connection timed out", AbortError: "the connection was cancelled", HTTP: "the server answered with an error", computer_in_use: "this computer's remembered address is in use" });
export function errorKind(error) {
  const keys = [error?.cause?.code, error?.code, error?.name];
  const found = keys.find((key) => Object.hasOwn(ERROR_TEXT, key));
  if (found) return found;
  if (keys.some((key) => typeof key === "string" && /CERT|SSL|TLS/i.test(key))) return "CERT";
  return null;
}

/** Up to 200 timestamped steps, kept in memory only. */
export function createConnectionLog({ clock = Date.now, capacity = 200, onEntry = () => {} } = {}) {
  const entries = [];
  let serial = 0;
  return {
    /** code may be "" for a step without a code; text must be fixed words and numbers. */
    add(code, text, player = null) {
      if (code && !Object.hasOwn(CODES, code)) return;
      const entry = { id: ++serial, at: new Date(clock()).toISOString(), code: code || "", level: code ? CODES[code][0] : "info", text: String(text).slice(0, 240), ...(Number.isInteger(player) ? { player } : {}) };
      entries.push(entry);
      if (entries.length > capacity) entries.splice(0, entries.length - capacity);
      try { onEntry(entry); } catch {}
    },
    read: () => entries.map((e) => ({ ...e })),
  };
}

/**
 * Watches the studio's state and writes what changed to the log: phones joining, leaving, being
 * let in, changing route or gaining a code; computer input; the link to controller.plus.
 * onCode(code, route) is told each code the moment it appears.
 */
export function createStateWatcher(log, { onCode = () => {}, onJoin = () => {} } = {}) {
  let computer = null;
  const phones = new Map();
  function watch({ players = [], backend = {}, remote = {} }) {
    const next = { helper: backend.phase, gamepad: !!backend.gamepadAvailable, relay: remote.state || "off", codes: computerCodes(backend, remote) };
    if (!computer || computer.helper !== next.helper) {
      if (next.helper === "ready") log.add("", computer && ["stopped", "unavailable"].includes(computer.helper) ? "Computer input is back." : "Computer input is ready.");
      else if (["stopped", "unavailable"].includes(next.helper)) log.add("D3", "Computer input stopped. Quit and reopen Controller+.");
      else if (next.helper === "starting") log.add("", "Starting computer input.");
    }
    if (next.helper === "ready" && backend.os && (!computer || computer.helper !== "ready" || computer.gamepad !== next.gamepad))
      log.add(next.gamepad ? "" : "D2", next.gamepad ? "This computer can create gamepads." : "This computer cannot create a gamepad. Gamepad buttons do nothing; keys and the mouse work.");
    // The link starts "off" for a moment at launch; it is logged from its first real state.
    if (computer ? computer.relay !== next.relay || remote.attempt !== computer.attempt && next.relay === "error" : next.relay !== "off") {
      const code = relayCode(next.relay) || "R5", error = ERROR_TEXT[remote.errorKind];
      log.add(code, CODES[code][1] + (next.relay === "error" && error ? " Last try: " + error + "." : "") + (next.relay === "error" && Number.isInteger(remote.attempt) && remote.attempt > 0 ? " Attempt " + remote.attempt + "." : ""));
    }
    for (const code of next.codes) if (!computer?.codes.includes(code)) onCode(code, null);
    computer = { ...next, attempt: remote.attempt };
    const seen = new Set();
    for (const p of players) {
      const player = playerOf(p);
      if (player === null) continue;
      seen.add(p.id);
      const before = phones.get(p.id), route = routeOf(p), codes = phoneCodes(p);
      const now = { connected: !!p.connected, approved: p.approved !== false, route, codes };
      const where = route === "local" ? "directly on this Wi-Fi" : ROUTE_TEXT[route].charAt(0).toLowerCase() + ROUTE_TEXT[route].slice(1);
      const via = route === "local" ? "" : "L4";
      if (!before) {
        if (now.connected) { log.add(via, `Player ${player} joined (${appText(p.app)}) ${where}.`, player); if (now.approved) onJoin(route, p.app?.platform); }
        if (now.connected && !now.approved) log.add("J1", `Player ${player} is waiting for you to let it in.`, player);
      } else {
        if (!before.connected && now.connected) { log.add(via, `Player ${player} came back ${where}.`, player); if (now.approved) onJoin(route, p.app?.platform); }
        if (before.connected && !now.connected) log.add("N3", `Player ${player} disconnected. Its seat is kept for 5 minutes.`, player);
        if (before.connected && now.connected && !before.approved && now.approved) { log.add("", `Player ${player} was let in.`, player); onJoin(route, p.app?.platform); }
        if (before.connected && now.connected && before.route !== route) log.add(via, `Player ${player} now connects ${where}.`, player);
      }
      if (now.connected && now.approved) {
        // L4 is in the join and route lines above; N3 and J1 have their own lines.
        for (const code of codes) if (!before?.codes.includes(code) && !["N3", "J1", "L4"].includes(code))
          log.add(code, `Player ${player}: ${CODES[code][1]}` + (code === "N4" ? ` (${Math.round(p.pingMs)} ms)` : ""), player);
        for (const code of before?.codes || []) if (!codes.includes(code) && ["D1", "D2", "D3", "D5", "D6", "V1"].includes(code) && before.connected && before.approved)
          log.add("", `Player ${player}: this is fixed (${code}).`, player);
      }
      for (const code of codes) if (!before?.codes.includes(code)) onCode(code, route);
      phones.set(p.id, now);
    }
    for (const id of [...phones.keys()]) if (!seen.has(id)) {
      phones.delete(id);
      log.add("", `Player ${playerOf({ id })}'s seat is free again.`, playerOf({ id }));
    }
  }
  /** A phone the owner removed: its own line was written; its seat leaves without another. */
  watch.forget = (id) => { phones.delete(id); };
  return watch;
}

let osVersion;
function systemVersion(platform) {
  if (osVersion) return osVersion;
  if (platform === "darwin") {
    const result = spawnSync("/usr/bin/sw_vers", [], { encoding: "utf8", timeout: 1500 });
    const version = result.stdout?.match(/^ProductVersion:\s*(\d+(?:\.\d+){1,3})\s*$/m)?.[1];
    const build = result.stdout?.match(/^BuildVersion:\s*([A-Za-z0-9]{1,24})\s*$/m)?.[1];
    if (version) return osVersion = "macOS " + version + (build ? ` (${build})` : "");
  }
  const clean = (text) => String(text).replace(/[^\w.\- ()/]/g, "").replace(/\s+/g, " ").trim().slice(0, 40);
  if (platform === "win32") {
    // Windows 11 still calls itself 10.0; its builds start at 22000. A server says so in the registry.
    const build = Number(String(os.release()).split(".")[2]);
    let kind = null;
    try {
      const result = spawnSync(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "reg.exe"), ["query", "HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion", "/v", "InstallationType"], { encoding: "utf8", timeout: 1500, windowsHide: true });
      kind = result.stdout?.match(/InstallationType\s+REG_SZ\s+(\w+)/)?.[1] || null;
    } catch {}
    if (Number.isInteger(build) && build > 0) return osVersion = (kind === "Server" ? "Windows Server" : build >= 22000 ? "Windows 11" : "Windows 10") + ` (build ${build})`;
  }
  if (platform === "linux") {
    // The distribution's own name (/etc/os-release), then the kernel.
    let name = null;
    try { name = readFileSync("/etc/os-release", "utf8").match(/^PRETTY_NAME="?([^"\n]*)"?$/m)?.[1] || null; } catch {}
    return osVersion = (name ? clean(name) + ", " : "") + "Linux " + clean(os.release());
  }
  return osVersion = ({ win32: "Windows", linux: "Linux" }[platform] || "Other") + " " + String(os.release()).replace(/[^\w.\- ()]/g, "").slice(0, 40);
}
const privateAddress = (a) => typeof a === "string" && /^(10\.\d{1,3}|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}$/.test(a) ? a : null;
const integer = (v) => Number.isSafeInteger(v) && v >= 0 ? v : null;

/**
 * Everything Connection details and Report a problem show, as an explicit list of fields: never a
 * copy of the runtime's objects. No phone or profile names, pairing data, links, tokens, typed
 * keys, public addresses or install IDs can enter it.
 */
// Windows: the bundled Xbox controller driver (ViGEmBus), its last setup, and whether Windows sees
// a Controller+ controller through XInput. Fixed words and numbers only.
const DRIVER_STATES = ["ready", "missing", "unavailable", "incompatible"];
const SETUP_STATES = ["installing", "restart-required", "finished", "failed"];
function windowsDriver(backend) {
  const check = backend.controllerCheck;
  return {
    state: DRIVER_STATES.includes(backend.vigemBus) ? backend.vigemBus : "unknown",
    setup: SETUP_STATES.includes(backend.driverInstall) ? backend.driverInstall : null,
    setupCode: Number.isSafeInteger(backend.driverExitCode) ? backend.driverExitCode : null,
    seen: !check ? "not checked" : check.confirmed === true ? "yes" : "no",
    players: check?.confirmed === true && Array.isArray(check.players) ? check.players.map((p) => Number.isInteger(p?.slot) && p.slot >= 0 && p.slot < 4 ? p.slot + 1 : null).filter((n) => n !== null) : [],
  };
}
// Linux: the session type, and whether live typing and app-following pages work (both need X11).
function linuxSession(backend, env) {
  const type = String(env.XDG_SESSION_TYPE || "").toLowerCase();
  return {
    type: ["x11", "wayland", "tty"].includes(type) ? type : env.WAYLAND_DISPLAY ? "wayland" : env.DISPLAY ? "x11" : "unknown",
    typing: backend.textInput !== false,
    followsApps: backend.frontAppSupported === true ? true : backend.frontAppSupported === false ? false : null,
  };
}

export function diagnosticSnapshot({ players = [], backend = {}, remote = {}, local = {}, entries = [], build = {}, platform = process.platform, clock = Date.now, env = process.env }) {
  const system = backend.os || { darwin: "macOS", win32: "Windows", linux: "Linux" }[platform] || "macOS";
  const relay = relayCode(remote.state) || "R5";
  return {
    at: new Date(clock()).toISOString(),
    app: { version: /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(build.version || "") ? build.version : "development", channel: ["direct", "steam", "store", "development"].includes(build.channel) ? build.channel : "development" },
    system: { os: systemVersion(platform), arch: ["arm64", "x64", "ia32", "arm"].includes(process.arch) ? process.arch : "other", cpu: String(os.cpus()[0]?.model || "unknown").replace(/[^\w.@()\- ]/g, "").replace(/\s+/g, " ").trim().slice(0, 60) },
    computer: {
      codes: computerCodes(backend, remote).map((code) => codeInfo(code, system)),
      input: ["starting", "ready", "unavailable", "stopped", "test"].includes(backend.phase) ? backend.phase : "unknown",
      keys: system !== "macOS" && backend.systemAvailable === false ? "not allowed by this computer" : backend.systemEnabled === true ? "allowed" : players.some((p) => p.connected && PROBLEM_CODES[p.inputProblem?.code] === "D1") ? "not allowed by this computer" : "not in use",
      gamepad: !!backend.gamepadAvailable,
      relay: { code: relay, state: ["off", "connecting", "renewing", "reconnecting", "ready", "error"].includes(remote.state) ? remote.state : "off", attempt: integer(remote.attempt), error: ERROR_TEXT[remote.errorKind] || null, otherNetworks: remote.state === "ready" },
      local: { address: privateAddress(local.address), port: integer(local.port), securePort: integer(local.securePort) },
      ...(system === "Windows" ? { driver: windowsDriver(backend) } : {}),
      ...(system === "Linux" ? { session: linuxSession(backend, env) } : {}),
    },
    phones: players.filter((p) => playerOf(p) !== null).map((p) => ({
      player: playerOf(p),
      connected: !!p.connected,
      approved: p.approved !== false,
      route: routeOf(p),
      routeText: ROUTE_TEXT[routeOf(p)],
      app: appText(p.app),
      network: NETWORKS.includes(p.network) ? NETWORK_TEXT[p.network] : "unknown network",
      pingMs: Number.isFinite(p.pingMs) ? Math.max(0, Math.round(p.pingMs)) : null,
      mode: ["gamepad", "trackpad", "keyboard", "deck"].includes(p.mode) ? p.mode : "gamepad",
      codes: phoneCodes(p).map((code) => codeInfo(code, system)),
    })).sort((a, b) => a.player - b.player),
    entries: entries.slice(-200).map((e) => ({ at: e.at, code: Object.hasOwn(CODES, e.code) ? e.code : "", level: e.level, text: e.text, ...(Number.isInteger(e.player) ? { player: e.player } : {}) })),
  };
}

const MODE_TEXT = { gamepad: "Controller", trackpad: "Trackpad", keyboard: "Keyboard", deck: "Button deck" };
const DRIVER_TEXT = { ready: "installed", missing: "not installed", unavailable: "installed but not answering", incompatible: "not supported by this Windows", unknown: "unknown" };
const SETUP_TEXT = { installing: "running", "restart-required": "finished, restart Windows to complete it", finished: "finished", failed: "did not finish" };
/** The Windows driver in one line: state, last setup, and whether Windows sees the controller. */
export function driverLine(v) {
  const seen = v.seen === "yes" ? "yes" + (v.players.length ? " (XInput player " + v.players.join(", ") + ")" : "") : v.seen === "no" ? "not yet" : "not checked";
  return `Xbox controller driver: ${DRIVER_TEXT[v.state] || "unknown"}` + (v.setup ? `; last setup ${SETUP_TEXT[v.setup]}${v.setupCode !== null ? " (code " + v.setupCode + ")" : ""}` : "") + `; Windows sees the controller: ${seen}`;
}
const SESSION_TEXT = { x11: "X11", wayland: "Wayland", tty: "text console", unknown: "unknown" };
/** The Linux session in one line: live typing and app-following pages need X11. */
export function sessionLine(v) {
  // In an X11 session the reason is the desktop itself: its window manager does not name the active window.
  const x11 = v.type === "x11";
  return `Linux session: ${SESSION_TEXT[v.type] || "unknown"}; live typing: ${v.typing ? "available" : x11 ? "not available" : "needs an X11 session"}; deck pages follow apps: ${v.followsApps === true ? "yes" : v.followsApps === false ? (x11 ? "no, this desktop does not say which window is active" : "needs an X11 session") : "not checked"}`;
}
const line = (c) => `${c.code} · ${c.text} ${c.action}`.trim();
/** The text of a problem report: prompts first, then details the person can edit or delete. */
export function problemReport(d) {
  // The subject names the worst code anywhere: the computer's or a phone's.
  const current = [...d.computer.codes, ...d.phones.flatMap((p) => p.codes)].filter((c) => c.level !== "info").sort((a, b) => ORDER[a.level] - ORDER[b.level])[0];
  const subject = `Controller+ desktop ${d.app.version} problem` + (current ? " · " + current.code : "");
  const r = d.computer.relay;
  const body = [
    "What happened?", "", "", "What did you expect?", "", "", "Steps to make it happen:", "1. ", "",
    "Please attach screenshots or a screen recording if you can.", "",
    "--- Details below (you can edit or delete them) ---",
    d.app.version === "development" ? "App: Controller+ desktop, a development copy" : `App: Controller+ desktop ${d.app.version} (${{ direct: "download from controller.plus", steam: "Steam", store: "app store", development: "development copy" }[d.app.channel]})`,
    `System: ${d.system.os}, ${d.system.arch}, ${d.system.cpu}`,
    `Computer input: ${d.computer.input}; keys and mouse: ${d.computer.keys}; gamepads: ${d.computer.gamepad ? "available" : "not available"}`,
    `controller.plus link: ${r.code} · ${r.state}${r.attempt ? ", attempt " + r.attempt : ""}${r.error ? ", last error: " + r.error : ""}`,
    `This computer: ${d.computer.local.address || "address not shown"}, port ${d.computer.local.port ?? "off"}, app port ${d.computer.local.securePort ?? "off"}`,
    ...(d.computer.driver ? [driverLine(d.computer.driver)] : []),
    ...(d.computer.driver?.setup ? ["The driver setup log is saved as windows-driver\\install.log in Controller+'s data folder."] : []),
    ...(d.computer.session ? [sessionLine(d.computer.session)] : []),
    ...d.computer.codes.filter((c) => c.level !== "info").map(line),
    "", "Phones (names left out):",
    ...(d.phones.length ? d.phones.map((p) => `Player ${p.player}: ${p.connected ? "connected" : "disconnected"}${p.approved ? "" : ", waiting to be let in"}; ${p.routeText.charAt(0).toLowerCase() + p.routeText.slice(1)}; ${p.app}; ${p.network}; ${p.pingMs === null ? "ping unknown" : p.pingMs + " ms"}; ${MODE_TEXT[p.mode]}${p.codes.length ? "; " + p.codes.map((c) => c.code).join(", ") : ""}`) : ["No phones."]),
    "", "Recent steps (UTC):",
    ...(d.entries.length ? d.entries.map((e) => `${e.at.slice(11, 23)} ${e.code ? e.code + " · " : ""}${e.text}`) : ["No steps recorded."]),
  ].join("\n");
  // Mail apps take a limited link: the email draft carries the most recent steps, Copy carries all.
  let mailBody = body;
  const encoded = (text) => encodeURIComponent(text).length;
  if (encoded(mailBody) > 7000) {
    const head = body.split("\nRecent steps (UTC):\n")[0], steps = body.split("\nRecent steps (UTC):\n")[1]?.split("\n") || [];
    while (steps.length && encoded(head + "\nRecent steps (UTC), shortened; Copy details has every step:\n" + steps.join("\n")) > 7000) steps.shift();
    mailBody = head + "\nRecent steps (UTC), shortened; Copy details has every step:\n" + steps.join("\n");
  }
  return { to: "hello@controller.plus", subject, body, mailto: `mailto:hello@controller.plus?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(mailBody)}` };
}

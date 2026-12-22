import { TypingQueue } from './typing-queue.mjs';
import net from "node:net";
import http from "node:http";
import https from "node:https";
import crypto from "node:crypto";
import os from "node:os";
import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { WebSocketServer } from "ws";
import QRCode from "qrcode";
import {
  parseFrame,
  validateHello,
  applyInput,
  VERSION,
  MAX_FRAME_BYTES,
  joinURL,
  manifest as makeManifest,
} from "./sdk/src/protocol.mjs";
import { NEUTRAL, deadzone } from "./sdk/src/controls.mjs";
import { validateFeedback, KIND, decodeInput, decodePing, encodePong, frameKind, seqNewer } from "./sdk/src/host-tools.mjs";
import { installXboxDriver, windowsReport } from "./windows-driver.mjs";
import { createPresetStore, presetOutput, createStickTaps } from "./presets.mjs";
import { createDeckStore, validateChoice, validDeckId } from "./decks.mjs";
// The phone's deck and trackpad: the same builder the Deck editor previews with.
import { deckSurface, trackpadSurface, keyboardSurface } from "./web/deck-surface.mjs";
// Apps older than the surfaces release get an "update" note instead of a screen they cannot draw.
import { supportsSurfaces, viewFor } from "./sdk/src/surface.mjs";
import { run as runDeckAction, audioState } from "./deck-actions.mjs";
import { steamLibrary } from "./steam.mjs";
import { installedApps, appIcon } from "./apps.mjs";
import { validId, presetCaptions, effectivePreset, layoutUsesMouse, supportedKeys } from "./web/preset-model.mjs";
import { createDeckServices } from "./deck-services.mjs";
import { createDeckAPI } from "./deck-api.mjs";
import { memoryPhoneSettings } from "./phone-settings.mjs";
import { enrichDeckSurface } from "./deck-live.mjs";
import { remoteInput, sameInput } from "./remote.mjs";
import { PointerFeel, ScrollFeel } from "./pointer-feel.mjs";

// 128-bit secrets (22 characters): far beyond guessing, and a less dense QR code. Every client
// accepts 20 to 128 characters.
const token = () => crypto.randomBytes(16).toString("base64url");
const equal = (a, b) =>
  typeof a === "string" &&
  typeof b === "string" &&
  Buffer.byteLength(a) === Buffer.byteLength(b) &&
  crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
export { pickLocalAddress, localAddress } from "./local-address.mjs";
import { localAddress } from "./local-address.mjs";
const mime = {
  ".html": "text/html; charset=utf-8",
  ".mjs": "text/javascript",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".wav": "audio/wav",
};
const SYSTEM_KEYS = new Set([
  "Space",
  "Enter",
  "Escape",
  "Backspace",
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "MediaPlayPause",
  "MediaNext",
  "MediaPrevious",
  "VolumeUp",
  "VolumeDown",
  "VolumeMute",
]);
// A controller's own settings, as it describes them: rows of { id, title, value, options:
// [[value, title], ...], help? }. Bounded (32 rows of 96 options: finishes are many), printable,
// and the value must be one of the options.
const SETTING_ID = /^[a-z][a-z0-9-]{0,31}$/;
const settingText = (v, max) => typeof v === "string" && v.length > 0 && v.length <= max && !/\p{C}/u.test(v);
// Printed letters for a remapped pad: physical face button i sends output j where buttons[j] === i.
const FACE_POSITIONS = ["face.south", "face.east", "face.west", "face.north"], FACE_NAMES = ["A", "B", "X", "Y"];
export function faceLabels(buttons) {
  const sent = FACE_POSITIONS.map((_, i) => buttons.indexOf(i));
  if (sent.every((j, i) => j === i) || sent.some((j) => j < 0 || j > 3)) return {};
  return { faceLabels: Object.fromEntries(FACE_POSITIONS.map((face, i) => [face, FACE_NAMES[sent[i]]])) };
}
function presetCaptionsView(preset, buttons) {
  const captions = presetCaptions(preset, buttons);
  return captions ? { captions } : {};
}
export function validSettings(rows) {
  if (!Array.isArray(rows) || rows.length > 32) return null;
  const out = [], ids = new Set();
  for (const r of rows) {
    if (!r || typeof r !== "object" || typeof r.id !== "string" || !SETTING_ID.test(r.id) || ids.has(r.id) || !settingText(r.title, 32) || !Array.isArray(r.options) || !r.options.length || r.options.length > 96) return null;
    const options = [];
    for (const o of r.options) {
      if (!Array.isArray(o) || o.length !== 2 || !settingText(o[0], 32) || !settingText(o[1], 48)) return null;
      options.push([o[0], o[1]]);
    }
    if (!options.some((o) => o[0] === r.value)) return null;
    ids.add(r.id);
    out.push({ id: r.id, title: r.title, value: r.value, options, ...(settingText(r.help, 160) ? { help: r.help } : {}) });
  }
  return out;
}
// Connection state is determined by ownership. A retained route and its
// candidate are one state until commit, cancellation or disposal consumes it.
export function desktopConnectionState(p) {
  if (p?.handoff) return "candidate";
  if (p?.ws?.readyState !== 1) return "disconnected";
  return p.ws.remote ? "remote" : "direct";
}
export function createCompanion({
  updates = null,
  port = 4320,
  host = "0.0.0.0",
  asset,
  helper,
  helperArgs = [],
  spawnHelper = spawn,
  onEvent = () => {},
  onJoinRequests = () => {},
  clock = Date.now,
  startHelper = true,
  tls = null,
  tlsPort = 0,
  renewIdentity = tls?.renew,
  allowedHostnames = [],
  platform = process.platform,
  installDriver = () => installXboxDriver({ asset, platform, directory: deckDirectory ? path.join(deckDirectory, "windows-driver") : undefined }),
  gamepadFallback = null,
  pairings = null,
  // Whether a new phone waits for the owner to let it in (the app passes its saved choice).
  phoneSettings = memoryPhoneSettings(),
  presets = createPresetStore(),
  decks = createDeckStore({ platform }),
  readSteamLibrary = steamLibrary,
  // The Deck editor's app picker: the installed apps, and a folder for their icons (null: none).
  readApps = installedApps,
  appIconCache = null,
  actionRunner = runDeckAction,
  actionExecFile,
  deckDirectory = null,
  deckServiceOptions = {},
  // Reaching this computer from other networks: (handlers) => controller (see remote.mjs).
  remote = null,
  WebSocketServerImpl = WebSocketServer,
  computer = {
    name: os.hostname().replace(/\.local$/i, "").slice(0, 48) || "Computer",
    os: { darwin: "macOS", win32: "Windows" }[process.platform] || "Linux",
  },
} = {}) {
  const ownerToken = token(),
    room = crypto.randomBytes(3).toString("hex").toUpperCase();
  let securePort = tlsPort;
  let joinToken = token(),
    monitorTimer = null,
    backend = {
      os: { darwin: "macOS", win32: "Windows", linux: "Linux" }[platform],
      gamepadAvailable: false,
      systemEnabled: false,
      phase: "starting",
    },
    child,
    expiry = clock() + 12 * 3600000;
  const seats = new Map(),
    clients = new Set(),
    failedPads = new Map();
  let nextSeat = 1;
  let closing = false, actionPending = Promise.resolve(), steamCache = null, appsCache = null;
  let trackpadOwner = null;
  let frontApp = {}, audio = {};
  let liveTimer = null, liveLast = 0, pendingActions = 0, audioChanged = false;
  // Sounds the helper says are playing (by sound file ID), so deleting their key stops them.
  const playingSounds = new Set();
  const deckServices = createDeckServices({ ...deckServiceOptions, directory: deckDirectory, platform, onChange: scheduleDeckViews });
  function scheduleDeckViews() {
    if (closing || liveTimer) return;
    liveTimer = setTimeout(() => {
      liveTimer = null; liveLast = Date.now();
      if (audioChanged) { audioChanged = false; broadcast(); }
      else for (const p of seats.values()) if (deckGranted(p) && assignedDeck(p)) send(p.ws, { type: "view", view: view(p) });
      for (const ws of clients) if (ws.role === "host") send(ws, { type: "deck-state", obs: deckServices.obs.state(), status: deckServices.obs.status(), values: deckValues() });
    }, Math.max(0, 250 - (Date.now() - liveLast)));
    liveTimer.unref();
  }
  let installingDriver = false;
  let remoteCtl = null;
  const hostPolicy = () => new Set([
    "localhost",
    "127.0.0.1",
    "[::1]",
    ...Object.values(os.networkInterfaces())
      .flat()
      .filter((x) => x?.family === "IPv4")
      .map((x) => x.address),
    os.hostname(),
    ...allowedHostnames,
  ]);
  let allowedHosts = hostPolicy();
  let certificate = tls ? new crypto.X509Certificate(tls.cert) : null;
  const keyPin = () => certificate ? crypto.createHash("sha256").update(certificate.publicKey.export({ type: "spki", format: "der" })).digest("base64url") : null;
  const covered = address => certificate && Date.parse(certificate.validFrom) <= Date.now() && Date.parse(certificate.validTo) > Date.now() &&
    !!(net.isIP(address) ? certificate.checkIP(address) : certificate.checkHost(address));
  const directAddress = () => { const address = localAddress(); return covered(address) && allowedHosts.has(address) ? address : null; };
  let identityRefresh = null, identityCheckedAt = 0, identityAddress = localAddress();
  async function refreshIdentity() {
    if (!tls || !renewIdentity || closing) return;
    if (identityRefresh) return identityRefresh;
    identityRefresh = (async () => {
      const address = localAddress();
      if (covered(address) && Date.parse(certificate.validTo) > Date.now() + 30 * 86400000) {
        allowedHosts = hostPolicy();
        if (identityAddress !== address) { identityAddress = address; broadcast(); }
        return;
      }
      const next = await renewIdentity();
      if (closing) return;
      const renewed = new crypto.X509Certificate(next.cert);
      if (!renewed.publicKey.export({ type: "spki", format: "der" }).equals(certificate.publicKey.export({ type: "spki", format: "der" })))
        throw new Error("Certificate renewal must keep this computer’s key.");
      // Install TLS and host policy before any view can publish the new address.
      secureServer.setSecureContext({ key: next.key, cert: next.cert });
      tls = next; certificate = renewed; allowedHosts = hostPolicy(); identityAddress = address;
      broadcast();
    })();
    try { await identityRefresh; } finally { identityRefresh = null; identityCheckedAt = clock(); }
  }
  const isLocal = (req) =>
    ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
  const allowedOrigin = (o) => {
    if (!o) return true;
    try {
      const u = new URL(o);
      return (
        ["http:", "https:"].includes(u.protocol) &&
        allowedHosts.has(u.hostname) &&
        [port, securePort].includes(
          Number(u.port || (u.protocol === "https:" ? 443 : 80)),
        )
      );
    } catch {
      return false;
    }
  };
  const send = (ws, data) => {
    return ws.readyState === 1 && ws.send(JSON.stringify({ v: 1, ...data })) !== false;
  };
  // Gamepads go to a fallback (OpenJoystickDriver on macOS) when this build may not create them.
  const fallback = gamepadFallback ? gamepadFallback((frame) => processNative(frame)) : null;
  let fallbackActive = false;
  function useFallback() {
    if (!fallback || fallbackActive) return false;
    fallbackActive = true;
    failedPads.clear();
    return true;
  }
  let helperBlocked = false;
  const native = (data) => {
    let accepted = !startHelper;
    if (fallbackActive && ["input", "neutral", "remove"].includes(data.type)) { fallback.handle(data); accepted = true; }
    else if (child?.stdin.writable && !child.stdin.destroyed)
      { if (!child.stdin.write(JSON.stringify(data) + "\n")) helperBlocked = true; accepted = true; }
    onEvent(data);
    return accepted;
  };
  const typingQueue = new TypingQueue({clock, enabled: () => !closing && !helperBlocked && backend.systemEnabled && (!startHelper || !!child?.stdin.writable && !child.stdin.destroyed), send: data => {
    // Utility pulses share the physical hold union, including holds acquired
    // while this command waited behind an edit. Only edits may bypass it.
    if (data.action === "tap" && heldKeys.has(data.key)) {
      queueMicrotask(() => typingQueue.acknowledge(data.typingId));
      return true;
    }
    native(data);
    if (!startHelper) queueMicrotask(() => typingQueue.acknowledge(data.typingId));
    return !helperBlocked;
  }});
  function typeCommand(p, data, work, fail) {
    if (helperBlocked || !typingQueue.submit(p.id, {type:"system",...data}, work)) {
      fail("helper_busy", "Typing stopped because the computer is busy. Reconnect to continue.", true);
      return false;
    }
    return true;
  }
  const manifest = () => ({
    ...makeManifest(
      {
        id: "Controller+.desktop",
        name: "Your computer",
        controls: { axes: 4, buttons: 16 },
        privateView: "gamepad",
      },
      `http://${localAddress()}:${port}`,
      room,
    ),
    policy: { allowOurRelay: false, desktopControl: true },
  });
  // The QR code is the local link first. When this computer has a relay room, the link carries it
  // compactly as relay=<room>~<token> (plus relayorigin when the relay is not controller.plus), so
  // an updated app that cannot reach the local address joins wss://<relay>/relay/ws instead.
  // Older apps and phone browsers ignore the extra fields.
  const qrLink = () => {
    const url = new URL(
      joinURL(`http://${(tls ? directAddress() : localAddress()) || "127.0.0.1"}:${port}`, room, joinToken),
    );
    const params = new URLSearchParams(url.hash.slice(1));
    if (tls && securePort) {
      params.set("tlsPort", String(securePort));
      params.set("pin", tls.fingerprint);
      params.set("key", keyPin());
    }
    const away = remoteCtl?.status().joinURL;
    if (away) {
      const link = new URL(away), fields = new URLSearchParams(link.hash.slice(1));
      params.set("relay", fields.get("room") + "~" + fields.get("token"));
      if (link.origin !== "https://controller.plus") params.set("relayorigin", link.origin);
    }
    url.hash = params.toString();
    return url.href;
  };
  // A phone that is not on this network: the same seat as a local one, reached through the relay
  // room. Its socket stand-in turns the frames the bridge sends into relay-room calls.
  function remoteSocket(rid) {
    return {
      remote: true,
      rid,
      readyState: 1,
      secure: false,
      local: false,
      lastView: "",
      send(raw) {
        let f;
        try {
          f = JSON.parse(raw);
        } catch {
          return;
        }
        if (f.type === "view") {
          const key = JSON.stringify(f.view);
          if (key === this.lastView) return;
          this.lastView = key;
          remoteCtl?.view(rid, f.view);
        } else if (f.type === "feedback") {
          const { v, type, ...frame } = f;
          return remoteCtl?.feedback(rid, frame) ?? false;
        }
        // Pings, welcomes and errors belong to the phone's own relay session.
      },
      close() {
        if (this.readyState === 3) return;
        this.readyState = 3;
        remoteCtl?.remove(rid);
      },
      terminate() {
        this.close();
      },
    };
  }
  // What a phone learns about this computer when it joins. With a relay address, a phone that
  // pairs can come back from any network (remote.mjs, computer join).
  function computerInfo() {
    const s = remoteCtl?.status();
    return s?.computer ? { ...computer, relay: { origin: s.origin, id: s.computer } } : computer;
  }
  // Left, right and middle click on every platform's helper.
  const presetMouseButtons = [0, 1, 2];
  const presetCatalog = () => ({ ...presets.snapshot(), mouseButtons: presetMouseButtons, supportedKeys: supportedKeys(backend), ...(backend.os ? { nativeAvailable: effectivePreset(presets.get("gamepad"), backend).kind === "gamepad" } : {}) });
  const activePreset = (p) => effectivePreset(presets.resolve(p.profile), backend);
  function inputProblem(p) {
    if (!p.ws) return { code: "disconnected", text: "Reconnect this phone to continue.", hint: "Reconnect to your computer." };
    if (!p.approved) return null;
    const choice = controllerChoice(p), mapped = choice.kind === "gamepad" && activePreset(p).kind !== "gamepad";
    if (["stopped", "unavailable"].includes(backend.phase)) return { code: "helper", text: "Computer input stopped. Reopen Controller+ to reconnect the input helper.", hint: "Reopen Controller+ on your computer." };
    if ((mapped || choice.kind !== "gamepad") && backend.os === "macOS" && !backend.systemEnabled)
      return { code: "accessibility", text: "macOS has not allowed Controller+ to press keys or move the pointer.", hint: "Allow Controller+ in Accessibility on your Mac." };
    if (mapped && layoutUsesMouse(activePreset(p))) {
      if (!p.ws.secure || p.ws.remote) return { code: "direct", text: "This layout needs an encrypted direct connection. Open the phone app on this Wi-Fi and scan this computer's code.", hint: "Mouse needs an encrypted direct connection on this Wi-Fi." };
      if (!p.layoutApproved && !p.presetMouseAllowed) return { code: "layout-approval", text: "Allow this layout to move the pointer and click. This phone joined automatically.", hint: "Allow this layout on your computer to use the mouse." };
    }
    if ((mapped || choice.kind !== "gamepad") && backend.os && !backend.systemEnabled) return { code: "system", text: "Computer input is unavailable. Check the input helper's permissions, then try again.", hint: "Check input permissions on your computer." };
    if (choice.kind !== "gamepad" && !supportsSurfaces(p.app)) return { code: "old-app", text: "Update Controller+ on this phone to use this control.", hint: "Update Controller+ on this phone." };
    if (p.systemRequested && !p.systemAllowed) return { code: "system-approval", text: "This phone is asking for mouse, keyboard and media control. Allow it below.", hint: "Allow mouse, keyboard and media on your computer." };
    return null;
  }
  const controllerChoice = p => p.pairingId ? decks.choiceFor(p.pairingId) : p.controller;
  const localController = p => !!p.ws?.secure && !p.ws.remote && !p.kicked && controllerChoice(p).kind !== "gamepad";
  const deckGranted = p => localController(p) && (controllerChoice(p).kind === "deck" || backend.systemEnabled && (controllerChoice(p).kind !== "keyboard" || backend.textInput !== false));
  // Relative helpers already use the OS's acceleration. Only an explicit
  // position-posting capability enables our physical trackpad conversion.
  const positionTrackpad = () => backend.pointerMode === "position";
  function cancelTrackpad(p, emit = true) {
    const frames = p.trackpadFeel?.scroll.cancel() || [];
    if (emit) for (const frame of frames) native(frame);
    delete p.trackpadFeel;
    if (trackpadOwner === p) trackpadOwner = null;
  }
  function trackpad(p) {
    for (const other of seats.values())
      if (other !== p && other.controllerChange?.trackpad) release(other);
    if (trackpadOwner && trackpadOwner !== p) release(trackpadOwner);
    trackpadOwner = p;
    return p.trackpadFeel ||= { pointer: new PointerFeel(backend.trackpadFeel), scroll: new ScrollFeel(backend.trackpadFeel) };
  }
  const assignedDeck = p => controllerChoice(p).kind === "deck" ? decks.get(controllerChoice(p).deckId) : null;
  // Every change of a phone's deck page goes through here. Leaving a page retires the actions
  // started on it (a macro waiting out a delay), so coming back to the same page cannot revive them.
  function turnDeckPage(p, id) {
    if (p.deckPage === id) return;
    if (p.deckPage !== undefined) {
      // Only the deck's own actions belong to a page. The connection's ordered hand-over queue
      // does not: clearing it here left a relay-to-direct hand-over unfinished until new input.
      p.actionGeneration = (p.actionGeneration || 0) + 1;
      // A retired action's key-up will be refused, so let go of what it holds now. Only this
      // phone's deck contribution: a key another phone or control also holds stays down.
      if (p.deckKeys?.size || p.deckMouse?.size) { p.deckKeys = new Set(); p.deckMouse = new Set(); reconcile(); }
    }
    p.deckPage = id;
  }
  function currentPage(p, deck = assignedDeck(p)) {
    if (!deck) return null;
    if (!deck.pages.some(page => page.id === p.deckPage)) turnDeckPage(p, deck.pages[0].id);
    return deck.pages.find(page => page.id === p.deckPage);
  }
  function followApp(p) {
    const deck = assignedDeck(p); if (!deck) return;
    const field = { darwin: "mac", win32: "windows", linux: "linux" }[platform];
    const target = deck.pages.find(page => page.followApp?.[field] && (platform === "win32" ? page.followApp[field].toLowerCase() === frontApp.id?.toLowerCase() : page.followApp[field] === frontApp.id));
    if (target) { if (!p.followReturn) p.followReturn = currentPage(p, deck).id; turnDeckPage(p, target.id); }
    else if (p.followReturn) { turnDeckPage(p, p.followReturn); delete p.followReturn; currentPage(p, deck); }
  }
  const deckValues = () => Object.fromEntries(decks.list().map(d => [d.id, decks.values(d.id)]));
  const deckCatalog = () => ({ decks: decks.list(), choices: decks.choices(), values: deckValues() });
  // Proof identifies a pairing; only the current store can grant its seat approval.
  function approvePairing(p, pairingId) {
    if (!pairingId || !pairings?.key(pairingId)) return false;
    p.pairingId = pairingId;
    p.approved = true;
    return true;
  }
  function newSeat(name, pairingId) {
    const preset = presets.forPhone(pairingId);
    const slot = Array.from({ length: 8 }, (_, i) => i).find(
      (i) => ![...seats.values()].some((p) => p.slot === i),
    );
    // The phone shows its seat id as its player number ("p1" is Player 1), so a seat takes its
    // slot's number: a phone that comes back after its old seat expired is Player 1 again, not 2.
    let id = "p" + (slot + 1);
    while (seats.has(id)) id = "p" + nextSeat++;
    const p = {
      id,
      slot,
      pairingCode: String(crypto.randomInt(1000, 10000)),
      name: String(name || "Player")
        .replace(/[\x00-\x1f\p{Cf}]/gu, "")
        .slice(0, 24),
      profile: {
        mode: preset.kind === "gamepad" ? "gamepad" : preset.id,
        presetId: preset.id,
        // Phones send shaped input: tilt has its own dead zone and smoothing, a touch stick
        // rests at exactly zero, and games add their own stick dead zone. A second one here
        // swallowed small wheel and flight movements (a 20 degree turn lost a fifth of its
        // value), so it stays off unless the owner sets one through the profile API.
        deadzone: 0,
        invertY: false,
        buttons: Array.from({ length: 16 }, (_, i) => i),
      },
      controller: decks.choiceFor(pairingId),
      // A paired phone comes straight back; a new one waits for the owner when they ask.
      approved: !phoneSettings.askNewPhones,
      layoutApproved: presets.layoutApproved(pairingId),
      gameKeysAllowed: effectivePreset(preset, backend).kind !== "gamepad",
      systemAllowed: false,
      presetMouseAllowed: false,
      systemRequested: false,
      gamepadCreated: false,
      input: NEUTRAL(),
    };
    seats.set(id, p);
    if (pairingId) approvePairing(p, pairingId);
    return p;
  }
  const state = (owner = false) => ({
    type: "state",
    room: {
      id: room,
      name: "Your computer",
      players: [...seats.values()]
        .filter((p) => !p.kicked)
        .map((p) => ({
          id: p.id,
          name: p.name,
          connected: !!p.ws,
          approved: !!p.approved,
          systemAllowed: p.systemAllowed,
          presetMouseAllowed: p.presetMouseAllowed,
          layoutApproved: !!p.layoutApproved,
          inputProblem: inputProblem(p),
          effectivePresetId: activePreset(p).id,
          systemRequested: p.systemRequested,
          gameKeysAllowed: !!p.gameKeysAllowed,
          secure: !!p.ws?.secure,
          remote: !!p.remoteId,
          route: p.remoteId ? p.route || "relay" : "local",
          gamepadCreated: p.gamepadCreated,
          profile: p.profile,
          controller: controllerChoice(p),
          drawsScreens: supportsSurfaces(p.app),
          // The Controller+ app (where Pro is sold) or a phone browser.
          inApp: ["ios", "android"].includes(p.app?.platform),
          presetName: activePreset(p).name,
          pingMs: p.pingMs ?? null,
          ...(p.remoteConnection ? { connection: { ...p.remoteConnection }, reservedUntil: p.ws ? null : p.until } : {}),
          ...(owner ? { pairingCode: p.pairingCode, settings: p.settings || null } : {}),
        })),
    },
    game: null,
    tier: "local",
  });
  const surfaceOptions = p => ({ quick: p.surfaceFeatures?.includes("surface-quick"), live: p.surfaceFeatures?.includes("surface-keyboard-live"), flash: p.surfaceFlash || null });
  const view = (p) => {
    if (!p.approved)
      return { kind: "gamepad", title: computer.name, completeControls: true, labels: "standard", hint: "Waiting for " + computer.name + " to let you in.", desktop: true };
    // A paired phone on the relay can find this computer again after its LAN address changes.
    // The hint carries no credentials; the phone must still pin the computer's certificate.
    // The relay room's player id can differ from this computer's stable paired seat id.
    const address = directAddress();
    const direct = p.remoteId && p.pairingId && address && securePort
      ? { direct: { host: address, port: securePort }, playerId: p.id } : {};
    const unavailable = controllerChoice(p).kind !== "gamepad" && !deckGranted(p);
    const wanted = { deck: "The button deck", trackpad: "The trackpad", keyboard: "The keyboard" }[controllerChoice(p).kind] || "This controller";
    const fallbackNotice = unavailable ? { notice: { code: "D6", level: "info", text: p.ws?.remote || !p.ws?.secure
      ? "Using Gamepad. " + wanted + " needs a direct connection to this computer on the same Wi-Fi."
      : controllerChoice(p).kind === "keyboard" && backend.textInput === false
        ? "Using Gamepad. This computer cannot type text from the phone."
        : "Using Gamepad. Allow Controller+ in Accessibility on this computer to use Trackpad or Keyboard." } } : {};
    if (deckGranted(p)) {
      const deck = assignedDeck(p);
      if (deck) {
        const states = { mic: audio.micMuted === true, mute: audio.muted === true, ...(Number.isFinite(audio.volume) ? { volume: audio.volume } : {}), obs: deckServices.obs.state(), ...decks.values(deck.id) };
        return { ...surfaceProblem(viewFor(enrichDeckSurface(deckSurface(deck, deck.pages.indexOf(currentPage(p, deck)), { front: frontApp.name || "", states }), deck, states), p.app), p), desktop: true, ...direct };
      }
      if (controllerChoice(p).kind === "trackpad") return { ...surfaceProblem(viewFor(trackpadSurface(surfaceOptions(p)), p.app), p), desktop: true, ...direct };
      if (controllerChoice(p).kind === "keyboard") return { ...surfaceProblem(viewFor(keyboardSurface(surfaceOptions(p)), p.app), p), desktop: true, ...direct };
    }
    return p.systemAllowed && p.systemRequested && backend.systemEnabled
      ? {
          kind: "desktop",
          title: "Your computer",
          textInput: backend.textInput !== false,
          text: activePreset(p).name + ": mouse, keyboard and media controls are enabled for this phone.",
        }
      : {
          kind: "gamepad",
          title: "Your computer",
          completeControls: true,
          labels: "standard",
          // The letter each face button sends to games, when the owner remapped them (Swap A/B
          // prints B on the bottom button). Phones whose labels follow the game draw these.
          ...faceLabels(p.profile.buttons),
          // A key layout prints each control's key beside it on the phone ("Space", "WASD").
          ...presetCaptionsView(activePreset(p), p.profile.buttons),
          hint: inputProblem(p)?.hint || (
            activePreset(p).kind !== "gamepad" &&
            (p.systemAllowed || p.presetMouseAllowed || p.gameKeysAllowed) &&
            backend.systemEnabled
              ? activePreset(p).name + " preset active."
              : activePreset(p).name + (p.gamepadCreated
                ? ": ready for compatible games."
                : ": paired. Check controller setup on your computer.")),
          desktop: true,
          ...fallbackNotice,
          ...direct,
        };
  };
  function surfaceProblem(view, p) {
    const problem = inputProblem(p);
    if (!problem) return view;
    const next = structuredClone(view);
    function mark(part) {
      if (part?.type === "lcd") { part.sub = problem.hint; return true; }
      return part?.children?.some(mark);
    }
    if (next.surface) mark(next.surface.root);
    return { ...next, hint: problem.hint };
  }
  function broadcast() {
    onJoinRequests(state().room.players);
    for (const ws of clients) {
      send(ws, state(ws.role === "host"));
      if (ws.role === "host")
        send(ws, {
          type: "desktop-status",
          backend,
          presets: presetCatalog(),
          ...deckCatalog(),
          joinURL: qrLink(),
          expires: expiry,
          askNewPhones: phoneSettings.askNewPhones,
          remote: remoteCtl?.status() || { state: "off" },
          phones: (pairings?.list() || []).map((x) => ({
            ...x,
            live: [...seats.values()].some((s) => s.pairingId === x.id && s.ws),
          })),
        });
      // A removed phone's socket stays here until it finishes closing: it has no seat to show.
      else if (ws.seat && seats.has(ws.seat))
        send(ws, { type: "view", view: view(seats.get(ws.seat)) });
    }
    // Remote phones get their view only when it changes (their socket stand-in compares).
    for (const p of seats.values()) if (p.ws?.remote) send(p.ws, { type: "view", view: view(p) });
  }
  let heldKeys = new Set(), heldMouse = new Set();
  function reconcile(clickCounts = {}) {
    const keys = new Set(), mouse = new Set();
    const available = new Set(supportedKeys(backend));
    for (const seat of seats.values()) {
      for (const key of [...(seat.profileKeys || []), ...(seat.pulseKeys || [])]) if (available.has(key)) keys.add(key);
      for (const key of [...(seat.systemKeys || []), ...(seat.deckKeys || [])]) keys.add(key);
      for (const button of [...(seat.profileMouse || []), ...(seat.systemMouse || []), ...(seat.pulseMouse || []), ...(seat.deckMouse || [])]) mouse.add(button);
    }
    for (const key of heldKeys) if (!keys.has(key)) native({ type: "system", action: "key", key, down: false });
    for (const button of heldMouse) if (!mouse.has(button)) native({ type: "system", action: "click", button, down: false, ...(clickCounts[button] ? { count: clickCounts[button] } : {}) });
    for (const key of keys) if (!heldKeys.has(key)) native({ type: "system", action: "key", key, down: true });
    for (const button of mouse) if (!heldMouse.has(button)) native({ type: "system", action: "click", button, down: true, ...(clickCounts[button] ? { count: clickCounts[button] } : {}) });
    heldKeys = keys;
    heldMouse = mouse;
  }
  function retireInputWork(p, keepChange = false) {
    p.actionGeneration = (p.actionGeneration || 0) + 1;
    typingQueue.discard(p.id);
    if (!keepChange) { delete p.controllerChange; p.switching = false; }
    if (p.handoff) {
      p.handoff.pending = [];
      p.handoff.inputInvalidated = true;
    }
  }
  function clearInputWork(p, invalidateActions = true, keepChange = false) {
    if (invalidateActions) retireInputWork(p, keepChange);
    p.profileKeys = new Set();
    p.profileMouse = new Set();
    p.systemKeys = new Set();
    p.systemMouse = new Set();
    p.pulseKeys = new Set();
    p.pulseMouse = new Set();
    p.deckKeys = new Set();
    p.deckMouse = new Set();
    p.mouseRemainder = [0, 0];
    p.scrollRemainder = [0, 0];
    p.stickTaps = createStickTaps();
    p.doubleClickHeld = new Set();
  }
  function release(p, invalidateActions = true) {
    // The input watchdog releases physical holds. A still-authorized gesture's
    // bounded inertia has its own decay and must not stop at that idle timeout.
    const keepInertia = !invalidateActions && p.trackpadFeel?.scroll.momentum && p.approved
      && backend.systemEnabled && deckGranted(p) && controllerChoice(p).kind === "trackpad" && p.ws?.readyState === 1;
    if (!keepInertia) cancelTrackpad(p);
    stopRumble(p);
    clearInputWork(p, invalidateActions);
    reconcile();
    if (p.neutral) return;
    p.neutral = true;
    p.input = NEUTRAL();
    delete p.inputSocket;
    // The control test shows the release too (a phone that left must not look held).
    p.monitor = { axes: [0, 0, 0, 0], buttons: Array(16).fill(0) };
    scheduleMonitor();
    // Reconciliation already released this phone. A redundant helper-wide reset
    // would discard another phone's queued typing when its reply comes back.
    if (!keepInertia && (p.systemAllowed || p.presetMouseAllowed || p.gameKeysAllowed) && !heldKeys.size && !heldMouse.size
        && !typingQueue.inFlight && !typingQueue.pending.length)
      native({ type: "system", action: "release" });
    native({ type: "neutral", player: p.slot });
  }
  function choosePreset(p, preset) {
    release(p);
    p.profile.mode = preset.kind === "gamepad" ? "gamepad" : preset.id;
    p.profile.presetId = preset.id;
    p.gameKeysAllowed = activePreset(p).kind !== "gamepad";
    p.systemRequested = false;
  }
  const mouseAllowed = (p) => p.approved && (p.layoutApproved || p.presetMouseAllowed) && p.inputSocket === p.ws && !!p.ws?.secure && !p.ws?.remote;
  const liveInput = (p) => p.ws?.readyState === 1 && !p.kicked && !p.neutral &&
    (p.ws.remote || clock() - p.lastInput <= 1000);
  function forgetNativeHolds(keepChange = false) {
    typingQueue.reset();
    heldKeys.clear();
    heldMouse.clear();
    for (const p of seats.values()) {
      cancelTrackpad(p, false);
      stopRumble(p);
      clearInputWork(p, true, keepChange);
      p.neutral = true;
      p.input = NEUTRAL();
      delete p.inputSocket;
      p.monitor = { axes: [0, 0, 0, 0], buttons: Array(16).fill(0) };
    }
    scheduleMonitor();
  }
  function restoreSystemInput() {
    // Clear every seat before reconciling the union, including stale desktop events.
    for (const p of seats.values()) {
      p.profileKeys = new Set();
      p.profileMouse = new Set();
      if (!liveInput(p) || (!deckGranted(p) && (!p.systemAllowed || !p.systemRequested || !p.ws.secure || p.ws.remote))) {
        p.systemKeys = new Set();
        p.systemMouse = new Set();
      }
    }
    if (!backend.systemEnabled) return;
    for (const p of seats.values())
      if (liveInput(p) && activePreset(p).kind !== "gamepad") deliver(p, false);
    reconcile();
  }
  function shapedInput(p) {
    return {
      axes: p.input.axes.map((x, i) => deadzone(x, p.profile.deadzone) * (p.profile.invertY && (i === 1 || i === 3) ? -1 : 1)),
      buttons: p.profile.buttons.map((i) => p.input.buttons[i]),
    };
  }
  // Freshness belongs to the connection whose input is delivered, including
  // while a candidate owns p.ws. Queued candidate traffic is never activity.
  function inputActivity(p) {
    const owner = p.handoff?.ws || p.ws;
    const remote = owner?.remote && remoteCtl?.inputActivity?.(owner.rid);
    // Older adapters own their watchdog and report a neutral snapshot on loss.
    // Without their activity API, do not impose the local socket's timeout.
    return { owner, age: remote ? remote.age : owner?.remote && !remoteCtl?.inputActivity ? 0 : clock() - p.lastInput,
      window: owner?.remote ? 1200 : 1000 };
  }
  let permissionRequested;
  function permission(newCause = false) {
    const enabled = [...seats.values()].some(
      (p) => p.approved && (p.systemAllowed || p.presetMouseAllowed || activePreset(p).kind !== "gamepad" || localController(p)) && p.ws,
    );
    if (!newCause && permissionRequested === enabled) return;
    permissionRequested = enabled;
    native({
      type: "system-permission",
      enabled,
      ...(backend.os === "macOS" && backend.accessibilityAsked ? { prompt: false } : {}),
    });
  }
  function refreshDeckState(p) {
    if (!deckGranted(p)) return;
    native({ type: "front-app" });
    if (platform !== "linux") native({ type: "audio", op: "state" });
    else if (startHelper || actionExecFile) actionPending = actionPending.then(() => closing ? null : audioState({ execFile: actionExecFile, onState: processNative })).catch(() => {});
  }
  // Retain refused stops even if their seat or handoff is retired meanwhile.
  const pendingRumbleStops = new Map();
  const rumbleTarget = ws => ws.remote ? ws.rid : ws;
  function retryRumbleStops() {
    for (const [target, queued] of pendingRumbleStops) {
      // A kept remote seat gets a new facade on resume. Resolve its current
      // transport on every retry, and keep the stop while the seat is offline.
      const seat = queued.remote ? remoteSeat(target) : null;
      const ws = queued.remote ? [seat?.ws, seat?.handoff?.ws].find(socket => socket?.remote && socket.rid === target) : queued;
      if (queued.remote && seat && (!ws || ws.readyState !== 1)) continue;
      if (!ws || ws.readyState !== 1 || send(ws, { type: "feedback", ...validateFeedback({ mode: "stop", channel: "vibration" }) }))
        pendingRumbleStops.delete(target);
    }
  }
  function stopRumble(p) {
    if (!p.rumble) return;
    delete p.rumble;
    for (const ws of [p.ws, p.handoff?.ws])
      if (ws) pendingRumbleStops.set(rumbleTarget(ws), ws);
    retryRumbleStops();
  }
  function sendRumble(p) {
    if (!p.ws || !p.rumble) return;
    // The candidate cannot play feedback until welcome. Refresh the old route too so
    // the phone's existing vibration does not expire while that welcome is in flight.
    for (const ws of [p.ws, p.handoff?.ws])
      if (ws && send(ws, {
        type: "feedback",
        ...validateFeedback({ mode: "rumble", low: p.rumble.low, high: p.rumble.high, durationMs: 250 }),
      })) pendingRumbleStops.delete(rumbleTarget(ws));
    p.rumble.sentAt = clock();
  }
  // A handoff has exactly three exits. Only commit may acknowledge success;
  // cancellation restores the old route, and disposal releases its resources.
  function settleHandoff(p, outcome) {
    const previous = p.handoff;
    if (desktopConnectionState(p) !== "candidate") return false;
    if (outcome === "commit" && previous.drain && !previous.ended) return false;
    const candidate = previous.candidate;
    // Remove ownership before any close callback can reenter this seat.
    delete p.handoff;
    if (outcome === "cancel") {
      p.remoteId = previous.remoteId;
      if (previous.ws.readyState === 1) {
        p.ws = previous.ws; p.remoteId = previous.remoteId; p.route = previous.route;
      } else { release(p); p.ws = null; p.until = previous.expired ? clock() - 1 :
        Number.isSafeInteger(previous.reservedUntil) ? previous.reservedUntil : clock() + 300000; }
      p.systemAllowed = false; p.presetMouseAllowed = false; p.systemRequested = false;
      candidate?.terminate();
      sendRumble(p);
      permission(); broadcast();
    } else {
      previous.ws.close();
      if (outcome === "commit") { delete p.remoteConnection; send(candidate, { type: "handoff" }); }
      else candidate?.terminate();
    }
    return true;
  }
  const finishHandoff = p => settleHandoff(p, "commit");
  const discardHandoff = p => settleHandoff(p, "dispose");
  const abandonHandoff = p => settleHandoff(p, "cancel");
  function directInput(p, input) {
    if (!["candidate", "direct"].includes(desktopConnectionState(p))) return;
    input = remoteInput(input);
    if (!input) return;
    const h = p.handoff;
    if (h?.drain && !h.ended) {
      h.pending.push(input);
      h.drainDeadline ||= clock() + 1000;
      return;
    }
    if (h && !finishHandoff(p)) return;
    p.input = input; p.lastInput = clock(); p.neutral = false;
    p.inputSocket = p.ws;
    deliver(p);
  }
  function commitDrained(p, expired = false) {
    const h = p.handoff;
    if (!h) return;
    // With nothing queued yet, the new route's first input commits. A queue that was retired
    // (a reset, an owner edit) has nothing left to wait for: its proven fence alone finishes
    // the route, and nothing old is replayed. Without a fence the deadlines decide, as before.
    if (!h.pending.length && !(h.inputInvalidated && h.ended)) return;
    const pending = h.pending;
    // Without an ordered marker the old route can no longer vouch for a held input.
    if (expired) release(p, false);
    // Legacy timeout is an explicit neutral boundary; strong drains must prove
    // their ordered boundary and are cancelled by the watchdog instead.
    if (expired) h.ended = true;
    if (!finishHandoff(p)) return;
    const generation = p.actionGeneration;
    for (const input of pending) {
      if (p.actionGeneration !== generation) break;
      directInput(p, input);
    }
  }
  function endRemote(p, ended) {
    // Relay removal and takeover share close code 4003. Send the owner's decision first,
    // including to the old route while a direct welcome is still in flight.
    for (const ws of [p.ws, p.handoff?.ws])
      if (ws?.remote) send(ws, { type: "view", view: { kind: "gamepad", desktop: true, ended } });
  }
  // Turns a phone's latest input into gamepad, game-key or monitor output.
  function pulseTarget(p, target) {
    if (!target || !backend.systemEnabled || !p.approved) return;
    const generation = p.actionGeneration, ws = p.ws;
    const current = () => !closing && backend.systemEnabled && p.approved && p.ws === ws && p.actionGeneration === generation;
    if (target.type === "key") {
      if (!supportedKeys(backend).includes(target.code) || heldKeys.has(target.code)) return;
      (p.pulseKeys ||= new Set()).add(target.code);
      reconcile();
      p.pulseKeys.delete(target.code);
      reconcile();
    } else if (mouseAllowed(p)) {
      const button = target.button ?? 0;
      if (heldMouse.has(button)) return;
      for (let count = 1; count <= (target.type === "double-click" ? 2 : 1); count++) {
        if (!current()) return;
        (p.pulseMouse ||= new Set()).add(button);
        // Only an explicit Double click overrides the helper's timed click sequence.
        reconcile(target.type === "double-click" ? { [button]: count } : {});
        p.pulseMouse.delete(button);
        reconcile(target.type === "double-click" ? { [button]: count } : {});
      }
    }
  }
  function deckNative(p, frame, isCurrent) {
    if (!isCurrent()) return false;
    if (frame.type !== "system") return native(frame);
    if (!backend.systemEnabled) return false;
    // Deck pulses own a separate contribution, just like mapped pulses. An up
    // from a macro cannot remove this phone's sustained system or mapped hold.
    if (frame.action === "key" || frame.action === "click") {
      const field = frame.action === "key" ? "deckKeys" : "deckMouse";
      const value = frame.action === "key" ? frame.key : frame.button;
      p[field] ||= new Set();
      if (frame.down) p[field].add(value); else p[field].delete(value);
      reconcile();
      return true;
    }
    if (frame.action === "hotkey") {
      const aliases = { cmd: "MetaLeft", win: "MetaLeft", ctrl: "ControlLeft", alt: "AltLeft", shift: "ShiftLeft" };
      // Modifiers go down before the key they modify and come up after it, whatever order the
      // deck lists them in ("W, Cmd" from an imported deck must still be Cmd+W, not a typed W).
      const listed = [...new Set(frame.keys.map(key => aliases[key] || key))], modifier = key => /^(Meta|Control|Alt|Shift)(Left|Right)$/.test(key);
      const keys = [...listed.filter(modifier), ...listed.filter(key => !modifier(key))];
      p.deckKeys ||= new Set();
      for (const key of keys) { if (!isCurrent() || !backend.systemEnabled) return false; p.deckKeys.add(key); reconcile(); }
      for (const key of keys.reverse()) { p.deckKeys.delete(key); reconcile(); }
      return true;
    }
    return native(frame);
  }
  function mappedOutput(p, preset, axes, buttons) {
    const taps = (p.stickTaps ||= createStickTaps()).update(preset, buttons, clock());
    if (taps.doubleTaps.length) p.doubleTapMonitor = taps.doubleTaps;
    const output = presetOutput(preset, axes, taps.buttons, mouseAllowed(p), 0);
    p.profileKeys = output.keys;
    p.profileMouse = new Set([...output.mouse].filter(button => presetMouseButtons.includes(button)));
    const pulses = [...taps.pulses];
    const double = new Set();
    const check = (target, down, id) => {
      if (down && target?.type === "double-click") {
        double.add(id);
        if (!p.doubleClickHeld?.has(id)) pulses.push(target);
      }
    };
    preset.buttons.forEach((t, i) => check(t, taps.buttons[i] > .5, "b" + i));
    preset.dpad.forEach((t, i) => check(t, buttons[i + 12] > .5, "d" + i));
    preset.sticks.forEach((s, i) => { if (s.mode === "keys") [axes[i*2+1]<-.35,axes[i*2+1]>.35,axes[i*2]<-.35,axes[i*2]>.35].forEach((on,d) => check(s.directions[d],on,"s"+i+d)); });
    p.doubleClickHeld = double;
    return pulses;
  }
  function deliver(p, reconcileKeys = true) {
    // A phone waiting for the owner sends nothing to this computer.
    if (!p.approved || deckGranted(p)) return;
    p.deliveredAt = clock();
    const { axes, buttons } = shapedInput(p), preset = activePreset(p);
    if (preset.kind !== "gamepad") {
      if (backend.systemEnabled && !p.systemRequested) {
        const pulses = mappedOutput(p, preset, axes, buttons);
        if (reconcileKeys) {
          reconcile();
          for (const target of pulses) pulseTarget(p, target);
        }
      }
    } else if (!p.systemRequested && (failedPads.get(p.slot) || 0) < clock())
      native({ type: "input", player: p.slot, axes, buttons });
    // The input test on this computer's page shows each phone live: its latest state at most
    // every 16 ms, and always the last one, so a released stick shows released.
    p.monitor = { axes, buttons };
    scheduleMonitor();
  }
  function scheduleMonitor() {
    if (monitorTimer) return;
    monitorTimer = setTimeout(flushMonitor, 16);
    monitorTimer.unref?.();
  }
  function flushMonitor() {
    monitorTimer = null;
    for (const seat of seats.values()) {
      if (!seat.monitor) continue;
      const { axes, buttons } = seat.monitor;
      seat.monitor = null;
      for (const owner of clients)
        if (owner.role === "host")
          send(owner, { type: "input-monitor", player: seat.id, axes, buttons, ...(seat.doubleTapMonitor?.length ? { doubleTaps: seat.doubleTapMonitor } : {}) });
      seat.doubleTapMonitor = [];
    }
  }
  async function forgetPairing(pairing, ended = "pairing_revoked") {
    // Revoking the pairing must not depend on a separate preset-file write succeeding.
    pairings?.remove(pairing);
    remoteCtl?.revokePairing?.(pairing);
    for (const p of seats.values())
      if (p.pairingId === pairing) {
        endRemote(p, ended);
        discardHandoff(p);
        release(p);
        p.controller = { kind: "gamepad" };
        p.systemAllowed = false; p.presetMouseAllowed = false; p.systemRequested = false;
        p.layoutApproved = false;
        p.approved = false;
        p.pendingRemember = false;
        delete p.resume;
        p.pairingId = null;
        if (p.ws) send(p.ws, { type: "unpaired" });
      }
    broadcast();
    permission();
    await Promise.all([presets.forget(pairing), decks.forget(pairing)]);
  }
  async function assignController(p, choice, switched = false) {
    const ws = p.ws, pairing = p.pairingId, ownedTrackpad = trackpadOwner === p;
    release(p);
    const change = p.controllerChange = { trackpad: ownedTrackpad };
    p.switching = true;
    const isCurrent = () => p.controllerChange === change && !closing && !p.kicked
      && p.pairingId === pairing && p.ws === ws
      && (!switched || p.approved && ws?.secure && !ws.remote);
    try {
      if (pairing) await decks.assign(pairing, choice, isCurrent);
      if (!isCurrent()) return;
      release(p);
      p.controller = choice; delete p.deckPage; delete p.followReturn;
      p.systemRequested = false; p.systemAllowed = false; p.presetMouseAllowed = false;
      if (switched) p.surfaceFlash = { id: "switch-" + (p.surfaceSwitchSerial = (p.surfaceSwitchSerial || 0)+1), text: choice.kind === "keyboard" ? "Keyboard" : "Trackpad", tone: "normal" };
      else delete p.surfaceFlash;
      followApp(p); permission(true); refreshDeckState(p); broadcast();
    } finally {
      if (p.controllerChange === change) { delete p.controllerChange; p.switching = false; }
    }
  }
  function typingBudget(p, work = 1) {
    const now = clock(); p.typingTimes = (p.typingTimes || []).filter(t => now-t.at < 1000);
    if(p.typingTimes.length >= 240 || p.typingTimes.reduce((n,t)=>n+t.work,0)+work > 12288) return false;
    p.typingTimes.push({at:now,work}); return true;
  }
  function reconcileLayouts(previous) {
    for (const p of seats.values()) {
      if (previous.get(p.id) !== activePreset(p).id) release(p);
      p.gameKeysAllowed = activePreset(p).kind !== "gamepad";
    }
    permission();

  }
  function actionBudget(p) {
    const now = clock(); p.deckTimes = (p.deckTimes || []).filter(at => now - at < 1000);
    if (p.deckTimes.length >= 100) return false;
    p.deckTimes.push(now); return true;
  }
  const eventShape = (v, fields) => v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === fields.length && fields.every(k => Object.hasOwn(v, k));
  function deckEvent(p, f, fail) {
    if (!deckGranted(p)) return;
    const d = f.payload, choice = controllerChoice(p);
    if(p.switching && f.event !== "surface-switch") return;
    if(f.event === "surface-switch") {
      if (!p.surfaceFeatures?.includes("surface-quick") || !["trackpad","keyboard"].includes(choice.kind)) return;
      if(!eventShape(d,["from","to"]) || !["trackpad","keyboard"].includes(d.from) || !["trackpad","keyboard"].includes(d.to) || d.from === d.to) return fail("invalid_action","Invalid controller switch.");
      if(choice.kind !== d.from || p.switching) return;
      if(clock() - (p.lastSurfaceSwitch ?? -Infinity) < 300) return fail("rate_limited","Too many controller switches.");
      p.lastSurfaceSwitch = clock();
      assignController(p,{kind:d.to},true).catch(() => fail("action_failed","The controller choice could not be saved."));
      return;
    }
    if (f.event === "deck-page" || f.event === "deck-key") {
      const deck = assignedDeck(p); if (!deck) return;
      const page = currentPage(p, deck);
      if (f.event === "deck-page") {
        let target;
        if (eventShape(d, ["delta"]) && [-1, 1].includes(d.delta)) target = deck.pages[(deck.pages.indexOf(page) + d.delta + deck.pages.length) % deck.pages.length];
        else if (eventShape(d, ["page"]) && validDeckId(d.page)) target = deck.pages.find(page => page.id === d.page);
        else return fail("invalid_action", "Invalid page.");
        if (target) { turnDeckPage(p, target.id); send(p.ws, { type: "view", view: view(p) }); }
        return;
      }
      if (!(eventShape(d, ["page", "key"]) || eventShape(d, ["page", "key", "gesture"]) && ["tap", "hold", "double"].includes(d.gesture)) || !validDeckId(d.page) || !validDeckId(d.key)) return fail("invalid_action", "Invalid deck key.");
      if (d.page !== page.id) return; // A key from the previous screen cannot act.
      const key = page.keys.find(key => key.id === d.key); if (!key) return;
      const gesture = !d.gesture || d.gesture === "tap" ? "action" : d.gesture, action = key[gesture];
      if (!action) return;
      if (!actionBudget(p)) return fail("rate_limited", "The computer is busy. Try this action again in a moment.");
      p.lastInput = clock(); p.neutral = false;
      if (action.type === "page") { turnDeckPage(p, action.page); send(p.ws, { type: "view", view: view(p) }); return; }
      const canRun = a => !["hotkey", "text", "media"].includes(a.type) || backend.systemEnabled;
      if (!canRun(action)) return fail("system_not_authorized", "System controls are unavailable.");
      if (pendingActions >= 64 || (p.actionCount ?? 0) >= 32) return fail("rate_limited", "The computer is busy. Try this action again in a moment.");
      const ws = p.ws, generation = p.actionGeneration;
      const isCurrent = () => !closing && p.ws === ws && deckGranted(p) && p.actionGeneration === generation && controllerChoice(p).deckId === deck.id && currentPage(p)?.id === page.id && JSON.stringify(assignedDeck(p)?.pages.find(x => x.id === page.id)?.keys.find(x => x.id === key.id)) === JSON.stringify(key);
      // Each phone's actions run in order (one phone's long multi-action never holds up another
      // phone's deck); recheck the assignment at execution, including edits/revocation.
      pendingActions++; p.actionCount = (p.actionCount ?? 0) + 1;
      const run = (p.actionChain ?? Promise.resolve()).then(async () => {
        if (!isCurrent() || !canRun(action)) return;
        const result = await actionRunner(action, { native: frame => deckNative(p, frame, isCurrent), platform, execFile: actionExecFile, onState: processNative, ...deckServices, decks, deckId: deck.id, isCurrent, canRun, onChange: scheduleDeckViews, onPage: target => { if (isCurrent()) { turnDeckPage(p, target); send(p.ws, { type: "view", view: view(p) }); } } });
        if (!result.ok) fail(result.error || "action_failed", "The action could not run.");
      }).catch(() => fail("action_failed", "The action could not run.")).finally(() => { pendingActions--; p.actionCount--; });
      p.actionChain = run;
      // Shutdown waits for every phone's actions.
      actionPending = Promise.allSettled([actionPending, run]);
      return;
    }
    // The trackpad moves, clicks and scrolls; the keyboard types text; both press a few keys.
    const typing = choice.kind === "keyboard", keyEvents = ["trackpad-key", "type-text", "keyboard-input"];
    if (!(choice.kind === "trackpad" || (typing && keyEvents.includes(f.event))) || !backend.systemEnabled) return;
    const active = () => { p.lastInput = clock(); p.neutral = false; };
    if (f.event === "keyboard-input") {
      if(!typing || !p.surfaceFeatures?.includes("surface-keyboard-live")) return;
      const key = eventShape(d,["key"]) && ["Backspace","Enter","Tab","Escape","ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(d.key) && { Backspace:"Backspace", Enter:"Enter", Tab:"Tab", Escape:"Escape", ArrowLeft:"ArrowLeft", ArrowRight:"ArrowRight", ArrowUp:"ArrowUp", ArrowDown:"ArrowDown" }[d.key];
      const edit = eventShape(d,["deleteBefore","text"]) && Number.isInteger(d.deleteBefore) && d.deleteBefore >= 0 && d.deleteBefore <= 64 && typeof d.text === "string" && Array.from(d.text).length <= 256 && !/[\p{Cc}\p{Cs}]/u.test(d.text) && (d.deleteBefore || d.text.length);
      if(eventShape(d,["key"]) && typeof d.key === "string" && !key) return;
      if(!key && !edit) return fail("invalid_action","Invalid keyboard input.");
      if(edit && d.text && backend.textInput === false) return fail("text_unavailable","This computer cannot type text from the phone.");
      const work = key ? 1 : d.deleteBefore + Array.from(d.text).length;
      if(!typingBudget(p,work)) return fail("rate_limited","Typing stopped: too much text at once. Reconnect to continue.",true);
      if(typeCommand(p,key ? {action:"tap",key} : {action:"edit",delete:d.deleteBefore,text:d.text},work,fail)) active();
    } else if (f.event === "type-text") {
      if (!typing) return;
      if (!typing || !eventShape(d, ["text"]) || typeof d.text !== "string" || !d.text.length || Array.from(d.text).length > 256 || /[\p{Cc}\p{Cs}]/u.test(d.text)) return fail("invalid_action", "Invalid text.");
      if (backend.textInput === false) return fail("text_unavailable", "This computer cannot type text from the phone.");
      if (!typingBudget(p, Array.from(d.text).length)) return fail("rate_limited", "Typing stopped: too much text at once. Reconnect to continue.", true);
      if(typeCommand(p,{action:"edit",delete:0,text:d.text},Array.from(d.text).length,fail))active();
    } else if (f.event === "pointer" || f.event === "scroll") {
      const bound = f.event === "pointer" ? 200 : 50;
      if (!eventShape(d, ["dx", "dy"]) || ![d.dx, d.dy].every(n => Number.isFinite(n) && Math.abs(n) <= bound)) return fail("invalid_action", "Invalid pointer movement.");
      active();
      if (positionTrackpad()) {
        const feel = trackpad(p), now = clock();
        if (f.event === "pointer") {
          if (feel.fingers === 0 || feel.fingers >= 2) return;
          for (const frame of feel.scroll.cancel()) native(frame);
          const delta = feel.pointer.move(d.dx, d.dy, now);
          if (delta.x || delta.y) native({ type: "system", action: "move", trackpad: true, ...delta });
        } else for (const frame of feel.scroll.move(d.dx, d.dy, now)) native(frame);
      } else native({ type: "system", action: f.event === "pointer" ? "move" : "scroll", x: d.dx, y: d.dy });
    } else if (f.event === "trackpad-touch") {
      const shape = eventShape(d, ["fingers"]) || eventShape(d, ["fingers", "cancelled"]) && d.cancelled === true && d.fingers === 0;
      if (!shape || !Number.isInteger(d.fingers) || d.fingers < 0 || d.fingers > 5) return fail("invalid_action", "Invalid pointer movement.");
      active();
      if (positionTrackpad()) {
        const feel = trackpad(p);
        if (feel.fingers !== d.fingers) feel.pointer.resetMotion();
        feel.fingers = d.fingers;
        for (const frame of feel.scroll.touch(d.fingers, clock(), d.cancelled)) native(frame);
        if (d.cancelled) { p.systemMouse?.clear(); reconcile(); }
      }
    } else if (f.event === "click") {
      if (!eventShape(d, ["button", "down"]) || ![0, 1, 2].includes(d.button) || typeof d.down !== "boolean") return fail("invalid_action", "Invalid click.");
      active();
      if (positionTrackpad()) for (const frame of trackpad(p).scroll.cancel()) native(frame);
      // Phones number buttons like the web (0 left, 1 middle, 2 right); the helpers use 0 left,
      // 1 right, 2 middle.
      const button = [0, 2, 1][d.button];
      p.systemMouse ||= new Set(); if (d.down) p.systemMouse.add(button); else p.systemMouse.delete(button); reconcile();
    } else if (f.event === "trackpad-key") {
      const KEYS = { escape: "Escape", enter: "Enter", backspace: "Backspace", tab: "Tab", ...(typing ? { "arrow-left":"ArrowLeft", "arrow-right":"ArrowRight", "arrow-up":"ArrowUp", "arrow-down":"ArrowDown" } : {}) };
      if (!eventShape(d, ["key"]) || typeof d.key !== "string") return fail("invalid_action", "Invalid trackpad key.");
      if (["left", "right"].includes(d.key) ? typing : !Object.hasOwn(KEYS, d.key)) return;
      if (!typingBudget(p)) return fail("rate_limited", "Typing stopped: too many keys. Reconnect to continue.", true);
      active();
      if (!typing && positionTrackpad()) for (const frame of trackpad(p).scroll.cancel()) native(frame);
      const mouse = ["left", "right"].includes(d.key), value = mouse ? (d.key === "left" ? 0 : 1) : KEYS[d.key];
      if (!mouse) typeCommand(p,{action:"tap",key:value},1,fail);
      else { const held = p.systemMouse ||= new Set();if (!held.has(value)) { held.add(value); reconcile(); held.delete(value); reconcile(); } }
    }
  }
  // A phone's event frame: unpair, feedback results, desktop mode and approved system controls.
  function playerEvent(p, f, fail, source) {
    // Only ordinary controller input is retained from the old relay. Its events must
    // never inherit the candidate socket’s local permissions.
    if (source !== p.ws) return;
    // A phone waiting for the owner can only leave.
    if (!p.approved && f.event !== "unpair") return;
    if (f.event === "unpair") {
      if (p.pairingId) forgetPairing(p.pairingId).catch(() => {
        backend.presetError = "Phone forgotten, but its saved preset choice could not be removed.";
        broadcast();
      });
      else send(p.ws, { type: "unpaired" });
      return;
    }
    if (f.event === "feedback-result") {
      if (
        typeof f.payload?.id === "string" &&
        f.payload.id.length <= 64 &&
        ["played", "fallback", "unavailable", "rate_limited"].includes(
          f.payload.status,
        )
      )
        onEvent({ type: "feedback-result", player: p.id, ...f.payload });
      return;
    }
    if (["deck-key", "deck-page", "pointer", "click", "scroll", "trackpad-touch", "trackpad-key", "type-text", "keyboard-input", "surface-switch"].includes(f.event)) return deckEvent(p, f, fail);
    if (deckGranted(p)) return;
    if (f.event === "desktop-mode") {
      if (controllerChoice(p).kind !== "gamepad") return;
      // Mouse and keyboard stay with phones on this network (see allow-system).
      if (p.ws?.remote) return;
      if (p.presetMouseAllowed && !p.systemAllowed)
        return fail("system_not_authorized", "Approve Mouse & keys on your computer first.");
      p.systemRequested = f.payload?.enabled === true;
      release(p);
      broadcast();
      return;
    }
    if (
      f.event === "system" &&
      p.systemAllowed &&
      p.systemRequested &&
      backend.systemEnabled &&
      p.ws?.secure &&
      !p.ws?.remote
    ) {
      const d = f.payload || {},
        allowed = ["move", "scroll", "click", "key", "text", "release"];
      if (!allowed.includes(d.action)) return;
      const out = { type: "system", action: d.action };
      if (d.action === "move" || d.action === "scroll") {
        if (!Number.isFinite(d.x) || !Number.isFinite(d.y))
          return fail("invalid_action", "Invalid pointer movement.");
        out.x = Math.max(-200, Math.min(200, d.x));
        out.y = Math.max(-200, Math.min(200, d.y));
      }
      if (d.action === "click") {
        out.button = d.button === 1 ? 1 : 0;
        out.down = d.down === true;
      }
      if (d.action === "key") {
        if (typeof d.key !== "string") return fail("invalid_action", "Invalid key.");
        if (!SYSTEM_KEYS.has(d.key)) return;
        out.key = d.key;
        out.down = d.down === true;
      }
      if (d.action === "text") {
        if (typeof d.text !== "string" || d.text.length > 256)
          return fail("invalid_action", "Text is too long.");
        out.text = d.text;
      }
      p.neutral = false;
      p.lastInput = clock();
      if (out.action === "key" || out.action === "click") {
        const field = out.action === "key" ? "systemKeys" : "systemMouse";
        const value = out.action === "key" ? out.key : out.button;
        p[field] ||= new Set();
        if (out.down) p[field].add(value); else p[field].delete(value);
        reconcile();
      } else if (out.action === "release") release(p);
      else native(out);
      return;
    }
    // Extension events and controls for another screen are intentionally ignored.
    return;
  }
  // Phones reaching this computer through its relay room. The SDK expires legacy
  // input; the watchdog below expires the separately negotiated button stream.
  const remoteSeat = (rid) => [...seats.values()].find((s) =>
    (s.remoteId === rid || s.handoff?.remoteId === rid) && !s.kicked);
  if (typeof remote === "function")
    remoteCtl = remote({
      pairingKey: (pairing) => pairings?.key(pairing) || null,
      keyPin,
      admitted: (pairing) => pairings?.touch(pairing),
      join(rid, name, info = {}) {
        if (info.pairing && !pairings?.key(info.pairing)) return void remoteCtl?.remove(rid);
        let p = remoteSeat(rid);
        // A remembered phone keeps its seat whichever way it arrives; the newest connection wins.
        if (!p && info?.pairing) {
          p = [...seats.values()].find((s) => s.pairingId === info.pairing && !s.kicked);
        }
        // Resolve the previous incarnation before installing its successor,
        // regardless of whether lookup used the remote id or the pairing.
        if (p?.handoff) abandonHandoff(p);
        if (p?.ws && !p.ws.remote) p.ws.close(4001, "Resumed");
        else if (p?.ws?.remote && p.ws.rid !== rid) p.ws.close();
        if (!p) {
          if (seats.size >= 8) return void remoteCtl?.remove(rid);
          p = newSeat(name, info?.pairing);
        }
        p.remoteId = rid;
        if (info?.pairing) approvePairing(p, info.pairing);
        else if (p.pairingId && !approvePairing(p, p.pairingId)) p.approved = false;
        // The relay passes on which app the phone is (the Controller+ app or a phone browser).
        p.app = info?.app && typeof info.app === "object" ? { platform: String(info.app.platform || "").slice(0, 16), version: String(info.app.version || "").slice(0, 16) } : null;
        release(p);
        p.systemAllowed = false;
        p.presetMouseAllowed = false;
        p.systemRequested = false;
        p.ws = remoteSocket(rid);
        p.route = "relay";
        p.pingMs = null;
        p.remoteConnection = info.connection ? { ...info.connection } : null;
        p.lastSeen = p.lastInput = clock();
        p.until = clock() + 300000;
        permission();
        broadcast();
      },
      input(rid, input) {
        const p = remoteSeat(rid);
        input = remoteInput(input);
        if (!p?.ws || !input) return;
        p.input = input;
        p.lastSeen = p.lastInput = clock();
        p.neutral = false;
        p.inputSocket = p.handoff?.remoteId === rid ? p.handoff.ws : p.ws;
        deliver(p);
      },
      reconnect(rid) {
        const p = remoteSeat(rid);
        if (!p) return;
        // A candidate belongs to the socket incarnation that received its hello.
        // Retain the seat and pairing, but retire its old input and boundary.
        if (p.handoff?.remoteId === rid) abandonHandoff(p);
        release(p);
      },
      contract(rid) {
        // An offer/answer boundary releases the old contract, but cannot bind
        // a pending candidate's fence to the replacement peer.
        const p = remoteSeat(rid);
        if (p) release(p);
      },
      activate(rid, peer) {
        const h = remoteSeat(rid)?.handoff;
        if (h?.remoteId === rid && h.peerCap) {
          // The first offer may follow the direct hello. Once bound, a later
          // replacement peer must still fail the captured boundary check.
          h.peer ||= peer;
          h.peerDrain = true;
        }
      },
      leave(rid, info = {}) {
        const p = remoteSeat(rid);
        if (!p?.ws) return;
        if (p.handoff?.remoteId === rid) {
          // Keep the candidate's bounded attempt, but a departed connection can
          // no longer own a hold. Only the candidate's own input may restore it.
          p.handoff.ws.readyState = 3;
          p.handoff.reservedUntil = info.reservedUntil;
          release(p);
          return;
        }
        release(p);
        p.ws.readyState = 3;
        p.ws = null;
        p.until = Number.isSafeInteger(info.reservedUntil) ? info.reservedUntil : clock() + 300000;
        p.systemAllowed = false;
        p.presetMouseAllowed = false;
        permission();
        broadcast();
      },
      route(rid, route, roundTripMs) {
        const p = remoteSeat(rid);
        if (!p) return;
        p.route = route;
        if (Number.isFinite(roundTripMs)) p.pingMs = roundTripMs;
        broadcast();
      },
      connection(rid, connection) {
        const p = remoteSeat(rid);
        if (!p) return;
        p.remoteConnection = { ...connection };
        p.network = connection.network;
        p.pingMs = connection.pingMs;
        broadcast();
      },
      removed(rid) {
        const p = remoteSeat(rid);
        if (!p) return;
        if (p.handoff) { p.handoff.expired = true; return; }
        if (p.ws?.readyState === 1) return;
        release(p);
        native({ type: "remove", player: p.slot });
        seats.delete(p.id);
        broadcast();
      },
      event(rid, event, payload, source) {
        const p = remoteSeat(rid);
        if (!p?.ws) return;
        try {
          if (p.handoff?.remoteId === rid && event === "handoff-end") {
            const h = p.handoff;
            if (h.drain && payload?.token === h.drain && Number.isInteger(payload.seq) && payload.seq >= 0 && payload.seq <= 0xffffffff) {
              // A reset or owner edit may have retired the queued contract. Its fence is proven
              // exactly as any other (a replacement peer cannot stand in for the candidate's),
              // and then finishes the route without replaying the old peer edges.
              const retired = h.inputInvalidated === true;
              h.peerDrain ||= h.peerCap && remoteCtl?.peerDrain?.(rid)?.active;
              if (h.peerDrain) {
                if (payload.peer === true && !source?.peer) return;
                const transitions = remoteCtl?.drainPeer?.(rid, payload, source, h.peer);
                if (!transitions) return;
                if (!retired) for (const input of transitions) {
                  const checked = remoteInput(input);
                  if (!checked) return;
                  p.input = checked; p.lastInput = clock(); p.neutral = false;
                  p.inputSocket = h.ws;
                  deliver(p);
                }
              } else {
                if (source?.peer) return;
                // Round-2 phones report the socket sequence (often zero), even
                // when the final state used a peer. Preserve that marker contract.
                if (!h.peer) {
                  const activity = remoteCtl?.inputActivity?.(rid);
                  if (activity?.seq != null && activity.seq !== payload.seq) return;
                }
              }
              h.ended = true; if (!retired) h.lastSequence = payload.seq;
              commitDrained(p);
            }
            return;
          }
          playerEvent(p, { event, payload }, () => {}, p.handoff?.remoteId === rid ? p.handoff.ws : p.ws);
        } catch {}
      },
      change() {
        broadcast();
      },
    });
  function processNative(frame) {
    if (frame.type === "controller-check") {
      backend.controllerCheck = { ...frame, checkedAt: clock() };
      broadcast(); return;
    }
    if (frame.type === "typing-ack") { typingQueue.acknowledge(frame.typingId); return; }
    const previousControllers = ["capabilities", "system-permission"].includes(frame.type)
      ? new Map([...seats.values()].map(p => [p, deckGranted(p)])) : null;
    if (frame.type === "sound-state") {
      if (typeof frame.id === "string" && validDeckId(frame.id)) { if (frame.playing === true) playingSounds.add(frame.id); else playingSounds.delete(frame.id); }
      return;
    }
    if (frame.type === "audio-state") {
      audio = { ...(Number.isFinite(frame.volume) && frame.volume >= 0 && frame.volume <= 1 ? { volume: frame.volume } : {}), ...(typeof frame.muted === "boolean" ? { muted: frame.muted } : {}), ...(typeof frame.micMuted === "boolean" ? { micMuted: frame.micMuted } : {}) };
      backend.audio = audio; audioChanged = true; scheduleDeckViews(); return;
    }
    if (frame.type === "front-app") {
      if (frame.supported === false) { frontApp = {}; backend.frontAppSupported = false; }
      else {
        if (typeof frame.id !== "string" || frame.id.length > 256 || typeof frame.name !== "string" || frame.name.length > 256) return;
        frontApp = { id: frame.id, name: frame.name }; backend.frontAppSupported = true;
      }
      backend.frontApp = frontApp;
      for (const p of seats.values()) followApp(p);
      broadcast(); return;
    }
    if (frame.type === "system-reset") {
      // The helper answers every "release" the bridge sends with a reset of its own. That echo
      // is not a loss of authority: it must not retire a controller change in progress (an
      // owner's choice being saved, a phone's quick switch), which it did with the real helper
      // whenever the phone had just been used.
      forgetNativeHolds(frame.reason === "release");
      if (typeof frame.enabled === "boolean") backend.systemEnabled = frame.enabled;
      if (frame.reason === "shutdown") backend.systemEnabled = false;
      restoreSystemInput();
      // A fresh helper starts disabled. Restore only the owner's existing grants.
      if (frame.reason === "startup") permission(true);
      return;
    }
    if (frame.type === "rumble") {
      if (!Number.isInteger(frame.player) || frame.player < 0 || frame.player > 7) return;
      let feedback;
      try {
        feedback = validateFeedback({ mode: "rumble", low: frame.low, high: frame.high, durationMs: 250 });
      } catch { return; }
      const p = [...seats.values()].find((p) => p.slot === frame.player);
      if (!p?.ws || p.neutral || activePreset(p).kind !== "gamepad" || p.systemRequested) return;
      if (!feedback.low && !feedback.high) stopRumble(p);
      else {
        p.rumble = { low: feedback.low, high: feedback.high, sentAt: p.rumble?.sentAt ?? -Infinity };
        if (clock() - p.rumble.sentAt >= 125) sendRumble(p);
      }
      return; // Motor changes do not need owner/state broadcasts.
    }
    if (frame.type === "capabilities") {
      permissionRequested = undefined;
      const oldFeel = JSON.stringify(backend.trackpadFeel), oldMode = backend.pointerMode;
      const previous = new Map([...seats.values()].map(p => [p.id, activePreset(p).id]));
      backend = { ...backend, error: undefined, errorCode: undefined, ...frame, phase: "ready" };
      if (frame.systemEnabled === false) for (const p of seats.values()) release(p);
      if (oldMode !== backend.pointerMode || oldFeel !== JSON.stringify(backend.trackpadFeel))
        for (const p of seats.values()) {
          if (oldMode !== backend.pointerMode) cancelTrackpad(p);
          else if (p.trackpadFeel) {
            p.trackpadFeel.pointer.configure(backend.trackpadFeel);
            for (const out of p.trackpadFeel.scroll.cancel()) native(out);
            p.trackpadFeel.scroll = new ScrollFeel(backend.trackpadFeel);
          }
        }
      if (frame.gamepadEntitled === false) useFallback();
      if (fallbackActive) backend = { ...backend, gamepadBackend: fallback.name, gamepadAvailable: true };
      if (frame.gamepadAvailable) failedPads.clear();
      reconcileLayouts(previous);
      reconcile();
    }
    if (frame.type === "system-permission") {
      backend.systemEnabled = frame.enabled;
      backend.systemAvailable = frame.enabled;
      if (frame.permissionRequired) backend.accessibilityAsked = true;
      if (!frame.enabled)
        for (const p of seats.values()) {
          release(p);
        }
      else restoreSystemInput();
      if (frame.enabled && backend.accessibilityFix?.state === "working") finishAccessibilityFix("done", "Access is allowed. This phone can control your Mac.");
    }
    if (frame.type === "accessibility-fix" && frame.state === "done" && backend.accessibilityFix?.state === "working")
      finishAccessibilityFix("done", frame.message || "Permission cleared. Switch Controller+ on in Accessibility.");
    if (frame.type === "device")
      for (const p of seats.values())
        if (p.slot === frame.player) {
          p.gamepadCreated = frame.created;
          if (!frame.created) stopRumble(p);
          else failedPads.delete(p.slot);
        }
    if (frame.type === "error" && frame.code === "hid_unavailable" && useFallback()) {
      backend = { ...backend, error: undefined, errorCode: undefined, gamepadBackend: fallback.name, gamepadAvailable: true };
      broadcast();
      return;
    }
    if (frame.type === "error") {
      backend.error = frame.message || frame.code;
      backend.errorCode = frame.code;
      if (["accessibility_reset_failed", "accessibility_reset_unavailable"].includes(frame.code))
        finishAccessibilityFix("failed", frame.message || "Permission could not be cleared. Follow the steps below.");
      if (frame.code === "gamepad_rumble_unavailable")
        for (const p of seats.values())
          if (p.slot === frame.player) stopRumble(p);
      if (
        [
          "hid_unavailable",
          "driver_required",
          "gamepad_create_failed",
          "gamepad_update_failed",
          "uinput_permission",
          "uinput_create_failed",
          "vjoy_busy",
          "vjoy_configuration_required",
        ].includes(frame.code)
      ) {
        if (!Number.isInteger(frame.player)) {
          const previous = new Map([...seats.values()].map(p => [p.id, activePreset(p).id]));
          backend.gamepadAvailable = false;
          reconcileLayouts(previous);
        }
        for (const p of seats.values())
          if (!Number.isInteger(frame.player) || frame.player === p.slot) {
            failedPads.set(p.slot, clock() + 5000);
            stopRumble(p);
          }
      }
    }
    if (previousControllers) for (const [p, granted] of previousControllers)
      if (granted !== deckGranted(p)) release(p);
    broadcast();
  }
  function finishAccessibilityFix(state, message) {
    backend.accessibilityFix = { state, message };
  }
  let restartForPermission = false, permissionProbe = null, permissionProbeAt = clock(), permissionRestartTimer;
  function startNativeHelper() {
    child = spawnHelper(helper, helperArgs, {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    const helperProcess = child;
    helperBlocked = false; typingQueue.reset();
    child.stdin.on("error", () => {
      if (child !== helperProcess) return;
      helperBlocked = true; typingQueue.reset();
    });
    child.stdin.on("drain", () => {
      if (child !== helperProcess) return;
      helperBlocked = false; typingQueue.drain();
    });
    let buffer = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      if (child !== helperProcess) return;
      buffer += chunk;
      if (buffer.length > 65536) {
        buffer = "";
        return;
      }
      for (;;) {
        const end = buffer.indexOf("\n");
        if (end < 0) break;
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        try {
          processNative(JSON.parse(line));
        } catch {}
      }
    });
    child.stderr.on("data", () => {});
    child.on("error", () => {
      if (child !== helperProcess) return;
      for (const p of seats.values()) stopRumble(p);
      forgetNativeHolds();
      child = null;
      if (backend.accessibilityFix?.state === "working") finishAccessibilityFix("failed", "The input helper could not start. Follow the steps below to allow access.");
      backend = {
        os: { darwin: "macOS", win32: "Windows", linux: "Linux" }[platform],
        phase: "unavailable",
        systemEnabled: false,
        accessibilityAsked: backend.accessibilityAsked,
        accessibilityFix: backend.accessibilityFix,
        error: "The native input helper could not start.",
      };
      broadcast();
    });
    child.on("exit", () => {
      if (child !== helperProcess) return;
      clearTimeout(permissionRestartTimer);
      forgetNativeHolds();
      for (const p of seats.values()) {
        stopRumble(p);
        p.gamepadCreated = false;
      }
      child = null;
      backend.phase = "stopped";
      backend.gamepadAvailable = false;
      backend.controllerCheck = undefined;
      backend.systemEnabled = false;
      if (backend.accessibilityFix?.state === "working") finishAccessibilityFix("failed", "The input helper stopped before finishing. Follow the steps below to allow access.");
      if (restartForPermission && !closing) {
        restartForPermission = false;
        backend.phase = "starting";
        startNativeHelper();
        return;
      }
      broadcast();
    });
  }
  // The normal helper checks trust each second. A bounded, read-only fresh process
  // also checks every five seconds while denied, covering macOS's cached TCC state.
  function probeAccessibility() {
    if (!startHelper || !helper || !child || permissionProbe || clock() - permissionProbeAt < 5000) return;
    permissionProbeAt = clock();
    const probe = permissionProbe = spawnHelper(helper, [...helperArgs, "--accessibility-probe"], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    let output = "";
    const timeout = setTimeout(() => probe.kill(), 2000); timeout.unref?.();
    const finish = () => { clearTimeout(timeout); if (permissionProbe === probe) permissionProbe = null; };
    probe.stdout.setEncoding("utf8");
    probe.stdout.on("data", chunk => { if (output.length < 2048) output += chunk; });
    probe.on("error", finish);
    probe.on("close", () => {
      finish();
      if (closing || backend.systemEnabled || restartForPermission || !child) return;
      try {
        const result = JSON.parse(output.trim());
        if (result.type !== "accessibility-probe" || result.trusted !== true) return;
      } catch { return; }
      restartForPermission = true;
      // EOF shuts down the helper cleanly; the exit handler restores its existing grants.
      const previous = child;
      permissionRestartTimer = setTimeout(() => { if (restartForPermission && child === previous) previous.kill(); }, 1500);
      permissionRestartTimer.unref?.();
      child.stdin.end();
    });
  }
  if (startHelper && helper) startNativeHelper();
  else
    backend = { phase: "test", gamepadAvailable: false, systemEnabled: false };
  function json(res, status, data) {
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(data));
  }
  const server = http.createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' ws: wss:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    );
    try {
      const url = new URL(req.url, "http://localhost"),
        hostname = new URL("http://" + req.headers.host).hostname;
      if (!allowedHosts.has(hostname) || !allowedOrigin(req.headers.origin))
        return json(res, 403, { error: "origin_denied" });
      if (url.pathname === "/health")
        return json(res, 200, {
          ok: true,
          version: updates?.status().currentVersion || "development",
          platform: process.platform,
        });
      if (url.pathname.startsWith("/api/")) {
        if (
          !isLocal(req) ||
          !equal(req.headers.authorization, "Bearer " + ownerToken)
        )
          return json(res, 403, { error: "owner_required" });
        if (url.pathname === "/api/updates" && req.method === "GET")
          return json(res, 200, updates?.status() || { enabled: false, channel: "development", currentVersion: null });
        if (url.pathname === "/api/updates/check" && req.method === "POST")
          return json(res, 200, updates ? await updates.check(true) : { enabled: false });
        if (url.pathname === "/api/updates/install" && req.method === "POST") {
          if (!(await updates?.install())) return json(res, 409, { error: "update_not_ready", message: "No update is ready to install." });
          return json(res, 202, updates.status());
        }
        if (await deckAPI(req, res, url)) return;
        if (url.pathname === "/api/qr" && req.method === "GET") {
          // ?away=1: the relay link alone, for a phone browser on another network.
          const link = url.searchParams.get("away") === "1" ? remoteCtl?.status().joinURL : qrLink();
          if (!link) return json(res, 404, { error: "not_available" });
          const svg = await QRCode.toString(link, {
            type: "svg",
            margin: 2,
            width: 300,
            // A code on a screen is never smudged: the lowest correction level keeps it less dense.
            errorCorrectionLevel: "L",
          });
          res.writeHead(200, {
            "Content-Type": "image/svg+xml",
            "Cache-Control": "no-store",
          });
          return res.end(svg);
        }
        if (url.pathname === "/api/status" && req.method === "GET")
          return json(res, 200, {
            ...state(true),
            backend,
            presets: presetCatalog(),
            ...deckCatalog(),
            joinURL: qrLink(),
            askNewPhones: phoneSettings.askNewPhones,
            manifest: manifest(),
          });
        if (url.pathname === "/api/windows/report" && req.method === "GET" && platform === "win32" && deckDirectory) {
          const report = await windowsReport({ directory: deckDirectory, backend, version: updates?.status().currentVersion || "development" });
          res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": 'attachment; filename="ControllerPlus-report.txt"', "Cache-Control": "no-store" });
          return res.end(report);
        }
        if (url.pathname === "/api/decks" && req.method === "GET") return json(res, 200, deckCatalog());
        if (url.pathname === "/api/apps" && req.method === "GET") {
          // Installed apps for the picker, read again at most once a minute.
          if (!appsCache || clock() - appsCache.at > 60000 || url.searchParams.has("refresh")) appsCache = { at: clock(), list: await readApps().catch(() => []) };
          return json(res, 200, appsCache.list.map((a) => ({ id: a.id, name: a.name, value: a.value, icon: a.icon && appIconCache ? "/api/apps/icon/" + a.id : null })));
        }
        if (url.pathname.startsWith("/api/apps/icon/") && req.method === "GET") {
          const id = url.pathname.slice("/api/apps/icon/".length), app = appsCache?.list.find((a) => a.id === id);
          const png = app && /^[0-9a-f]{16}$/.test(id) ? await appIcon(app, { cache: appIconCache, platform }).catch(() => null) : null;
          if (!png) return json(res, 404, { error: "not_found" });
          res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "private, max-age=86400" });
          return res.end(png);
        }
        if (url.pathname === "/api/front-app" && req.method === "GET") {
          // "Pick the app" in the Deck editor: ask the helper for the app in front, briefly wait.
          const asked = native({ type: "front-app" });
          if (asked) await new Promise((resolve) => setTimeout(resolve, 400));
          const field = { darwin: "mac", win32: "windows", linux: "linux" }[platform];
          return json(res, 200, { supported: asked && backend.frontAppSupported !== false && !!frontApp.id, platform: field, id: frontApp.id || "", name: frontApp.name || "" });
        }
        if (url.pathname === "/api/steam/library" && req.method === "GET") {
          steamCache = await readSteamLibrary();
          return json(res, 200, steamCache.map(g => ({ appId: g.appId, name: g.name, ...(g.art ? { art: "/api/steam/art/" + g.appId } : {}) })));
        }
        if (url.pathname.startsWith("/api/steam/art/") && req.method === "GET") {
          const appId = url.pathname.slice("/api/steam/art/".length);
          if (!/^[1-9][0-9]{0,9}$/.test(appId)) return json(res, 404, { error: "not_found" });
          steamCache ??= await readSteamLibrary();
          const art = steamCache.find(g => g.appId === appId)?.art;
          if (!art || !path.isAbsolute(art) || !(await fs.stat(art)).isFile() || (await fs.stat(art)).size > 10 * 1024 * 1024) return json(res, 404, { error: "not_found" });
          res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "no-store" }); return res.end(await fs.readFile(art));
        }
        if (url.pathname.startsWith("/api/decks/") && req.method === "DELETE") {
          const id = url.pathname.slice("/api/decks/".length);
          if (!validDeckId(id)) return json(res, 400, { error: "invalid_deck" });
          for (const seat of seats.values()) if (controllerChoice(seat).deckId === id) { release(seat); seat.controller = { kind: "gamepad" }; }
          const removed = await decks.remove(id); stopOrphanSounds(); permission(true); broadcast(); return json(res, removed ? 200 : 404, { ok: removed });
        }
        if (["/api/action", "/api/decks"].includes(url.pathname) && req.method === "POST") {
          if (
            !String(req.headers["content-type"]).startsWith("application/json")
          )
            return json(res, 415, { error: "json_required" });
          let raw = "";
          for await (const chunk of req) {
            raw += chunk;
            if (Buffer.byteLength(raw) > (url.pathname === "/api/decks" ? 1048576 : 131072))
              return json(res, 413, { error: "too_large" });
          }
          let body;
          try {
            body = JSON.parse(raw);
          } catch {
            return json(res, 400, { error: "invalid_json" });
          }
          if (!body || typeof body !== "object")
            return json(res, 400, { error: "invalid_action" });
          if (url.pathname === "/api/decks") {
            let saved;
            try { saved = await decks.save(body); }
            catch (error) { return json(res, error.code ? 500 : 400, { error: error.code ? "deck_save_failed" : "invalid_deck" }); }
            for (const seat of seats.values()) if (controllerChoice(seat).deckId === saved.id) { release(seat); currentPage(seat); followApp(seat); }
            stopOrphanSounds(); broadcast(); return json(res, 200, saved);
          }
          const p = seats.get(body.playerId);
          if (body.action === "controller" && p) {
            let choice;
            try { choice = validateChoice({ kind: body.kind, ...(Object.hasOwn(body, "deckId") ? { deckId: body.deckId } : {}) }); }
            catch { return json(res, 400, { error: "invalid_controller" }); }
            if (choice.kind === "deck" && !decks.get(choice.deckId)) return json(res, 400, { error: "invalid_deck" });
            if (choice.kind !== "gamepad" && !p.ws) return json(res, 409, { error: "phone_disconnected" });
            if (choice.kind !== "gamepad" && (!p.ws.secure || p.ws.remote)) return json(res, 409, { error: "secure_phone_required" });
            await assignController(p,choice);
            return json(res, 200, { ok: true });
          }
          if (["accessibility-open", "accessibility-fix"].includes(body.action)) {
            if (backend.os !== "macOS") return json(res, 400, { error: "mac_only" });
            if (body.action === "accessibility-fix") {
              if (backend.accessibilityFix?.state === "working") return json(res, 409, { error: "fix_in_progress", message: "Fix it is already running." });
              backend.accessibilityFix = { state: "working", message: "Clearing this app's old permission…" };
            }
            backend.accessibilityAsked = true;
            const accepted = native({ type: body.action });
            if (!accepted && body.action === "accessibility-fix") finishAccessibilityFix("failed", "The input helper is unavailable. Follow the steps below to allow access.");
            permission(true); broadcast(); return json(res, 200, { ok: true });
          }
          if (body.action === "preset-edit-phone" && p) {
            let result;
            try { result = await presets.action({ action: "preset-edit", id: body.preset?.id, preset: body.preset, copy: p.ownedPresetId !== body.preset?.id, name: body.preset?.name !== presets.get(body.preset?.id)?.name ? body.preset?.name : (p.name + " keys").slice(0,40), pairing: p.pairingId }); }
            catch (error) { return json(res, 400, { error: "invalid_preset", message: error.message }); }
            p.ownedPresetId = result.id;
            choosePreset(p, presets.get(result.id));
            p.layoutApproved = true;
            if (p.pairingId) await presets.grantLayout(p.pairingId);
            permission(true); broadcast(); return json(res, 200, { ok: true, ...result, presets: presetCatalog() });
          }
          if (typeof body.action === "string" && body.action.startsWith("preset-")) {
            let result;
            try { result = await presets.action(body); }
            catch (error) { return json(res, error.code ? 500 : 400, { error: "invalid_preset", message: error.code ? "Presets could not be saved. Check the state folder and try again." : error.message }); }
            if (["preset-save", "preset-reset", "preset-delete"].includes(body.action)) {
              for (const seat of seats.values())
                if ((seat.profile.presetId || seat.profile.mode) === body.id)
                  choosePreset(seat, presets.get(body.id) || presets.get("gamepad"));
              permission(true);
            }
            broadcast();
            return json(res, 200, { ok: true, ...result, presets: presetCatalog() });
          } else if (body.action === "check-controller" && platform === "win32") {
            native({ type: "controller-check" });
          } else if (body.action === "install-xbox-driver") {
            // This branch is behind the loopback + owner-token checks above.
            // No WebSocket/phone command can invoke it or choose an executable.
            if (platform !== "win32")
              return json(res, 400, { error: "windows_only" });
            if (installingDriver)
              return json(res, 409, { error: "driver_install_in_progress" });
            if (backend.os !== "Windows" || backend.vigemBus !== "missing")
              return json(res, 409, { error: "driver_install_not_needed" });
            installingDriver = true;
            backend.driverInstall = "installing";
            backend.driverMessage = undefined;
            broadcast();
            try {
              const result = await installDriver();
              backend.driverInstall = result.restartRequired ? "restart-required" : "finished";
            } catch (error) {
              backend.driverInstall = "failed";
              backend.driverMessage = error.message || "Driver setup could not finish. Keys and mouse still works.";
              return json(res, 500, {
                error: "driver_install_failed",
                message: backend.driverMessage,
              });
            } finally {
              installingDriver = false;
              native({ type: "probe" });
              broadcast();
            }
          } else if (body.action === "rotate") {
            joinToken = token();
            expiry = clock() + 12 * 3600000;
            remoteCtl?.rotate();
          } else if (body.action === "let-in" && p) {
            // The owner lets a waiting phone in. Its input starts from rest; an app that asked to
            // be remembered receives its key on this live, pinned connection.
            if (!p.approved) {
              if (p.pendingRemember && pairings?.full && !pairings.has?.(p.pendingRemember.device)) delete p.pendingRemember;
              p.approved = true;
              p.layoutApproved = true;
              if (p.pairingId) await presets.grantLayout(p.pairingId);
              release(p);
              p.input = NEUTRAL();
              // The credential travels only over the encrypted direct connection.
              if (p.pendingRemember && p.ws?.secure && !p.ws.remote) {
                if (p.pairingUpdates) {
                  const issued = pairings.create(p.pendingRemember);
                  const choice = controllerChoice(p);
                  p.pairingId = issued.id;
                  delete p.pendingRemember;
                  // The phone gets its credential even if a saved choice could not be written.
                  await Promise.all([decks.assign(issued.id, choice), presets.assign(issued.id, presets.resolve(p.profile).id), presets.grantLayout(issued.id)])
                    .catch(() => { backend.presetError = "This phone's choices could not be saved."; });
                  await pairings.flush();
                  if (p.approved && p.pairingId === issued.id && pairings.key(issued.id))
                    send(p.ws, { type: "paired", pairing: issued, computer: computerInfo(), keyPin: keyPin() });
                } else p.ws.close(1012, "Let in");
              }
              permission(true);
            }
          } else if (body.action === "ask-new-phones") {
            if (typeof body.enabled !== "boolean") return json(res, 400, { error: "invalid_setting" });
            try { await phoneSettings.set({ askNewPhones: body.enabled }); }
            catch { return json(res, 500, { error: "setting_not_saved", message: "The setting could not be saved." }); }
          } else if (body.action === "allow-system" && p) {
            if (!p.ws) return json(res, 409, { error: "phone_disconnected" });
            // Mouse, keyboard and typing travel as events through the relay for a phone on
            // another network, so they stay limited to phones on this computer's network.
            if (body.enabled === true && p.ws.remote)
              return json(res, 409, {
                error: "local_network_required",
                message: "Mouse and keyboard control works for phones on the same network as this computer.",
              });
            if (body.enabled === true && !p.ws.secure)
              return json(res, 409, {
                error: "secure_phone_required",
                message:
                  "Use the native phone app for encrypted mouse and keyboard control.",
              });
            for (const other of seats.values())
              if (body.enabled === true && other !== p && (other.systemAllowed || other.presetMouseAllowed)) {
                other.neutral = false;
                release(other);
                other.systemAllowed = false;
                other.presetMouseAllowed = false;
                other.systemRequested = false;
              }
            release(p);
            if (body.preset === true) {
              p.presetMouseAllowed = body.enabled === true;
              p.layoutApproved = body.enabled === true;
              if (p.pairingId) await presets.grantLayout(p.pairingId, p.layoutApproved);
              if (p.presetMouseAllowed) p.systemRequested = false;
            } else {
              p.systemAllowed = body.enabled === true;
              p.systemRequested = p.systemAllowed;
            }
            permission(true);
          } else if (body.action === "mode" && p) {
            const id = body.presetId ?? body.mode;
            const preset = validId(id) && presets.get(id);
            if (!preset) return json(res, 400, { error: "invalid_mode", message: "Choose an existing preset." });
            // Only the local owner can choose a preset. A phone supplies control positions,
            // never key names, mappings or preset IDs. This owner choice approves the layout.
            if (p.pairingId) await presets.assign(p.pairingId, preset.id);
            choosePreset(p, preset);
            p.layoutApproved = true;
            if (p.pairingId) await presets.grantLayout(p.pairingId);
            permission(true);
          } else if (body.action === "profile" && p) {
            const d = body.profile;
            if (
              !d ||
              !Number.isFinite(d.deadzone) ||
              d.deadzone < 0 ||
              d.deadzone > 0.4 ||
              !Array.isArray(d.buttons) ||
              d.buttons.length !== 16 ||
              d.buttons.some((n) => !Number.isInteger(n) || n < 0 || n > 15)
            )
              return json(res, 400, { error: "invalid_profile" });
            release(p);
            p.profile = {
              mode: p.profile.mode,
              presetId: p.profile.presetId,
              deadzone: d.deadzone,
              invertY: d.invertY === true,
              buttons: [...d.buttons],
            };
          } else if (body.action === "phone-settings" && p) {
            // The owner sets the phone's own settings: only rows and choices the phone offered.
            const set = body.set, entries = set && typeof set === "object" && !Array.isArray(set) ? Object.entries(set) : [];
            if (!p.settings || !entries.length || entries.length > 32 || entries.some(([id, value]) => !p.settings.some((r) => r.id === id && r.options.some((o) => o[0] === value))))
              return json(res, 400, { error: "invalid_settings", message: "That setting is not available on this phone." });
            if (!p.ws) return json(res, 409, { error: "phone_disconnected", message: "The phone is not connected." });
            send(p.ws, { type: "settings", set: Object.fromEntries(entries) });
          } else if (body.action === "forget" && typeof body.pairing === "string") {
            try { await forgetPairing(body.pairing); }
            catch {
              return json(res, 500, { error: "preset_cleanup_failed", message: "Phone forgotten, but its saved preset choice could not be removed." });
            }
          } else if (body.action === "remove" && p) {
            // Revoke admission before closing the seat, even if preset cleanup fails.
            if (p.pairingId) {
              try { await forgetPairing(p.pairingId, "removed"); }
              catch { backend.presetError = "Phone removed, but its saved preset choice could not be removed."; }
            }
            endRemote(p, "removed");
            discardHandoff(p);
            release(p);
            p.kicked = true;
            p.resume = null;
            p.ws?.close(4003, "Removed");
            native({ type: "remove", player: p.slot });
            seats.delete(p.id);
            joinToken = token();
            // The QR code carries the relay link too: renew it so a removed phone cannot return.
            remoteCtl?.rotate();
            permission(true);
          } else return json(res, 400, { error: "invalid_action" });
          broadcast();
          return json(res, 200, { ok: true });
        }
        return json(res, 404, { error: "not_found" });
      }
      if (req.method !== "GET" && req.method !== "HEAD")
        return json(res, 405, { error: "method_not_allowed" });
      const pathname = decodeURIComponent(url.pathname);
      if (
        pathname.includes("..") ||
        pathname.includes("\\") ||
        pathname.split("/").some((p) => p.startsWith("."))
      )
        return json(res, 404, { error: "not_found" });
      const key =
        pathname === "/join"
          ? "sdk/web/controller.html"
          : pathname === "/" || pathname === "/desktop"
            ? "web/desktop.html"
            : pathname.replace(/^\//, "");
      if (!/^(sdk\/(web|src|assets|vendor|examples\/games)\/|web\/)/.test(key))
        return json(res, 404, { error: "not_found" });
      const data = await asset(key);
      res.writeHead(200, {
        "Content-Type": mime[path.extname(key)] || "application/octet-stream",
        "Cache-Control": "no-cache",
      });
      res.end(req.method === "HEAD" ? undefined : data);
    } catch (error) {
      json(res, error.code === "ENOENT" ? 404 : 500, {
        error: "request_failed",
      });
    }
  });
  const deckAPI = createDeckAPI({ services: deckServices, decks, platform, json, changed() { stopOrphanSounds(); broadcast(); } });
  // A looping sound plays until its key is pressed again. When no saved key plays it any more
  // (its key or deck was deleted, or the action changed), stop it.
  function stopOrphanSounds() {
    if (!playingSounds.size) return;
    const used = new Set();
    for (const d of decks.list()) for (const page of d.pages) for (const key of page.keys) for (const a of [key.action, key.hold, key.double]) {
      for (const x of a?.type === "multi" ? a.steps.map((s) => s.action) : [a]) if (x?.type === "sound") used.add(x.file);
    }
    for (const id of [...playingSounds]) if (!used.has(id)) { playingSounds.delete(id); native({ type: "sound-stop", id }); }
  }
  const secureServer = tls
    ? https.createServer(
        { key: tls.key, cert: tls.cert, minVersion: "TLSv1.2" },
        server.listeners("request")[0],
      )
    : null;
  const wss = new WebSocketServerImpl({
    noServer: true,
    maxPayload: MAX_FRAME_BYTES,
    perMessageDeflate: false,
  });
  let attempts = new Map();
  const upgrade = (req, socket, head) => {
    const key = req.socket.remoteAddress,
      now = clock();
    let a = attempts.get(key);
    if (!a || now - a.time > 60000) {
      a = { time: now, n: 0 };
      attempts.set(key, a);
    }
    if (
      ++a.n > 60 ||
      clients.size >= 32 ||
      !allowedHosts.has(new URL("http://" + req.headers.host).hostname) ||
      !allowedOrigin(req.headers.origin) ||
      new URL(req.url, "http://local").pathname !== "/ws"
    ) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.local = isLocal(req);
      ws.secure = !!req.socket.encrypted;
      wss.emit("connection", ws);
    });
  };
  server.on("upgrade", upgrade);
  secureServer?.on("upgrade", upgrade);
  wss.on("connection", (ws) => {
    clients.add(ws);
    let n = 0,
      window = clock();
    const timer = setTimeout(() => {
      if (!ws.role) ws.close(4000, "Pair first");
    }, 5000);
    ws.on("error", () => {});
    // The same refusal is not sent on every touch, and not swallowed for good either: a player
    // who tries again a few seconds later is told again.
    const refusals = new Map();
    const fail = (code, message, close = false) => {
      const key = code + "\n" + message, now = clock();
      if (!close && now - (refusals.get(key) ?? -Infinity) < 3000) return;
      refusals.set(key, now);
      send(ws, { type: "error", code, message });
      if (close) ws.close(4003, code);
    };
    ws.on("message", (raw, isBinary) => {
      if (ws.readyState !== 1) return;
      try {
        if (clock() - window > 1000) {
          n = 0;
          window = clock();
        }
        const frameSeat = ws.seat && seats.get(ws.seat);
        const frameLimit = ws.secure && !ws.remote && frameSeat?.ws === ws && frameSeat.approved && !frameSeat.kicked ? 1024 : 150;
        if (++n > frameLimit) return fail("rate_limited", "Too many messages.", true);

        if (isBinary) {
          // Compact input and pings (wire format 1) from a phone that negotiated them.
          const p = ws.seat && seats.get(ws.seat);
          if (!p || p.ws !== ws || !p.wire) return fail("invalid_binary", "Invalid controller message.", true);
          p.lastSeen = clock();
          const kind = frameKind(raw);
          if (kind === KIND.PING) return void ws.send(encodePong(decodePing(raw).id));
          if (kind !== KIND.INPUT) return fail("invalid_binary", "Invalid controller message.", true);
          const { seq, input } = decodeInput(raw);
          if (p.wseq !== undefined && seq !== p.wseq && !seqNewer(seq, p.wseq)) return;
          // A duplicate from the live direct connection is a checked refresh.
          // A candidate's packet only becomes activity when directInput commits.
          if (seq === p.wseq) {
            if (!sameInput(input, p.wpacket)) return;
            if (p.neutral && !p.handoff) { directInput(p, p.wpacket); return; }
            if (!p.handoff) p.lastInput = clock();
            return;
          }
          p.wseq = seq;
          p.wpacket = input;
          directInput(p, input);
          return;
        }
        const f = parseFrame(raw);
        if (ws.seat) {
          const live = seats.get(ws.seat);
          if (live) live.lastSeen = clock();
        }
        if (!ws.role) {
          validateHello(f);
          if (f.features !== undefined && (!Array.isArray(f.features) || f.features.length > 24
              || f.features.some(name => typeof name !== "string" || name.length > 48)))
            return fail("invalid_hello", "Invalid controller features.", true);
          // A remembered phone has no current room code; its pairing key admits it instead.
          if (f.room !== room && !(f.role === "player" && f.pairing))
            return fail("room_expired", "This pairing code has expired.", true);
          if (f.role === "host") {
            if (!ws.local || !equal(f.token, ownerToken))
              return fail(
                "unauthorized",
                "Desktop owner access required.",
                true,
              );
            ws.role = "host";
          } else if (f.role === "player") {
            let p,
              remembered = null,
              handoff = null;
            if (f.pairing) {
              if (!ws.secure)
                return fail("secure_phone_required", "Reconnect from the Controller+ app.", true);
              remembered = pairings?.verify(f.pairing.id, f.pairing.secret) || null;
              if (!remembered)
                return fail(
                  "pairing_revoked",
                  "This computer no longer remembers this phone. Scan its code again.",
                  true,
                );
              p = [...seats.values()].find((s) => s.pairingId === remembered.id && !s.kicked);
              // A second hello cannot resolve another candidate's boundary.
              // Keep that candidate and its retained connection as one owner.
              if (desktopConnectionState(p) === "candidate")
                return fail("invalid_resume", "This seat moved to another connection.", true);
              if (p?.approved && p.ws?.remote && p.ws.readyState === 1) {
                const activity = remoteCtl?.inputActivity?.(p.remoteId);
                if (activity) p.lastInput = Math.max(p.lastInput, clock() - activity.age);
                handoff = { ws: p.ws, candidate: ws, remoteId: p.remoteId, route: p.route, deadline: clock() + 4000,
                  peer: remoteCtl?.peerRoute?.(p.remoteId),
                  peerCap: f.features?.includes("peer-drain"),
                  peerDrain: f.features?.includes("peer-drain") && remoteCtl?.peerDrain?.(p.remoteId)?.active,
                  relayStamp: activity?.stamp, drain: f.features?.includes("relay-drain") ? token() : null, pending: [] };
              } else {
                p?.ws?.close(4001, "Resumed");
              }
            }
            if (!p && f.resume) {
              p = [...seats.values()].find(
                (p) =>
                  equal(p.resume, f.resume) &&
                  !p.kicked &&
                  (p.ws || p.until > clock()),
              );
              if (!p && !remembered)
                return fail(
                  "invalid_resume",
                  "Reconnect ticket expired.",
                  true,
                );
              if (desktopConnectionState(p) === "candidate")
                return fail("invalid_resume", "This seat moved to another connection.", true);
              p?.ws?.close(4001, "Resumed");
            }
            // At the remembered-phones bound a phone still joins; it is simply not remembered.
            const canRemember = !!f.remember && ws.secure && pairings && (!pairings.full || pairings.has?.(f.remember.device));
            if (!p) {
              if (!remembered && (clock() > expiry || !equal(f.token, joinToken)))
                return fail("unauthorized", "Scan the current QR code.", true);
              if (seats.size >= 8)
                return fail(
                  "room_full",
                  "All controller slots are in use.",
                  true,
                );
              p = newSeat(f.name, remembered?.id);
            }
            if (!handoff) release(p);
            else p.handoff = handoff;
            p.systemAllowed = false;
            p.presetMouseAllowed = false;
            p.systemRequested = false;
            p.ws = ws;
            p.surfaceFeatures = ["surface-quick","surface-keyboard-live"].filter(name => f.features?.includes(name));
            // Returning local controls replace the temporary remote gamepad.
            if (handoff && deckGranted(p)) release(p);
            p.app = f.app && typeof f.app === "object" ? { platform: String(f.app.platform || "").slice(0, 16), version: String(f.app.version || "").slice(0, 16) } : null;
            followApp(p);
            permission();
            // Back on this network: the seat is a local one again.
            delete p.remoteId;
            if (!handoff) delete p.remoteConnection;
            delete p.route;
            p.lastSeen = clock();
            p.resume = token();
            p.until = clock() + 300000;
            if (!handoff) p.lastInput = clock();
            p.seq = -1;
            ws.role = "player";
            ws.seat = p.id;
            if (remembered && !approvePairing(p, remembered.id))
              return fail("pairing_revoked", "This computer no longer remembers this phone. Scan its code again.", true);
            if (!remembered && p.pairingId && !approvePairing(p, p.pairingId)) p.approved = false;
            // A phone that joined by QR over the encrypted connection and asked to be
            // remembered gets a pairing key, shown to it once.
            let issued = null;
            // A phone the owner has not let in yet is remembered only once it is let in.
            p.pairingUpdates = f.pairingUpdates === 1;
            if (!remembered && canRemember && !p.approved) p.pendingRemember = { device: f.remember.device, name: f.remember.name || p.name, platform: f.remember.platform };
            // A seat resumed over a plain connection is never handed a credential later (Let in).
            if (!ws.secure) delete p.pendingRemember;
            if (!remembered && canRemember && p.approved) {
              delete p.pendingRemember;
              // A phone remembered again on its own seat replaces its credential: Remove must
              // not leave an earlier one of this same seat valid.
              if (p.pairingId) pairings.remove?.(p.pairingId);
              issued = pairings.create({
                device: f.remember.device,
                name: f.remember.name || p.name,
                platform: f.remember.platform,
              });
              const previousChoice = controllerChoice(p);
              p.pairingId = issued.id;
              decks.assign(issued.id, previousChoice).catch(() => { backend.deckError = "This phone's controller choice could not be saved."; broadcast(); });
              Promise.all([presets.assign(issued.id, presets.resolve(p.profile).id), ...(p.layoutApproved ? [presets.grantLayout(issued.id)] : [])]).catch(() => {
                backend.presetError = "This phone's preset could not be saved.";
                broadcast();
              });
            }
            refreshDeckState(p);
            p.wire = f.wire === 1;
            p.wseq = undefined;
            p.wpacket = p.jpacket = undefined;
            send(ws, {
              type: "welcome",
              role: "player",
              room,
              playerId: p.id,
              // Understands "status" frames (the phone's network) and "settings" frames (the
              // controller's own settings, which the owner can see and set from this computer).
              features: p.surfaceFeatures,
              status: 1,
              settings: 1,
              eventRate: 100,
              ...(p.wire ? { wire: 1 } : {}),
              resume: p.resume,
              pending: !p.approved,
              ...(!p.approved ? { pairingCode: p.pairingCode } : {}),
              computer: computerInfo(),
              ...(ws.secure ? { keyPin: keyPin() } : {}),
              ...(issued ? { pairing: issued } : {}),
              manifest: manifest(),
              tier: "local",
              connection: { route: "local" },
              ...(handoff ? { handoff: true, ...(handoff.drain ? { handoffDrain: handoff.drain, ...(f.features?.includes("peer-drain") ? { peerDrain: true } : {}) } : {}) } : {}),
            });
            if (handoff) sendRumble(p);
          } else
            return fail(
              "forbidden",
              "This companion accepts controller connections.",
              true,
            );
          clearTimeout(timer);
          if (ws.role === "host")
            send(ws, {
              type: "welcome",
              room,
              role: "host",
              manifest: manifest(),
              tier: "local",
              connection: { route: "local" },
            });
          broadcast();
          return;
        }
        const p = seats.get(ws.seat);
        if (p && p.ws !== ws)
          return fail(
            "invalid_resume",
            "This seat moved to another connection.",
            true,
          );
        if (f.type === "input" && p) {
          if (!Number.isInteger(f.seq) || f.seq < p.seq) return;
          const input = applyInput(f.seq === p.seq ? p.jpacket : p.handoff?.pending.at(-1) || p.input, f);
          if (f.seq === p.seq) {
            if (!sameInput(input, p.jpacket)) return;
            if (p.neutral && !p.handoff) { directInput(p, p.jpacket); return; }
            if (!p.handoff) p.lastInput = clock();
            return;
          }
          p.seq = f.seq;
          p.jpacket = input;
          directInput(p, input);
          return;
        }
        if (f.type === "event" && p) return playerEvent(p, f, fail, ws);
        // The phone's network (Wi-Fi, mobile data). Phones on this computer's network are local;
        // a phone that reports mobile data joined from elsewhere.
        if (f.type === "status" && p) {
          if (["wifi", "cellular", "ethernet", "other", "unknown"].includes(f.network)) p.network = f.network;
          return;
        }
        if (f.type === "settings" && p) {
          const rows = validSettings(f.settings);
          if (!rows) return; // A newer settings schema is not a player error.
          p.settings = rows;
          broadcast();
          return;
        }
        if (f.type === "pong") {
          if (p && f.at === p.pingAt) {
            p.pingMs = Math.max(0, clock() - p.pingAt);
            p.pingAt = null;
            broadcast();
          }
          return;
        }
        if (f.type === "ping") return send(ws, { type: "pong", at: f.at });
        // Unknown extension frames do not break older/newer controller combinations.
      } catch (error) {
        fail(
          error.code || "invalid_frame",
          error.message || "Invalid message.",
          true,
        );
      }
    });
    ws.on("close", () => {
      clearTimeout(timer);
      clients.delete(ws);
      const p = seats.get(ws.seat);
      if (p?.ws === ws) {
        if (p.handoff) { abandonHandoff(p); return; }
        release(p);
        p.ws = null;
        p.until = clock() + 300000;
        p.systemAllowed = false;
        p.presetMouseAllowed = false;
        permission();
      }
      broadcast();
    });
  });
  const watchdog = setInterval(() => {
    if (
      [...seats.values()].some(
        (p) => ((p.systemAllowed || p.presetMouseAllowed || p.gameKeysAllowed) && liveInput(p)) || (deckGranted(p) && clock() - p.lastSeen < 5000),
      )
    )
      native({ type: "system-heartbeat" });
    if (tls && clock() - identityCheckedAt > 1000 && !identityRefresh) {
      identityCheckedAt = clock();
      void refreshIdentity().catch(() => {}); // An uncovered address is never advertised on failure.
    }
    for (const p of seats.values()) {
      if (p.handoff && clock() >= p.handoff.deadline) abandonHandoff(p);
      if (p.handoff?.drainDeadline && clock() >= p.handoff.drainDeadline) {
        p.handoff.peerDrain ||= p.handoff.peerCap && remoteCtl?.peerDrain?.(p.handoff.remoteId)?.active;
        // A negotiated button stream cannot be replaced by an unproved snapshot.
        // Keep the bounded deadline, but restore its working route on drain failure.
        if (p.handoff.peerDrain && !p.handoff.ended) abandonHandoff(p);
        else commitDrained(p, true);
      }
      if (p.ws && !p.ws.remote) {
        if (clock() - (p.lastPing || 0) > 2000) {
          p.lastPing = clock();
          p.pingAt = clock();
          send(p.ws, { type: "ping", at: p.pingAt });
        }
        if (clock() - p.lastSeen > 5000) {
          p.ws.terminate();
          continue;
        }
      }
      const activity = inputActivity(p);
      if (activity.age > activity.window || activity.owner?.readyState !== 1) {
        if (activity.owner?.remote) remoteCtl?.expireInput?.(activity.owner.rid);
        // An already neutral retained snapshot needs no synthetic release
        // while its boundary is pending. A held snapshot still expires.
        const held = p.input.axes.some(v => v !== 0) || p.input.buttons.some(v => v !== 0);
        if (!p.handoff || held || activity.owner?.readyState !== 1) release(p, false);
      } else if (!p.neutral && clock() - (p.deliveredAt ?? -Infinity) >= 250) {
        // The native helper has its own watchdog. Refresh its checked current
        // snapshot while the authoritative connection is fresh. Reconciliation
        // keeps key/button effects deduplicated; ordered history is untouched.
        deliver(p);
      }
      if (!p.ws && p.until < clock()) {
        native({ type: "remove", player: p.slot });
        seats.delete(p.id);
      }
    }
    if (attempts.size > 256)
      attempts = new Map(
        [...attempts].filter(([, v]) => clock() - v.time < 60000),
      );
  }, 250);
  watchdog.unref();
  let lastTimerView = "";
  const deckTicker = setInterval(() => {
    const shown = [...seats.values()].filter(p => deckGranted(p) && assignedDeck(p));
    deckServices.obs.setVisible(shown.length > 0);
    const timers = JSON.stringify(shown.map(p => decks.values(controllerChoice(p).deckId).timers));
    if (timers !== lastTimerView) { lastTimerView = timers; scheduleDeckViews(); }
  }, 250);
  deckTicker.unref();
  const rumbleTimer = setInterval(() => {
    retryRumbleStops();
    for (const p of seats.values())
      // Refresh each tick. A barely early tick must not skip a whole interval and
      // let the phone's 250 ms effect expire, especially while changing routes.
      if (p.rumble) sendRumble(p);
  }, 125);
  rumbleTimer.unref();
  const permissionTimer = setInterval(() => {
    if (backend.os === "macOS" && !backend.systemEnabled && [...seats.values()].some(p => p.approved && p.ws && (activePreset(p).kind !== "gamepad" || deckGranted(p)))) {
      native({ type: "system-permission", enabled: true, prompt: false });
      probeAccessibility();
    }
  }, 1000);
  permissionTimer.unref();
  let mouseAt = clock();
  const mouseTimer = setInterval(() => {
    const now = clock(), elapsed = now - mouseAt;
    mouseAt = now;
    for (const p of seats.values()) {
      if (!p.approved || deckGranted(p) || p.neutral || p.systemRequested || !backend.systemEnabled || !liveInput(p)) continue;
      const preset = activePreset(p);
      if (preset.kind === "gamepad") continue;
      const { axes, buttons } = shapedInput(p);
      const pulses = mappedOutput(p, preset, axes, buttons);
      reconcile();
      for (const target of pulses) pulseTarget(p, target);
      if (!mouseAllowed(p)) continue;
      const output = presetOutput(preset, axes, buttons, true, elapsed);
      for (const [field, action] of [["movement", "move"], ["scroll", "scroll"]]) {
        const remainder = field === "movement" ? (p.mouseRemainder ||= [0, 0]) : (p.scrollRemainder ||= [0, 0]);
        // macOS scrolls in pixels; the Windows/Linux helpers use wheel notches.
        const units = field === "scroll" && backend.os !== "macOS" ? 1 / 40 : 1;
        const delta = output[field].map((value, i) => { remainder[i] += value * units; const whole = Math.trunc(remainder[i]); remainder[i] -= whole; return whole; });
        if (delta[0] || delta[1]) native({ type: "system", action, x: delta[0], y: delta[1] });
      }
    }
  }, 16);
  mouseTimer.unref();
  const trackpadTimer = setInterval(() => {
    const p = trackpadOwner;
    if (!p) return;
    if (!positionTrackpad() || !backend.systemEnabled || !p.approved || !deckGranted(p)
        || controllerChoice(p).kind !== "trackpad" || p.ws?.readyState !== 1) { cancelTrackpad(p); return; }
    for (const frame of p.trackpadFeel.scroll.tick(clock())) native(frame);
  }, 16);
  trackpadTimer.unref();
  return {
    server,
    seats,
    getBackend: () => backend,
    ownerToken,
    room,
    qrLink,
    refreshIdentity,
    native,
    view,
    // Feeds one message as if the native helper sent it (tests and diagnostics).
    helperMessage: (frame) => processNative(frame),
    async listen() {
      await deckServices.initialize();
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, resolve);
      });
      port = server.address().port;
      if (secureServer) {
        await new Promise((resolve, reject) => {
          secureServer.once("error", reject);
          secureServer.listen(securePort, host, resolve);
        });
        securePort = secureServer.address().port;
      }
      remoteCtl?.start();
      return {
        port,
        tlsPort: securePort,
        ownerURL: `http://localhost:${port}/desktop#${new URLSearchParams({ room, token: ownerToken })}`,
        joinURL: qrLink(),
      };
    },
    async close() {
      closing = true;
      if (monitorTimer) clearTimeout(monitorTimer);
      clearInterval(watchdog);
      clearInterval(rumbleTimer);
      clearInterval(mouseTimer);
      clearInterval(trackpadTimer);
      clearInterval(permissionTimer);
      permissionProbe?.kill();
      clearTimeout(permissionRestartTimer);
      clearInterval(deckTicker);
      clearTimeout(liveTimer);
      await deckServices.close();
      remoteCtl?.close();
      for (const p of seats.values()) { discardHandoff(p); release(p); p.ws = null; }
      native({ type: "system-permission", enabled: false });
      fallback?.close();
      const helperChild = child;
      const helperExit = helperChild && helperChild.exitCode === null ? new Promise(resolve => {
        const timer = setTimeout(() => helperChild.kill("SIGKILL"), 1500);
        helperChild.once("exit", () => { clearTimeout(timer); resolve(); });
        helperChild.stdin.end();
      }) : Promise.resolve();
      for (const ws of clients) ws.terminate();
      await new Promise((r) => wss.close(r));
      await new Promise((r) => server.close(r));
      if (secureServer) await new Promise((r) => secureServer.close(r));
      await Promise.all([presets.flush(), decks.flush(), pairings?.flush?.(), actionPending, helperExit]);
      if (monitorTimer) clearTimeout(monitorTimer);
    },
  };
}

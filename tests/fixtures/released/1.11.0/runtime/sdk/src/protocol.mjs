import { NEUTRAL } from "./controls.mjs";

export const VERSION = 1;
/** This SDK's version; the browser controller reports it as its app version. */
export const SDK_VERSION = "0.8.0";
/**
 * Controller app versions. A phone says which app and version it is in its hello
 * (`app: { platform, version }`); a game can require a minimum (`requires: { controller }`).
 * Requirements apply to the installed apps (ios, android): the browser controller is always the
 * latest code, so it always qualifies. Versions are plain major.minor.patch.
 */
export const APP_PLATFORMS = Object.freeze(["ios", "android", "web", "desktop"]);
/**
 * The phone's network, so games can tell players on mobile data that Wi-Fi is faster. Sent in the
 * hello (`network`) and in a `status` frame whenever it changes; hosts see it on each player.
 */
export const NETWORKS = Object.freeze(["wifi", "cellular", "ethernet", "other", "unknown"]);
/** Optional extensions. Send their frames only after hello/welcome agree on these names. */
export const FEATURES = Object.freeze(["input-time", "surface-patch", "motion-state", "view-result", "connection-info", "seat-lifecycle", "surface-quick", "surface-keyboard-live"]);
export const CONNECTION_ROUTES = Object.freeze(["local", "peer", "turn", "relay", "developer", "unknown"]);
/** Phone-reported diagnostics. Connection state and reservation deadlines belong to the host. */
export function validateConnectionReport(value) {
  if (!object(value)) throw new ProtocolError("invalid_connection_info", "Invalid connection information.");
  const { route = "unknown", network = "unknown", pingMs = null } = value;
  if (!CONNECTION_ROUTES.includes(route) || !NETWORKS.includes(network) ||
      pingMs !== null && (!Number.isInteger(pingMs) || pingMs < 0 || pingMs > 65534))
    throw new ProtocolError("invalid_connection_info", "Invalid connection information.");
  return { route, network, pingMs };
}
export function negotiateFeatures(offered, supported = FEATURES) {
  const allowed = new Set(Array.isArray(supported) ? supported : []);
  return Array.isArray(offered) ? FEATURES.filter(f => allowed.has(f) && offered.includes(f)) : [];
}
export function validateInputAt(at) {
  if (!Number.isFinite(at) || at < 0 || at > Number.MAX_SAFE_INTEGER)
    throw new ProtocolError("invalid_input_time", "Input time must be nonnegative milliseconds.");
  return at;
}
export function validateMotionState(motion) {
  if (!object(motion) || Object.keys(motion).some(k => !["tilt", "receiving"].includes(k)) ||
      !["on", "off", "needs-permission", "denied", "unavailable"].includes(motion.tilt) || typeof motion.receiving !== "boolean")
    throw new ProtocolError("invalid_motion_state", "Invalid motion state.");
  return { tilt: motion.tilt, receiving: motion.receiving };
}
export function validateViewId(id) {
  if (typeof id !== "string" || !id.length || id.length > 64)
    throw new ProtocolError("invalid_view_id", "View id must have 1 to 64 characters.");
  return id;
}
export function validateViewResult(result) {
  const id = validateViewId(result?.id);
  if (!["shown", "fallback", "unsupported"].includes(result.status))
    throw new ProtocolError("invalid_view_result", "Invalid view result.");
  return { id, status: result.status };
}
export function parseVersion(value) {
  const m = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/.exec(typeof value === "string" ? value : "");
  return m ? m.slice(1).map(Number) : null;
}
export function compareVersions(a, b) {
  const x = parseVersion(a) || [0, 0, 0], y = parseVersion(b) || [0, 0, 0];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
/**
 * The minimum version this app must update to, or null when it may play. `requires.controller`
 * is one version for every app, or per platform ({ ios: "0.2.0", android: "0.2.1" }). Only the
 * installed apps are gated: a client that does not say which app it is (an old page or a test
 * build from before versioning) and the browser controller always play.
 */
export function updateNeeded(app, requires) {
  const want = requires?.controller;
  if (!want || !app || (app.platform !== "ios" && app.platform !== "android")) return null;
  const minimum = typeof want === "string" ? want : want[app?.platform] || null;
  if (!minimum || !parseVersion(minimum)) return null;
  return compareVersions(app?.version || "0.0.0", minimum) < 0 ? minimum : null;
}
/** Validates a game's requirements ({ controller: "0.2.0" } or per platform). */
export function validateRequires(requires) {
  if (requires === undefined || requires === null) return null;
  const c = requires?.controller;
  const ok =
    typeof requires === "object" &&
    !Array.isArray(requires) &&
    Object.keys(requires).every((k) => k === "controller") &&
    (c === undefined ||
      (typeof c === "string" && parseVersion(c)) ||
      (c && typeof c === "object" && !Array.isArray(c) && Object.entries(c).every(([k, v]) => ["ios", "android"].includes(k) && parseVersion(v))));
  if (!ok) throw new ProtocolError("invalid_requires", "requires.controller must be a version like 0.2.0, or one per platform (ios, android).");
  return c === undefined ? null : { controller: typeof c === "string" ? c : { ...c } };
}
export const MAX_FRAME_BYTES = 16384;
export const CONTROL_INPUT_LIMITS = Object.freeze({
  axisCount: 4,
  buttonCount: 16,
  motionMagnitude: 100,
});
const object = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const finite = (value, min, max) =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= min &&
  value <= max;
const vector = (value, length, min, max) => {
  if (!Array.isArray(value) || value.length !== length) return false;
  for (let i = 0; i < length; i++) if (!Object.hasOwn(value, i) || !finite(value[i], min, max)) return false;
  return true;
};
export class ProtocolError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ProtocolError";
    this.code = code;
  }
}
export function parseFrame(raw) {
  const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
  if (new TextEncoder().encode(text).length > MAX_FRAME_BYTES)
    throw new ProtocolError(
      "frame_too_large",
      "Frame exceeds the protocol limit.",
    );
  let frame;
  try {
    frame = JSON.parse(text);
  } catch {
    throw new ProtocolError("invalid_json", "Expected a JSON object.");
  }
  if (!object(frame) || typeof frame.type !== "string")
    throw new ProtocolError("invalid_frame", "Frame type is missing.");
  if (frame.v !== VERSION)
    throw new ProtocolError(
      "version_mismatch",
      "Unsupported protocol version.",
    );
  return frame;
}
export function validateHello(frame) {
  if (
    frame.type !== "hello" ||
    !["host", "player", "spectator"].includes(frame.role)
  )
    throw new ProtocolError("invalid_hello", "Invalid role.");
  // A phone a computer remembers sends its pairing (id + key) instead of the room and QR token.
  if (frame.pairing !== undefined) {
    const p = frame.pairing;
    if (
      frame.role !== "player" ||
      !p ||
      typeof p !== "object" ||
      typeof p.id !== "string" ||
      !/^[A-Za-z0-9_-]{8,64}$/.test(p.id) ||
      typeof p.secret !== "string" ||
      p.secret.length < 20 ||
      p.secret.length > 128
    )
      throw new ProtocolError("invalid_hello", "Invalid pairing.");
  } else
    for (const key of ["room", "token"])
      if (
        typeof frame[key] !== "string" ||
        frame[key].length > 256 ||
        frame[key].length < 1
      )
        throw new ProtocolError("invalid_hello", "Missing room credentials.");
  // A phone joining by QR may ask to be remembered: a stable device id and a display name.
  if (frame.remember !== undefined) {
    const r = frame.remember;
    if (
      !r ||
      typeof r !== "object" ||
      typeof r.device !== "string" ||
      !/^[A-Za-z0-9_-]{8,64}$/.test(r.device) ||
      (r.name !== undefined && (typeof r.name !== "string" || r.name.length > 48)) ||
      (r.platform !== undefined && (typeof r.platform !== "string" || r.platform.length > 24))
    )
      throw new ProtocolError("invalid_hello", "Invalid remember request.");
  }
  if (
    frame.resume !== undefined &&
    (typeof frame.resume !== "string" || frame.resume.length > 256)
  )
    throw new ProtocolError("invalid_resume", "Invalid resume ticket.");
  if (
    frame.name !== undefined &&
    (typeof frame.name !== "string" || frame.name.length > 24)
  )
    throw new ProtocolError("invalid_name", "Name is too long.");
  // Informational fields: an unexpected value is dropped rather than refusing the phone.
  if (frame.network !== undefined && !NETWORKS.includes(frame.network)) delete frame.network;
  if (
    frame.app !== undefined &&
    (!frame.app ||
      typeof frame.app !== "object" ||
      !APP_PLATFORMS.includes(frame.app.platform) ||
      !parseVersion(frame.app.version))
  )
    delete frame.app;
  if (
    frame.capabilities !== undefined &&
    (!Array.isArray(frame.capabilities) ||
      frame.capabilities.length > 24 ||
      frame.capabilities.some((x) => typeof x !== "string" || x.length > 48))
  )
    throw new ProtocolError("invalid_capabilities", "Invalid capabilities.");
  return frame;
}
export function applyInput(previous, frame) {
  if (
    !Number.isSafeInteger(frame.seq) ||
    frame.seq < 0 ||
    frame.seq > 0x7fffffff
  )
    throw new ProtocolError("invalid_sequence", "Invalid sequence number.");
  const next = {
    axes: [...(previous?.axes || NEUTRAL().axes)],
    buttons: [...(previous?.buttons || NEUTRAL().buttons)],
  };
  if (frame.axes !== undefined) {
    if (!vector(frame.axes, 4, -1, 1))
      throw new ProtocolError("invalid_axes", "Expected four normalized axes.");
    next.axes = [...frame.axes];
  }
  if (frame.buttons !== undefined) {
    if (!vector(frame.buttons, 16, 0, 1))
      throw new ProtocolError(
        "invalid_buttons",
        "Expected sixteen button values.",
      );
    next.buttons = [...frame.buttons];
  }
  if (frame.motion !== undefined) {
    if (!object(frame.motion))
      throw new ProtocolError("invalid_motion", "Invalid motion payload.");
    next.motion = {};
    for (const key of ["gyro", "accel"])
      if (frame.motion[key] !== undefined) {
        if (!vector(frame.motion[key], 3, -100, 100))
          throw new ProtocolError(
            "invalid_motion",
            "Motion values are out of range.",
          );
        next.motion[key] = [...frame.motion[key]];
      }
    if (frame.motion.orientation !== undefined) {
      if (!vector(frame.motion.orientation, 4, -1, 1))
        throw new ProtocolError(
          "invalid_motion",
          "Invalid orientation quaternion.",
        );
      next.motion.orientation = [...frame.motion.orientation];
    }
  } else if (previous?.motion) next.motion = structuredClone(previous.motion);
  return next;
}
export function validateEvent(frame) {
  if (
    typeof frame.event !== "string" ||
    !/^[a-z][a-z0-9_.-]{0,47}$/.test(frame.event)
  )
    throw new ProtocolError("invalid_event", "Invalid event name.");
  if (frame.payload === undefined) frame.payload = {};
  if (!object(frame.payload))
    throw new ProtocolError("invalid_event", "Invalid event body.");
  if (["swing", "flick", "remote-center"].includes(frame.event)) validateRemoteEvent(frame.event, frame.payload);
  if (frame.event === 'controller-mode') {
    const {mode, hand} = frame.payload;
    if (!['gamepad', 'remote', 'wheel', 'flight'].includes(mode) ||
        Object.keys(frame.payload).some(key => !['mode', 'hand'].includes(key)) ||
        (Object.hasOwn(frame.payload, 'hand') && (mode !== 'remote' || !['left', 'right'].includes(hand))))
      throw new ProtocolError('invalid_controller_mode', 'Invalid controller mode or Remote hand.');
  }
  return frame;
}

/** Shared Remote contract. Unknown view fields remain forward compatible. */
export function validateNotice(value) {
  if (!object(value) || typeof value.code !== "string" || !/^[A-Z][0-9]{1,2}$/.test(value.code) ||
      typeof value.text !== "string" || !value.text.trim() || value.text.length > 160 ||
      /[\p{Cc}\p{Cf}]/u.test(value.text) || !["info", "warning", "error"].includes(value.level))
    throw new ProtocolError("invalid_notice", "Notice needs a short code, text up to 160 characters and a level.");
  return { code: value.code, text: value.text, level: value.level };
}
export function validateRemoteView(view) {
  const fail = () => { throw new ProtocolError("invalid_remote_view", "Remote needs one or two positional buttons, short labels and a stick choice."); };
  if (!object(view) || view.kind !== "remote" || (view.hand !== undefined && !["left", "right"].includes(view.hand)) ||
      typeof view.stick !== "boolean" || !Array.isArray(view.buttons) || view.buttons.length < 1 || view.buttons.length > 2) fail();
  for (let i = 0; i < view.buttons.length; i++) {
    const b = view.buttons[i];
    if (!object(b) || b.id !== ["face.south", "face.east"][i] || typeof b.label !== "string" ||
        !b.label.trim() || b.label.length > 12 || /[\p{Cc}\p{Cf}]/u.test(b.label)) fail();
  }
  if (view.notice !== undefined) validateNotice(view.notice);
  return view;
}
export function validateRemoteEvent(event, payload) {
  const fail = () => { throw new ProtocolError("invalid_remote_event", "Invalid Remote gesture."); };
  if (!object(payload) || !["swing", "flick", "remote-center"].includes(event)) fail();
  const fields = event === "swing" ? ["power", "speed", "dir", "hand", "t"] : event === "flick" ? ["power", "dir", "t"] : ["t"];
  if (Object.keys(payload).some(k => !fields.includes(k)) || !finite(payload.t, 0, Number.MAX_SAFE_INTEGER)) fail();
  if (event !== "remote-center" && !finite(payload.power, 0, 1)) fail();
  if (event === "swing" && (!finite(payload.speed, 0, 200) || !["forehand", "backhand", "overhead", "underhand"].includes(payload.dir) || !["left", "right"].includes(payload.hand))) fail();
  if (event === "flick" && !["forward", "up", "down"].includes(payload.dir)) fail();
  return { ...payload };
}
/** Optional game readouts. Null removes a field when used in an instrument patch. */
export function validateInstruments(value) {
  const fail = () => { throw new ProtocolError("invalid_instruments", "Invalid game instruments."); };
  if (!object(value)) fail();
  const clean = {};
  for (const [key, v] of Object.entries(value)) {
    if (!["rpm", "shift", "stall", "lcd", "attitude"].includes(key)) fail();
    if (v !== null) {
      if (key === "rpm" && !finite(v, 0, 1)) fail();
      if ((key === "shift" || key === "stall") && typeof v !== "boolean") fail();
      if (key === "lcd" && (!Array.isArray(v) || v.length > 3 ||
        Array.from(v).some(line => typeof line !== "string" || line.length > 20 || !/^[\x20-\x7e]*$/.test(line)))) fail();
      if (key === "attitude" && (!object(v) || Object.keys(v).some(k => !["roll", "pitch"].includes(k)) ||
        !finite(v.roll, -180, 180) || !finite(v.pitch, -90, 90))) fail();
    }
    clean[key] = v === null ? null : key === "lcd" ? [...v] : key === "attitude" ? { roll: v.roll, pitch: v.pitch } : v;
  }
  return clean;
}
// page: where the controller is served. "/join" by default (developer servers keep their own
// site at "/"); controller.plus serves the controller at "/" for phones, so its links are short.
export function joinURL(origin, room, token, { path = "/ws", page = "/join" } = {}) {
  const url = new URL(page, origin);
  if (!["http:", "https:"].includes(url.protocol))
    throw new ProtocolError(
      "invalid_endpoint",
      "Only HTTP(S) join links are supported.",
    );
  if (!/^\/(?!\/)[A-Za-z0-9_/-]{1,127}$/.test(path))
    throw new ProtocolError("invalid_endpoint", "Invalid controller path.");
  url.hash = new URLSearchParams({
    v: String(VERSION),
    room,
    token,
    ...(path !== "/ws" ? { path } : {}),
  }).toString();
  return url.href;
}
export function parseJoinURL(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ProtocolError("invalid_qr", "The code is not a join link.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.href.length > 2048
  )
    throw new ProtocolError("invalid_qr", "Unsupported join address.");
  const params = new URLSearchParams(url.hash.slice(1));
  if (
    ["v", "room", "token", "path", "tlsPort", "pin"].some(
      (key) => params.getAll(key).length > 1,
    )
  )
    throw new ProtocolError(
      "invalid_qr",
      "Duplicate pairing fields are not allowed.",
    );
  if (
    params.get("v") !== String(VERSION) ||
    !/^[A-Z0-9]{4,12}$/.test(params.get("room") || "") ||
    !/^[A-Za-z0-9_-]{20,128}$/.test(params.get("token") || "")
  )
    throw new ProtocolError(
      "invalid_qr",
      "The join link is incomplete or expired.",
    );
  const endpointPath = params.get("path") || "/ws";
  if (!/^\/(?!\/)[A-Za-z0-9_/-]{1,127}$/.test(endpointPath))
    throw new ProtocolError("invalid_qr", "Invalid controller path.");
  const ws = new URL(endpointPath, url.origin);
  ws.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return {
    v: VERSION,
    origin: url.origin,
    endpoint: ws.href,
    room: params.get("room"),
    token: params.get("token"),
  };
}
export function manifest(game, origin, room, { path = "/ws" } = {}) {
  return {
    v: VERSION,
    session: room,
    game: { id: game.id, name: game.name },
    routes: [
      {
        id: "developer-or-local",
        transport: "websocket",
        scope: "developer",
        priority: 0,
        endpoint: origin.replace(/^http/, "ws") + path,
        codec: "json-v1",
      },
    ],
    policy: { allowOurRelay: false, desktopControl: false },
    requiredCapabilities: ["input.touch"],
    optionalCapabilities: [
      "input.gamepad",
      "sensor.gyroscope",
      "sensor.accelerometer",
    ],
    controls: game.controls,
    privateView: game.privateView || "none",
  };
}

import { NEUTRAL } from "../sdk/src/controls.mjs";
import { padViewport, screenFit, FACE_IDS, dpadTargets } from "../sdk/web/gamepad-layout.mjs";
import { paintShell, paintShoulders, paintControls, paintLCD, paintCaptions } from "../sdk/web/gamepad-paint.mjs";
import { surfaceLayout, gamepadInstruments } from "../sdk/web/surface-layout.mjs";
import { paintHardwareStatic, paintHardwareDynamic, paintWheelRim } from "../sdk/web/wheel-flight-paint.mjs";
import { watchPixelFonts } from "../sdk/web/pixel-font.mjs";
import { previewTheme } from "./look-themes.mjs";
import { previewLabels, previewPadLayout, previewPadTargets } from "./look-options.mjs";
import { paintHardwareEffects } from "./look-hardware.mjs";
import { paintFinish, paintRemote, paintPixelBurst } from "./look-art.mjs";
import { PREVIEW_SOUNDS, previewSamples } from "./look-sounds.mjs";

// Shared controller geometry and paint functions, native palettes and sound formulas.
export function mountLookPreview(host, options = {}) {
  const { finish = "classic", layout = "classic", mode = "gamepad", triggers = "inner", effects = true,
    labels = "auto", colour = null, lcdColour = null, pixelFX = "off", view = {} } = options;
  const skin = finish === "classic_dual" ? "classic" : finish, theme = previewTheme(skin, colour, lcdColour);
  const names = previewLabels(labels, view), input = NEUTRAL(), status = { name: options.name || "PREVIEW", route: options.route || "CONTROLLER+", connected: true, instruments: gamepadInstruments(null) };
  const canvases = ["art", "effects"].map(name => { const c = document.createElement("canvas"); c.className = "preview-" + name; c.setAttribute("aria-hidden", "true"); host.append(c); return c; });
  const [canvas, effect] = canvases, ctx = canvas.getContext("2d"), fx = effect.getContext("2d");
  const media = matchMedia("(prefers-reduced-motion: reduce)"), events = new AbortController();
  let geometry, frame = 0, dead = false, burst = null, pressed = false, buttons = [];
  const visible = () => !document.hidden && !host.closest("[hidden], dialog:not([open])");
  const animateFinish = () => effects && theme.fx !== "none" && !media.matches;
  const movingFinish = () => animateFinish() && !["flight", "remote"].includes(mode);
  const transform = (context, v, dpr) => context.setTransform(dpr * v.scale, 0, 0, dpr * v.scale, dpr * v.x, dpr * v.y);
  function animate(time) {
    frame = 0; if (dead || !geometry) return;
    fx.resetTransform(); fx.clearRect(0, 0, effect.width, effect.height);
    if (!visible()) { burst = null; return; }
    const { l, v, dpr } = geometry; transform(fx, v, dpr);
    if (effects && theme.fx !== "none" && ["wheel", "flight"].includes(mode)) paintHardwareEffects(fx, l, theme, time, !media.matches);
    else if (movingFinish()) paintFinish(fx, l, { ...theme, texture: null, split: null }, skin, time);
    if (media.matches) burst = null;
    if (burst && !paintPixelBurst(fx, burst.center, burst.color, pixelFX, (time - burst.time) / 1000)) burst = null;
    if (movingFinish() || burst) frame = requestAnimationFrame(animate);
  }
  function draw() {
    if (dead) return;
    if (!fontsReady()) return;
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    // A thumbnail is a scaled phone drawing. Keep the phone's text and light sizes in that
    // drawing; minimum CSS font sizes in the hardware renderer must not enlarge a tiny LCD.
    const reference = Math.max(1, 720 / w), rw = w * reference, rh = h * reference;
    for (const c of canvases) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    let l, v, targets = [];
    if (["wheel", "flight"].includes(mode)) {
      l = surfaceLayout(rw, rh, {}, mode); v = { scale: l.scale / reference, x: 0, y: 0 };
      transform(ctx, v, dpr); paintHardwareStatic(ctx, l, theme);
      const s = { steer: 0, gas: 0, brake: 0, roll: 0, pitch: 0, throttle: 0, fire: pressed, keys: new Set(pressed ? ["face.south"] : []), start: false, select: false };
      paintHardwareDynamic(ctx, l, theme, s, status, 0, () => paintWheelRim(ctx, l), names);
      targets = l.keys.map(([id, x, y]) => ({ id, label: names[id], center: [x, y] }));
      if (mode === "flight") targets.unshift({ id: "face.south", label: "FIRE", center: [l.fire.x, l.fire.y] });
    } else if (mode === "remote") {
      const fit = screenFit(w, h); l = { width: fit.size[0], height: fit.size[1] }; v = { scale: fit.scale, x: 0, y: 0 };
      transform(ctx, v, dpr); targets = paintRemote(ctx, l.width, l.height, theme, { ...options, labels: names, pressed });
    } else {
      l = previewPadLayout({ finish, layout, mode, view, triggers }, screenFit(rw, rh)); v = padViewport(rw, rh, l);
      v = { scale: v.scale / reference, x: v.x / reference, y: v.y / reference };
      transform(ctx, v, dpr); if (options.interactive !== false) input.buttons[0] = pressed ? 1 : 0;
      paintShoulders(ctx, l, theme, input.buttons);
      paintShell(ctx, l, theme, theme.fx === "crystal" ? "crystal" : skin, c => paintFinish(c, l, theme, skin));
      paintControls(ctx, l, theme, input, names); paintLCD(ctx, l, theme, status); paintCaptions(ctx, l, theme, view.captions || {});
      targets = [...previewPadTargets(l), ...dpadTargets(l)].map(t => ({ ...t, label: names[t.id] || t.id }));
    }
    geometry = { l, v, dpr, targets };
    options.onLayout?.(geometry, {width:w,height:h});
    buttons.forEach(b => b.remove()); buttons = [];
    for (const target of options.interactive === false || host.closest("button") ? [] : targets) {
      const b = document.createElement("button"); b.type = "button"; b.className = "preview-control"; b.dataset.control = target.id; b.setAttribute("aria-label", target.label); b.tabIndex = -1; host.append(b); buttons.push(b);
    }
    animate(performance.now());
  }
  const refresh = () => { if (dead) return; cancelAnimationFrame(frame); frame = requestAnimationFrame(draw); };
  function press() {
    if (dead || !geometry || pixelFX === "off") return;
    const target = geometry.targets.find(t => t.id === "face.south") || geometry.targets[0];
    if (target && !media.matches) burst = { center: target.center, color: theme.buttons[Math.max(0, FACE_IDS.indexOf(target.id))], time: performance.now() };
    pressed = true; refresh();
  }
  const release = () => { if (pressed) { pressed = false; refresh(); } };
  host.addEventListener("pointerdown", press, { signal: events.signal });
  for (const type of ["pointerup", "pointercancel", "pointerleave"]) host.addEventListener(type, release, { signal: events.signal });
  host.addEventListener("preview-press", press, { signal: events.signal });
  host.addEventListener("preview-release", release, { signal: events.signal });
  host.classList.toggle("has-pixel-fx", pixelFX !== "off");
  media.addEventListener("change", refresh, { signal: events.signal });
  document.addEventListener("visibilitychange", refresh, { signal: events.signal });
  const fontsReady = watchPixelFonts(refresh, events.signal);
  const observer = new ResizeObserver(refresh); observer.observe(host); refresh();
  const stop = () => { dead = true; cancelAnimationFrame(frame); events.abort(); observer.disconnect(); host.classList.remove("has-pixel-fx"); buttons.forEach(b => b.remove()); };
  stop.monitor = frame => { Object.assign(input, frame.raw || frame); refresh(); };
  return stop;
}
let audio;
export async function previewSound(style) {
  if (!PREVIEW_SOUNDS.includes(style)) return false;
  const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Audio) return false;
  audio ??= new Audio(); await audio.resume();
  const samples = previewSamples(style, "button", audio.sampleRate), buffer = audio.createBuffer(1, samples.length, audio.sampleRate);
  buffer.copyToChannel(samples, 0);
  const source = audio.createBufferSource(), gain = audio.createGain(); gain.gain.value = .2;
  source.buffer = buffer; source.connect(gain); gain.connect(audio.destination); source.onended = () => { source.disconnect(); gain.disconnect(); }; source.start(); return true;
}

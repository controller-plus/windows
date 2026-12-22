import { CLASSIC_LABELS, STANDARD_LABELS } from "../sdk/src/controls.mjs";
import { padLayout, padTargets } from "../sdk/web/gamepad-layout.mjs";

export function previewLabels(labels = "auto", view = {}) {
  const faces = ["face.south", "face.east", "face.west", "face.north"];
  if (faces.every(id => /^[A-Z0-9]{1,2}$/.test(view.faceLabels?.[id] || ""))) return view.faceLabels;
  return labels === "standard" || labels === "auto" && view.labels !== "classic" ? STANDARD_LABELS : CLASSIC_LABELS;
}

export function previewLayout({ finish = "classic", layout = "auto", mode = "gamepad", view = {} } = {}) {
  const compact = layout === "compact" || layout === "auto" && view.layout === "compact";
  const complete = !compact && (mode === "dual-stick" || mode === "dual" || (layout === "auto" ? view.completeControls !== false || ["classic_dual", "indigo", "crystal"].includes(finish) : layout === "full"));
  return { complete, twoButtons: !complete && layout === "two", analog: !complete && layout === "stick",
    compact: compact ? { move: "dpad", buttons: [{ id: "face.south", label: "A" }, { id: "face.east", label: "B" }], start: true, ...view } : null };
}

export function previewPadLayout(options, screen) {
  const l = padLayout({ ...previewLayout(options), triggerStyle: options.triggers, screen });
  // The phone supports Off; the SDK browser currently normalizes it to Inner.
  // Adapt the preview's layout object without changing the vendored SDK.
  if (options.triggers === "off") { l.triggerStyle = "off"; l.triggers = false; }
  return l;
}
export const previewPadTargets = l => padTargets(l).filter(t => t.kind !== "dpad" &&
  (l.triggerStyle !== "off" || !t.id.startsWith("trigger.")));

export function phonePreview(phone) {
  const value = id => phone.settings?.find(row => row.id === id)?.value;
  return { mode: value("mode") || "gamepad", finish: value("finish") || "classic", layout: value("layout") || "auto",
    triggers: value("triggers") || "inner", effects: value("effects") !== "off", labels: value("labels") || "auto",
    colour: value("controller-color") || value("controller-colour") || value("shell-color"), lcdColour: value("lcd-color") || value("lcd-colour"),
    pixelFX: value("pixel-fx") || "off", hand: value("remote-hand") || "right",
    remoteButtons: value("remote-buttons") ?? "2", remoteStick: value("remote-stick") === "on",
    view: phone.previewView || { labels: "standard", completeControls: true } };
}

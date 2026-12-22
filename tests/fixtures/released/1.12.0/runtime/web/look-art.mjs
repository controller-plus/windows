import { bodyPath, circle, roundRect, fill, linear, radial, recess, rubber, text, shade, paintEffects } from "../sdk/web/gamepad-paint.mjs";
import { faceKey } from "../sdk/web/wheel-flight-paint.mjs";
import { remoteLayout } from "./look-remote-layout.mjs";

export function paintFinish(ctx, l, theme, skin, time = null) {
  const p = bodyPath(l), W = l.width, H = l.height;
  ctx.save(); ctx.clip(p);
  if (theme.split) for (const [i, color] of theme.split.entries()) {
    ctx.save(); ctx.beginPath(); ctx.rect(i ? W / 2 : 0, 0, W / 2, H); ctx.clip();
    linear(ctx, p, [shade(color, .12), color, shade(color, -.22)], 0, 0, 0, H); ctx.restore();
  }
  if (theme.texture === "wood") {
    const inset = l.kind === "complete" ? 126 : 75;
    const from = (l.grips?.[0]?.peak[0] ?? l.dpad[0]) + inset, to = (l.grips?.at(-1)?.peak[0] ?? l.face[0]) - inset;
    const y = l.topDip + 6, h = Math.max(60, l.lcd[1] - l.topDip - 12), band = roundRect(from, y, Math.max(0, to - from), h, 14);
    linear(ctx, band, ["#7a4a26", "#5c341a", "#3f2210"], 0, y, 0, y + h);
    ctx.save(); ctx.clip(band); ctx.strokeStyle = "#0004"; ctx.lineWidth = 1.3;
    for (let i = 0; i < 22; i++) { ctx.beginPath(); for (let x = from; x < to; x += 8) { const yy = y + h * i / 22 + Math.sin(x / 40 + i * 1.7) * (2 + i % 4); if (x === from) ctx.moveTo(x, yy); else ctx.lineTo(x, yy); } ctx.stroke(); } ctx.restore();
  } else if (theme.texture === "carbon") {
    for (let y = 0; y < H; y += 6) for (let x = (y / 6) % 2 ? -6 : 0; x < W; x += 12) { ctx.fillStyle = "#ffffff0d"; ctx.fillRect(x, y, 6, 6); ctx.fillStyle = "#0003"; ctx.fillRect(x + 6, y, 6, 6); }
  } else if (theme.texture === "camo") {
    let seed = 19; const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < 70; i++) { const x = rand() * W, y = rand() * H, r = 18 + rand() * 46, blob = new Path2D(); for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2, rr = r * (.6 + rand() * .6), xx = x + Math.cos(a) * rr, yy = y + Math.sin(a) * rr * .7; if (!k) blob.moveTo(xx, yy); else blob.lineTo(xx, yy); } blob.closePath(); fill(ctx, blob, ["#3b4529d9", "#8a7a4fd9", "#2c2a1ed9", "#56603dd9"][i % 4]); }
  }
  if (time != null && ["galaxy", "lava", "aurora"].includes(theme.fx)) {
    const colors = theme.accents?.length ? theme.accents : [theme.accent];
    colors.forEach((c, i) => { const x = W * (.5 + .3 * Math.sin(time / (9000 + i * 3000) + i * 2)), y = H * (.5 + .3 * Math.cos(time / (11000 + i * 2000) + i)); radial(ctx, p, [c.slice(0, 7) + "70", c.slice(0, 7) + "00"], x, y, H * .65); });
    if (theme.fx === "galaxy") for (let i = 0; i < 80; i++) { ctx.globalAlpha = .2 + .6 * (1 + Math.sin(time / 700 + i)) / 2; fill(ctx, circle((i * 149) % W, (i * 79) % H, 1.4), "#fff"); }
  } else if (time != null && theme.fx === "synthwave") {
    radial(ctx, p, ["#ffe25988", "#ff2e8800"], W / 2, H * .42, H * .3);
    ctx.strokeStyle = "#ff2e888c"; ctx.lineWidth = 1.5;
    for (let i = -12; i <= 12; i++) { ctx.beginPath(); ctx.moveTo(W / 2 + i * W * .02, H * .62); ctx.lineTo(W / 2 + i * W * .16, H); ctx.stroke(); }
    ctx.fillStyle = "#00e5ff80"; for (let i = 0; i < 8; i++) ctx.fillRect(0, H * .62 + ((i + time % 900 / 900) / 8) * H * .38, W, 1.5);
  }
  ctx.restore();
  if (time != null && theme.fx !== "none") {
    if (theme.fx === "rainbow") { const gradient = ctx.createConicGradient(time / 1000, W / 2, H / 2); (theme.accents || [theme.accent, theme.accent]).forEach((c, i, a) => gradient.addColorStop(i / (a.length - 1), c)); ctx.save(); ctx.strokeStyle = gradient; ctx.lineWidth = 4; ctx.stroke(p); ctx.restore(); }
    else if (!["galaxy", "lava", "synthwave", "aurora"].includes(theme.fx)) paintEffects(ctx, l, theme, theme.fx === "neon" ? "neon" : theme.fx === "crystal" ? "crystal" : skin, time, []);
  }
}

// The sculpted Remote uses the phone's packed thumb deck and generous collar clearance.
export function paintRemote(ctx, W, H, t, { hand, remoteButtons, remoteStick, view = {}, pressed = false }) {
  const count = ["off", "0"].includes(String(remoteButtons)) ? 0 : ["1", "one"].includes(String(remoteButtons)) ? 1 : 2;
  const l = remoteLayout(W, H, { hand, buttons: count || 1, stick: remoteStick }), s = l.scale;
  const p = new Path2D(`M44 3H${W-44}Q${W-3} 3 ${W-3} 48V${H*.31}C${W-3} ${H*.43} ${W-29} ${H*.47} ${W-25} ${H*.58}L${W-16} ${H*.84}C${W-12} ${H*.96} ${W-42} ${H-3} ${W-72} ${H-3}H72C42 ${H-3} 12 ${H*.96} 16 ${H*.84}L25 ${H*.58}C29 ${H*.47} 3 ${H*.43} 3 ${H*.31}V48Q3 3 44 3Z`);
  linear(ctx, p, [t.top, t.bottom], 0, 0, W * .85, H); ctx.strokeStyle = t.rim; ctx.lineWidth = 5; ctx.stroke(p);
  const glass = (r, lines, font = 15) => { const { x, y, width: w, height: h } = r; linear(ctx, roundRect(x, y, w, h, 14), [shade(t.bezel, .2), t.bezel], 0, y, 0, y + h); fill(ctx, roundRect(x + 8, y + 8, w - 16, h - 16, 6), t.lcd); lines.forEach((line, i) => text(ctx, line, x + w / 2, y + h * (i + 1) / (lines.length + 1), font, t.ink, { pixel: true, maxWidth: w - 26 })); };
  glass({ ...l.header, x: l.header.x + (hand === "left" ? 76 : 0), width: l.header.width - 76 }, ["PREVIEW", "CONTROLLER+"], 14);
  for (const [i, label] of ["CENTER", "MENU"].entries()) { const x = hand === "left" ? l.header.x : l.header.x + l.header.width - 60, y = l.header.y + i * (l.header.height + 12) / 2, h = (l.header.height - 12) / 2; rubber(ctx, roundRect(x, y, 60, h, 12), { rubber: "#49434f" }, y, h, false); text(ctx, label, x + 30, y + h / 2, 11, "#fff", { pixel: true }); }
  glass(l.status, ["TOUCH AIM", "DRAG ON THE AIM GLASS"], 14);
  const aim = l.aim; linear(ctx, roundRect(aim.x, aim.y, aim.width, aim.height, 14), ["#485047", "#202925"], 0, aim.y, 0, aim.y + aim.height);
  text(ctx, "+", aim.x + aim.width / 2, aim.y + aim.height / 2, 25, "#b1c19a99", { pixel: true });
  fill(ctx, circle(aim.x + aim.width / 2, aim.y + aim.height / 2, 5), "#d9e8b7");
  const d = l.deck; if (count || remoteStick) linear(ctx, roundRect(d.x, d.y, d.width, d.height, d.radius), ["#dbd6cd", "#b9b2ac"], 0, d.y, 0, d.y + d.height);
  const targets = [];
  for (const [name, c] of Object.entries(l.controls)) {
    if (name === "stick") { recess(ctx, circle(c.x, c.y, c.size / 2 + 6 * s), "#302d35", c.y - c.size / 2, c.size); rubber(ctx, circle(c.x, c.y, c.size * .34), { rubber: "#49434f" }, c.y - c.size / 2, c.size, false); targets.push({ id: "stick.left", label: "Move stick", center: [c.x, c.y] }); }
    else if (count && (name === "a" || count === 2)) { const i = name === "a" ? 0 : 1, id = ["face.south", "face.east"][i], label = view.buttons?.find(b => b.id === id)?.label || ["A", "B"][i]; recess(ctx, circle(c.x, c.y, c.size / 2 + 10 * s), "#56515a", c.y - c.size / 2, c.size); faceKey(ctx, [c.x, c.y], c.size / 2, ["#a32c59", "#3d64a2"][i], label, "#fff6ef", pressed && !i); targets.push({ id, label, center: [c.x, c.y] }); }
  }
  text(ctx, "CONTROLLER+", W / 2, H - 17, 12, t.print, { pixel: true });
  return targets;
}

const sprites = { stars: ["..X..", "..X..", "XXWXX", "..X..", "..X.."], hearts: [".XX.XX.", "XWXXXXX", "XXXXXXX", ".XXXXX.", "..XXX..", "...X..."], coins: [".OOOO.", "OYYYYO", "OYWYYO", "OYWYYO", "OYYYYO", ".OOOO."] };
export function paintPixelBurst(ctx, center, color, style, age) {
  const specs = { pixels: [12, 7, 120, 230, 620, .6, Math.PI, 0], stars: [6, 11, 90, 170, 120, .6, Math.PI, 0], hearts: [3, 15, 70, 120, -60, .9, .6, -Math.PI / 2], coins: [2, 15, 220, 280, 760, .75, .35, -Math.PI / 2] };
  const spec = specs[style]; if (!spec || age < 0 || age > spec[5]) return false;
  const [count, size, low, high, gravity, life, spread, direction] = spec;
  ctx.save(); ctx.globalAlpha = Math.min(1, (life - age) / (life * .55));
  for (let i = 0; i < count; i++) {
    const angle = direction - spread + (i + .5) / count * spread * 2, speed = low + (high - low) * ((i * .618 + .3) % 1);
    const x = center[0] + Math.cos(angle) * speed * age, y = center[1] + Math.sin(angle) * speed * age + .5 * gravity * age * age;
    if (style === "pixels") { ctx.fillStyle = shade(color, [0, .35, -.25][i % 3]); ctx.fillRect(Math.round(x), Math.round(y), size, size); }
    else { const sprite = sprites[style], unit = size / sprite[0].length; sprite.forEach((row, yy) => [...row].forEach((c, xx) => { if (c === ".") return; ctx.fillStyle = c === "W" ? "#fff6c4" : c === "O" ? "#c98a00" : c === "Y" ? "#ffd23f" : style === "hearts" ? "#ff4f8b" : shade(color, .45); ctx.fillRect(Math.round(x + xx * unit), Math.round(y + yy * unit), Math.ceil(unit), Math.ceil(unit)); })); }
  }
  ctx.restore(); return true;
}

// The computer's installed apps, for the Deck editor's app picker: owners choose apps by name
// and icon, never by path. Each entry is { id, name, value, follow }: `value` is what an "open
// app" action stores (a bundle ID on macOS, a Start-menu shortcut on Windows, a .desktop file on
// Linux); `follow` is what the computer reports while that app is in front, which a deck page
// follows (the bundle ID on macOS, the program file such as chrome.exe on Windows, the window
// class on Linux), or "" when it cannot be known. Nothing here runs an app; deck-actions.mjs
// does, from the owner's saved deck only.
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFile as systemExecFile } from "node:child_process";

const run = (execFile, file, args, timeout = 4000) =>
  new Promise((resolve) => execFile(file, args, { shell: false, windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024, encoding: "utf8" }, (error, stdout) => resolve(error ? null : String(stdout))));
const idOf = (value) => crypto.createHash("sha256").update(value).digest("hex").slice(0, 16);
const clean = (name) => String(name || "").replace(/[\p{C}]/gu, "").trim().slice(0, 64);

async function list(dir, depth, match, out = []) {
  if (depth < 0) return out;
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    if (e.name.startsWith(".")) continue;
    const full = path.join(dir, e.name);
    if (match(e)) out.push(full);
    else if (e.isDirectory() && !e.name.endsWith(".app")) await list(full, depth - 1, match, out);
  }
  return out;
}

async function macApps({ execFile, home }) {
  const roots = ["/Applications", "/Applications/Utilities", "/System/Applications", "/System/Applications/Utilities", path.join(home, "Applications")];
  const bundles = [];
  for (const root of roots) bundles.push(...(await list(root, 1, (e) => e.isDirectory() && e.name.endsWith(".app"))));
  const apps = [];
  for (const bundle of [...new Set(bundles)]) {
    const json = await run(execFile, "/usr/bin/plutil", ["-convert", "json", "-o", "-", path.join(bundle, "Contents/Info.plist")]);
    let info; try { info = JSON.parse(json || "null"); } catch { info = null; }
    const id = info?.CFBundleIdentifier;
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)+$/.test(id) || info.LSUIElement === true || info.LSBackgroundOnly === true) continue;
    const name = clean(info.CFBundleDisplayName || info.CFBundleName || path.basename(bundle, ".app"));
    const iconFile = typeof info.CFBundleIconFile === "string" ? info.CFBundleIconFile : typeof info.CFBundleIconName === "string" ? info.CFBundleIconName : "";
    const icns = iconFile ? path.join(bundle, "Contents/Resources", iconFile.endsWith(".icns") ? iconFile : iconFile + ".icns") : "";
    apps.push({ id: idOf(id), name: name || id, value: id, follow: id, icon: icns });
  }
  return apps;
}

// The program file a Windows shortcut (.lnk) starts, such as "chrome.exe": Windows reports that
// file for the app in front. Read from the shortcut's LinkInfo (its local path), else its relative
// path; "" for shortcuts that name no program (store apps, installer adverts) or cannot be read.
// [MS-SHLLINK]: a 0x4C-byte header, LinkFlags at 0x14, then the ID list, LinkInfo and strings.
export function shortcutProgram(bytes) {
  try {
    if (!Buffer.isBuffer(bytes) || bytes.length < 0x4c || bytes.readUInt32LE(0) !== 0x4c) return "";
    const flags = bytes.readUInt32LE(0x14), unicode = (flags & 0x80) !== 0;
    const ansi = (at) => { const end = bytes.indexOf(0, at); return end < 0 ? "" : bytes.toString("latin1", at, end); };
    const wide = (at) => { let end = at; while (end + 1 < bytes.length && bytes.readUInt16LE(end)) end += 2; return bytes.toString("utf16le", at, end); };
    const program = (file) => { const name = String(file).split(/[\\/]/).at(-1) || ""; return /^[^<>:"|?*\x00-\x1f]{1,128}\.exe$/i.test(name) ? name : ""; };
    let at = 0x4c;
    if (flags & 0x01) at += 2 + bytes.readUInt16LE(at);
    if (flags & 0x02) {
      const size = bytes.readUInt32LE(at), header = bytes.readUInt32LE(at + 4), info = bytes.readUInt32LE(at + 8);
      if (info & 0x01) {
        const base = header >= 0x24 && bytes.readUInt32LE(at + 0x1c) ? wide(at + bytes.readUInt32LE(at + 0x1c)) : ansi(at + bytes.readUInt32LE(at + 0x10));
        const suffix = header >= 0x24 && bytes.readUInt32LE(at + 0x20) ? wide(at + bytes.readUInt32LE(at + 0x20)) : ansi(at + bytes.readUInt32LE(at + 0x18));
        const found = program(base + suffix);
        if (found) return found;
      }
      at += size;
    }
    // StringData: the name (when present), then the relative path to the target.
    const string = () => { const count = bytes.readUInt16LE(at); const text = unicode ? bytes.toString("utf16le", at + 2, at + 2 + count * 2) : bytes.toString("latin1", at + 2, at + 2 + count); at += 2 + count * (unicode ? 2 : 1); return text; };
    if (flags & 0x04) string();
    if (flags & 0x08) return program(string());
  } catch {}
  return "";
}

async function windowsApps({ env }) {
  const roots = [path.join(env.ProgramData || "C:\\ProgramData", "Microsoft\\Windows\\Start Menu\\Programs"), path.join(env.APPDATA || "", "Microsoft\\Windows\\Start Menu\\Programs")].filter((r) => path.win32.isAbsolute(r));
  const links = [];
  for (const root of roots) links.push(...(await list(root, 3, (e) => e.isFile() && /\.lnk$/i.test(e.name))));
  const apps = [];
  for (const l of links.filter((l) => !/uninstall|readme|help|documentation|website/i.test(path.basename(l)))) {
    const bytes = await fs.readFile(l).catch(() => null);
    apps.push({ id: idOf(l), name: clean(path.basename(l).replace(/\.lnk$/i, "")), value: l, follow: bytes && bytes.length <= 1024 * 1024 ? shortcutProgram(bytes) : "", icon: "" });
  }
  return apps;
}

async function linuxApps({ home, env }) {
  // The session's own list of folders, and the usual ones: a service may start without that list.
  // Snap apps, Ubuntu's Firefox among them, have a folder of their own.
  const session = String(env.XDG_DATA_DIRS || "").split(path.delimiter).filter((d) => path.isAbsolute(d)).map((d) => path.join(d, "applications"));
  const roots = [...new Set([path.join(env.XDG_DATA_HOME || path.join(home, ".local/share"), "applications"), ...session, "/usr/local/share/applications", "/usr/share/applications", "/var/lib/flatpak/exports/share/applications", path.join(home, ".local/share/flatpak/exports/share/applications"), "/var/lib/snapd/desktop/applications"])];
  const apps = [], launchers = new Set();
  // Flatpak's launchers are links to the app's own file.
  for (const root of roots) for (const file of await list(root, 1, (e) => (e.isFile() || e.isSymbolicLink()) && e.name.endsWith(".desktop"))) {
    // As in the desktop's own menu, the first folder's launcher stands for that app (a person's
    // copy in the home folder replaces or hides the system's).
    if (launchers.has(path.basename(file))) continue;
    launchers.add(path.basename(file));
    const text = await fs.readFile(file, "utf8").catch(() => "");
    const entry = text.split(/\n\[/)[0];
    const field = (k) => entry.match(new RegExp("^" + k + "=(.*)$", "m"))?.[1]?.trim() || "";
    if (field("Type") !== "Application" || /^true$/i.test(field("NoDisplay")) || /^true$/i.test(field("Hidden")) || !field("Exec")) continue;
    // The window class Linux reports while the app is in front: the launcher's StartupWMClass, else
    // its desktop file name (the convention GNOME and most toolkits follow, compared ignoring case).
    // A snap's file is named snap_app.desktop.
    const name = path.basename(file, ".desktop"), own = field("X-SnapInstanceName") ? name.split("_").at(-1) : name;
    const follow = (field("StartupWMClass") || own).replace(/[^\w.+-]/g, "").slice(0, 128);
    apps.push({ id: idOf(file), name: clean(field("Name")) || path.basename(file, ".desktop"), value: file, follow, icon: "" });
  }
  return apps;
}

/** The installed apps, sorted by name, without duplicates (same name and launcher). */
export async function installedApps({ platform = process.platform, execFile = systemExecFile, home = os.homedir(), env = process.env } = {}) {
  const found = platform === "darwin" ? await macApps({ execFile, home }) : platform === "win32" ? await windowsApps({ env }) : await linuxApps({ home, env });
  const seen = new Set();
  return found
    .filter((a) => a.name && !seen.has(a.name.toLowerCase() + "\0" + a.value) && seen.add(a.name.toLowerCase() + "\0" + a.value))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

/**
 * A small PNG of an app's icon (macOS: converted once with sips and cached), or null. `cache`
 * is a private folder in the state directory.
 */
export async function appIcon(app, { cache, execFile = systemExecFile, platform = process.platform } = {}) {
  if (platform !== "darwin" || !app?.icon || !cache) return null;
  const out = path.join(cache, app.id + ".png");
  const cached = await fs.readFile(out).catch(() => null);
  if (cached) return cached;
  const stat = await fs.stat(app.icon).catch(() => null);
  if (!stat?.isFile() || stat.size > 32 * 1024 * 1024) return null;
  await fs.mkdir(cache, { recursive: true, mode: 0o700 });
  const done = await run(execFile, "/usr/bin/sips", ["-s", "format", "png", "--resampleHeightWidthMax", "96", app.icon, "--out", out], 8000);
  return done === null ? null : fs.readFile(out).catch(() => null);
}

import { openUsage, usageEndpoint, usageTestTiming, downloadVisitor, officialBuild } from "./usage.mjs";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import * as sea from "node:sea";
import { fileURLToPath } from "node:url";
import { updateSource } from "./update-network.mjs";
import brand from "./brand.json" with { type: "json" };
import { createUpdater } from "./updates.mjs";
import { localIdentity, stateDirectory } from "./identity.mjs";
import { openPairings } from "./pairings.mjs";
import { openDecks } from "./decks.mjs";
import { openPresets } from "./presets.mjs";
import { openProfiles } from "./profiles.mjs";
import { createCompanion } from "./bridge.mjs";
import { createRemote, openRelayIdentity, openRelayChoice } from "./remote.mjs";
import { createJoinCode } from "./join-code.mjs";
import { nodePeerConnection } from "./sdk/adapters/node-peer.mjs";
import { findOjd, createOjdGamepads } from "./ojd.mjs";
import { XBOX_DRIVER_ASSET, XBOX_DRIVER_FILE, XBOX_DRIVER_LICENSE } from "./windows-driver.mjs";
import { setUpWindows, askForWindowsSetup } from "./windows-setup.mjs";
import { singleWindowsInstance, startWindowsShell } from "./windows-shell.mjs";
import { openLanguagePreference, preferredSystemLanguage, nativeMessages } from "./ui-language.mjs";
import { openPhoneSettings } from "./phone-settings.mjs";
import { createJoinAttention } from "./web/join-queue.mjs";
async function main() {
  const isSea = sea.isSea(),
    runtimeRoot = isSea ? null : path.dirname(fileURLToPath(import.meta.url));
  const manifest = isSea ? JSON.parse(sea.getAsset("manifest", "utf8")) : null;
  let shell, instance, activateWhenReady = false, closing = false;
  const windowed = process.platform === "win32" && !process.argv.includes("--headless") && !process.argv.includes("--self-test") && !process.argv.includes("--setup");
  if (windowed && !process.argv.includes("--json")) {
    // Explorer GUI launches may have no valid inherited console handles.
    process.stdout.on("error", () => {}); process.stderr.on("error", () => {});
  }
  if (windowed) {
    instance = await singleWindowsInstance(stateDirectory(), command => {
      if (command === "quit") { if (shell) void shutdown(); }
      else if (command === "report") shell?.send("report");
      else if (shell) shell.activate(); else activateWhenReady = true;
    }, process.argv.includes("--quit") ? "quit" : process.argv.includes("--copy-report") ? "report" : "activate", async pid => {
      // The newly launched process has the user's activation permission. Pass it
      // to the existing tray host before asking that host to restore its window.
      const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "controller-plus-focus-"));
      try {
        const file = isSea ? path.join(temporary, "windows-shell.exe") : path.resolve(runtimeRoot, "../build/package/win-x64/windows-shell.exe");
        if (isSea) {
          const bytes = await asset("native/windows-shell.exe");
          if (crypto.createHash("sha256").update(bytes).digest("hex") !== manifest.files["native/windows-shell.exe"]) throw new Error("Shell integrity check failed.");
          await fs.writeFile(file, bytes, { flag: "wx" });
        }
        execFileSync(file, ["--allow-foreground", String(pid)], { windowsHide: true, stdio: "ignore", timeout: 2000 });
      } finally { await fs.rm(temporary, { recursive: true, force: true }); }
    }, () => shell?.pid || process.pid);
    if (!instance) return;
    if (process.argv.includes("--quit")) { await instance.close(); return; }
  }
  let directory;
  async function asset(key) {
    if (isSea) {
      if (!manifest.files[key])
        throw Object.assign(new Error("Missing asset"), { code: "ENOENT" });
      return Buffer.from(sea.getAsset(key));
    }
    if (process.platform === "win32" && key === XBOX_DRIVER_ASSET)
      return fs.readFile(path.resolve(runtimeRoot, "../third-party/vigembus", XBOX_DRIVER_FILE));
    if (process.platform === "win32" && key === XBOX_DRIVER_LICENSE)
      return fs.readFile(path.resolve(runtimeRoot, "../third-party/vigembus/LICENSE.txt"));
    const real = await fs.realpath(path.join(runtimeRoot, key));
    if (!real.startsWith(runtimeRoot + path.sep))
      throw new Error("Invalid path");
    return fs.readFile(real);
  }
  // Steam runs this before the first start, the download once on its first start. It shows nothing (windows-setup.mjs).
  if (process.argv.includes("--setup")) {
    process.exitCode = process.platform === "win32" && isSea ? await setUpWindows({ asset, helperSHA256: manifest.files["native/helper.exe"], firewall: process.argv.includes("--firewall") }) : 1;
    return;
  }
  let helper;
  // A macOS app bundle names its own signed helper: the virtual-gamepad entitlement only applies
  // to code signed inside the bundle with its provisioning profile, never to an extracted copy.
  const namedHelper = process.env.CONTROLLER_PLUS_INPUT_HELPER,
    namedArgs = (process.env.CONTROLLER_PLUS_INPUT_HELPER_ARGS || "")
      .split(" ")
      .filter(Boolean);
  if (namedHelper && (await fs.stat(namedHelper).catch(() => null))?.isFile())
    helper = namedHelper;
  else if (isSea) {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), "controller-plus-"));
    await fs.chmod(directory, 0o700);
    const key = "native/helper" + (process.platform === "win32" ? ".exe" : "");
    const bytes = await asset(key),
      hash = crypto.createHash("sha256").update(bytes).digest("hex");
    if (hash !== manifest.files[key])
      throw new Error("Native helper integrity check failed.");
    helper = path.join(directory, path.basename(key));
    await fs.writeFile(helper, bytes, { mode: 0o700, flag: "wx" });
  } else
    helper = path.resolve(
        runtimeRoot,
        "../build/controller-input-helper" +
          (process.platform === "win32" ? ".exe" : ""),
      );
  if (process.argv.includes("--self-test")) {
    if (manifest)
      for (const [key, expected] of Object.entries(manifest.files)) {
        const bytes = await asset(key);
        if (
          crypto.createHash("sha256").update(bytes).digest("hex") !== expected
        )
          throw new Error("Packaged asset integrity check failed: " + key);
      }
    const result = JSON.parse(
      execFileSync(helper, [...namedArgs, "--self-test"], {
        encoding: "utf8",
      }).trim(),
    );
    if (!result.ok) throw new Error("Native helper self-test failed.");
    console.log(
      JSON.stringify({
        type: "self-test",
        ok: true,
        platform: process.platform,
        assets: manifest ? Object.keys(manifest.files).length : null,
      }),
    );
    if (directory) await fs.rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(() => {});
    return;
  }
  const helperArgs = [
    ...namedArgs,
    ...(process.env.CONTROLLER_PLUS_VJOY_DLL
      ? ["--vjoy-dll", process.env.CONTROLLER_PLUS_VJOY_DLL]
      : []),
  ];
  // Peer links (WebRTC) for phones on other networks. The addon is built from source with the app
  // (scripts/build_peer.py): next to the core in an app bundle, where it is signed with the app;
  // inside a standalone build, checked against the manifest and extracted like the helper; in a
  // source checkout, from build/peer. Without it, remote phones still connect through the relay.
  async function peerConnection() {
    let file = process.env.CONTROLLER_PLUS_PEER_ADDON || "";
    const bundled = path.join(path.dirname(process.execPath), "peer.node");
    if (!file && isSea && (await fs.stat(bundled).catch(() => null))?.isFile()) file = bundled;
    else if (!file && isSea && manifest.files["native/peer.node"]) {
      const bytes = await asset("native/peer.node");
      if (crypto.createHash("sha256").update(bytes).digest("hex") !== manifest.files["native/peer.node"])
        throw new Error("Peer addon integrity check failed.");
      if (!directory) {
        directory = await fs.mkdtemp(path.join(os.tmpdir(), "controller-plus-"));
        await fs.chmod(directory, 0o700);
      }
      file = path.join(directory, "peer.node");
      await fs.writeFile(file, bytes, { mode: 0o700, flag: "wx" });
    } else if (!file && !isSea) {
      const arch = process.arch === "arm64" ? "arm64" : "x64";
      file = path.resolve(runtimeRoot, `../build/peer/${process.platform}-${arch}/peer.node`);
    }
    if (!file || !(await fs.stat(file).catch(() => null))?.isFile()) return null;
    const addon = { exports: {} };
    process.dlopen(addon, file);
    return nodePeerConnection(addon.exports);
  }
  const remoteEnabled = !/^(0|off|false|no)$/i.test(process.env.CONTROLLER_PLUS_REMOTE || "");
  // The code under the QR that phones can type, kept at controller.plus (join-code.mjs). Off with
  // the relay, or with CONTROLLER_PLUS_JOIN_CODES=0; CONTROLLER_PLUS_JOIN_CODE_ORIGIN names a test server.
  const joinCodesEnabled = remoteEnabled && !/^(0|off|false|no)$/i.test(process.env.CONTROLLER_PLUS_JOIN_CODES || "");
  const joinCodeOrigin = (() => {
    try {
      const url = new URL(process.env.CONTROLLER_PLUS_JOIN_CODE_ORIGIN || brand.publicBaseURL);
      return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.origin : brand.publicBaseURL;
    } catch { return brand.publicBaseURL; }
  })();
  let RTCPeerConnectionImpl = null;
  if (remoteEnabled)
    try {
      RTCPeerConnectionImpl = await peerConnection();
    } catch (error) {
      console.error("Peer links are unavailable:", error.message);
    }
  // The address phones this computer remembers use to find it from other networks.
  const relayIdentity =
    remoteEnabled && !process.env.CONTROLLER_PLUS_NO_PAIRINGS
      ? await openRelayIdentity(stateDirectory()).catch(() => null)
      : null;
  // The nearest relay controller.plus lists, kept in the state folder; CONTROLLER_PLUS_RELAY
  // names one relay instead.
  const namedRelay = process.env.CONTROLLER_PLUS_RELAY || null;
  const relayChoice = remoteEnabled && !namedRelay ? openRelayChoice(stateDirectory()) : null;
  const port = Number(process.env.CONTROLLER_PLUS_PORT || 4320);
  // Nothing of Controller+ is saved on this PC yet: its very first start.
  const firstStart = windowed && isSea && !(await fs.stat(path.join(stateDirectory(), "local-identity.json")).catch(() => null));
  const tls = await localIdentity();
  const updates = createUpdater({
    build: manifest && { version: manifest.version, target: manifest.target, channel: manifest.channel },
    stateDirectory: stateDirectory(),
    requestQuit: () => {
      if (process.platform === "darwin" && process.env.CONTROLLER_PLUS_APP_PID === String(process.ppid))
        console.log(JSON.stringify({ type: "update-quit" }));
      else void shutdown();
    },
  });
  // Usage data goes to the same first-party events API as the phone apps, and only from official
  // builds; source runs, tests and recording runs send nothing unless CONTROLLER_PLUS_USAGE_URL
  // names a server. The studio's Share usage data switch decides the rest (usage.mjs).
  const usage = await openUsage({
    directory: stateDirectory(),
    version: manifest?.version,
    // Only the downloads from controller.plus are built --official; a self-build never sends.
    endpoint: usageEndpoint({ official: officialBuild({ isSea, manifest }), base: brand.publicBaseURL }),
    visitor: () => downloadVisitor(),
    ...usageTestTiming(),
  });
  let shellExecutable, windowsUILanguages = [];
  if (windowed) {
    if (!directory) directory = await fs.mkdtemp(path.join(os.tmpdir(), "controller-plus-"));
    shellExecutable = isSea ? path.join(directory, "windows-shell.exe") : path.resolve(runtimeRoot, "../build/package/win-x64/windows-shell.exe");
    if (isSea) {
      const bytes = await asset("native/windows-shell.exe");
      if (crypto.createHash("sha256").update(bytes).digest("hex") !== manifest.files["native/windows-shell.exe"])
        throw new Error("The Windows shell is damaged. Download Controller+ again.");
      await fs.writeFile(shellExecutable, bytes, { flag: "wx" });
    }
    try {
      const names = execFileSync(shellExecutable, ["--ui-languages"], {
        encoding: "utf8", windowsHide: true, timeout: 1500, maxBuffer: 8192, stdio: ["ignore","pipe","ignore"],
      });
      windowsUILanguages = names.trim().split(/\s+/);
    } catch { /* The system format locale still works with an older tray helper. */ }
  }
  // Fixed numeric slots mirror the native tray. No translated text is a command.
  const trayKeys = [
    "The studio could not open. Install Microsoft Edge or Chrome, then choose Open Controller+ here.",
    "The studio opened in your browser. Controller+ keeps running here. Choose Quit to stop phone input.",
    "Report copied. Paste it into an email to hello@controller.plus.",
    "Open Controller+",
    "Install Xbox controller driver",
    "Check controller",
    "Copy a report",
    "Quit Controller+",
    "Phone input keeps running when you close the studio. Right-click this icon to open it or quit.",
    "Phone input is running"
  ];
  let uiWords = new Map();
  const trayLabel = text => uiWords.get(text) || text;
  const trayText = () => trayKeys.map(text => trayLabel(text).replace(/[\r\n\0]/g, " ").slice(0, 400));
  const languagePreference = await openLanguagePreference(stateDirectory(), {
    system: preferredSystemLanguage(process.env, process.platform, windowsUILanguages),
    onChange: async tag => {
      uiWords = await nativeMessages(asset, tag);
      trayText().forEach((text,i) => shell?.send("label " + i + " " + text));
    },
  });
  const service = createCompanion({
    usage,
    onJoinRequests: createJoinAttention(line => { if (process.argv.includes("--json")) process.stdout.write(line); }),
    updates,
    port,
    tls,
    renewIdentity: () => localIdentity(),
    tlsPort: Number(
      process.env.CONTROLLER_PLUS_TLS_PORT || (port === 0 ? 0 : port + 1),
    ),
    asset,
    helper,
    helperArgs,
    presets: await openPresets(stateDirectory()),
    profiles: await openProfiles(stateDirectory()),
    // New phones wait in the studio until the owner lets them in (a setting there turns it off).
    languagePreference,
    phoneSettings: await openPhoneSettings(stateDirectory()),
    decks: await openDecks(stateDirectory()),
    deckDirectory: stateDirectory(),
    appIconCache: path.join(stateDirectory(), "icons"),
    pairings: await openPairings(process.env.CONTROLLER_PLUS_NO_PAIRINGS ? null : stateDirectory()),
    gamepadFallback: (() => {
      const executable = process.platform === "darwin" ? findOjd() : null;
      return executable ? (emit) => createOjdGamepads({ executable, emit }) : null;
    })(),
    allowedHostnames: (process.env.CONTROLLER_PLUS_ALLOWED_HOSTS || "")
      .split(",")
      .filter(Boolean),
    remote: remoteEnabled
      ? (handlers) =>
          createRemote({
            relay: namedRelay,
            relays: relayChoice,
            name: os.hostname().replace(/\.local$/i, "").slice(0, 48) || "Computer",
            identity: relayIdentity,
            RTCPeerConnectionImpl,
            handlers,
          })
      : null,
    joinCode: joinCodesEnabled ? (handlers) => createJoinCode({ origin: joinCodeOrigin, ...handlers }) : null,
  });
  // On the very first start Windows asks once, for the gamepad driver and the firewall together. Steam has done both by then.
  const ready = await service.listen(firstStart ? { setup: options => askForWindowsSetup({ shell: shellExecutable, ...options }) } : {});
  await updates.start();
  // Test harness rendezvous: only a locally configured numeric loopback fixture can enable it.
  if (process.env.CONTROLLER_PLUS_UPDATE_TEST === "1" && updateSource(brand.publicBaseURL).test)
    await fs.writeFile(path.join(stateDirectory(), ".update-test-ready.json"), JSON.stringify({
      ownerURL: ready.ownerURL, version: manifest?.version, pid: process.pid, appPid: process.ppid,
    }), { mode: 0o600 });
  if (process.argv.includes("--json"))
    console.log(
      JSON.stringify({
        type: "ready",
        ownerURL: ready.ownerURL,
        port: ready.port,
        tlsPort: ready.tlsPort,
      }),
    );
  else if (!windowed) console.log("Controller+ desktop controls: " + ready.ownerURL);
  if (windowed) {
    const icon = path.join(directory, "AppIcon.ico");
    await fs.writeFile(icon, isSea ? await asset("native/AppIcon.ico") : await fs.readFile(path.resolve(runtimeRoot, "../Resources/AppIcon.ico")));
    const report = path.join(stateDirectory(), "windows-report.txt");
    async function freshCheck() {
      const previous = service.getBackend().controllerCheck;
      service.native({ type: "probe" }); service.native({ type: "controller-check" });
      const end = Date.now() + 6000;
      while (service.getBackend().controllerCheck === previous && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 50));
      const current = service.getBackend();
      return current.controllerCheck === previous ? { ...current, controllerCheck: { confirmed: false, error: "helper_did_not_answer" } } : current;
    }
    uiWords = await nativeMessages(asset, languagePreference.effective);
    // The studio opens behind nothing: first the one question, then the window.
    await Promise.race([ready.setupAsked, new Promise(resolve => setTimeout(resolve, 20000).unref())]);
    if (closing) return;
    shell = await startWindowsShell({ labels:trayText(), executable: shellExecutable, url: ready.ownerURL, directory: stateDirectory(), icon, report,
      onExit: () => { void shutdown(); }, onCommand: async command => {
        if (command === "quit") return shutdown();
        if (command === "check") {
          const backend = await freshCheck();
          shell.send("message " + trayLabel(backend.controllerCheck?.confirmed ? "Windows sees your Controller+ controller through XInput. You can open your game." :
            backend.gamepadAvailable ? "The driver is ready, but Windows has not detected a Controller+ controller. Connect a phone set to Controller, then check again." : "The Xbox controller driver is not ready. Choose Install Xbox controller driver here. Keys and the mouse still work."));
        }
        if (command === "install") {
          const response = await fetch(new URL("/api/action", ready.ownerURL), { method: "POST", headers: { Authorization: "Bearer " + service.ownerToken, "Content-Type": "application/json" }, body: JSON.stringify({ action: "install-xbox-driver" }) });
          const result = await response.json();
          shell.send("message " + trayLabel(!response.ok ? result.message || "Driver setup is already running or the driver is already installed. Choose Check controller." :
            service.getBackend().driverInstall === "restart-required" ? "Windows says a restart is needed. Keys and the mouse work until you restart." : "Driver setup finished. Phones set to Controller are ready; choose Check controller to confirm."));
        }
        if (command === "report") {
          // The studio's Report a problem, word for word, with a fresh check of the driver and of
          // what Windows sees in its details. Nothing is sent; the person pastes it where they choose.
          await freshCheck();
          const response = await fetch(new URL("/api/report", ready.ownerURL), { headers: { Authorization: "Bearer " + service.ownerToken } });
          const r = await response.json();
          await fs.writeFile(report, `To: ${r.to}\nSubject: ${r.subject}\n\n${r.body}`.replace(/\r?\n/g, "\r\n"), { mode: 0o600 });
          usage.feature("support", "report-copy");
          shell.send("copy");
        }
        if (process.argv.includes("--json") && ["tray-ready", "no-taskbar", "opened", "window-ready", "activated", "copied", "browser-fallback"].includes(command))
          console.log(JSON.stringify({ type: "shell", event: command }));
      } });
    if (activateWhenReady) shell.activate();
  } else if (!process.argv.includes("--headless")) {
    const command =
      process.platform === "darwin"
        ? "open"
        : process.platform === "win32"
          ? "rundll32.exe"
          : "xdg-open";
    const args =
      process.platform === "win32"
        ? ["url.dll,FileProtocolHandler", ready.ownerURL]
        : [ready.ownerURL];
    spawn(command, args, {
      stdio: "ignore",
      detached: true,
      windowsHide: true,
    }).unref();
  }
  async function shutdown() {
    if (closing) return;
    closing = true;
    await shell?.close();
    await updates.close();
    await service.close();
    await usage.close();
    RTCPeerConnectionImpl?.cleanup();
    if (directory) await fs.rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(() => {});
    await instance?.close();
    process.exit(0);
  }
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
main().catch((error) => {
  console.error("Controller+ could not start:", error.message);
  if (process.platform === "win32" && !process.argv.includes("--headless") && !process.argv.includes("--self-test") && !process.argv.includes("--setup")) {
    const script = "$w = New-Object -ComObject WScript.Shell; $w.Popup($env:CONTROLLER_PLUS_START_ERROR, 0, 'Controller+', 16) | Out-Null";
    spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], {
      windowsHide: true, stdio: "ignore", env: { ...process.env, CONTROLLER_PLUS_START_ERROR: "Controller+ could not start. " + error.message + " Close any other copy, then try again." },
    }).on("exit", () => process.exit(1));
  } else
    process.exitCode = 1;
});

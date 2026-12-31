# Windows download and signing

`python scripts/build.py --target win-x64` produces:

- `dist/ControllerPlus-<version>-win-x64.zip`: the download. Extract it, then double-click its only executable, `controller-plus.exe`.
- `dist/win-x64/`: the same portable files before compression.
- `build/package/win-x64/`: build intermediates, not a user download.

The executable has Controller+ icon and version resources and uses the Windows GUI subsystem. It contains Node, the native input helper, native tray host, studio assets and the original signed ViGEmBus installer. No Node installation or driver download is required. The ZIP holds exactly six files (`controller-plus.exe`, `build.json`, `LICENSE.md`, `NODE-LICENSE.txt`, `THIRD-PARTY-NOTICES.txt`, `README.txt`), because the 1.9.0 updater refuses any other file; the driver licence is included verbatim in `THIRD-PARTY-NOTICES.txt`. The licence is also embedded and extracted beside the installer. ViGEmBus's BSD 3-Clause licence permits binary redistribution when its copyright, conditions and disclaimer accompany the distribution; do not imply Nefarius endorses Controller+.

Edge app mode uses a separate `studio-profile` under the user's Controller+ state directory, with a 1280 by 900 initial window. Chrome app mode is the next choice, then the default browser. A per-state-directory named pipe is acquired before listeners or native input start. A second launch requests activation, then exits. The tray host locates the dedicated browser process's Controller+ window and sets its icon. Windows controls foreground permission and browser taskbar grouping, so those details still need a visible Windows desktop check.

Closing the studio leaves Controller+ and phone input running. This keeps a player from losing controls when they close setup to start a game. The native tray menu provides Open, Install Xbox controller driver, Check controller, Copy a report and Quit. Quit closes the studio, releases inputs, unplugs targets and stops the helper, tray and servers. `controller-plus.exe --quit` uses the same cleanup path. There are no new runtime dependencies.

`controller-plus.exe --setup` prepares a PC without showing a window. It needs administrator rights and no internet connection. It makes a folder that only Windows and administrators can reach and asks the input helper whether a gamepad driver answers. Only if there is none, it compares the bundled installer with its pinned SHA-256 and runs it with `/exenoui /qn /norestart`. With `--firewall` it also adds one incoming rule to the Windows firewall, named Controller+ and limited to this program. Exit code 0 means ready and 3010 means that Windows has to restart first. Any other code comes from the installer, whose log then stays at `%SystemRoot%\Temp\controller-plus-driver-setup.log`.

The download asks for `--setup --firewall` once, on its very first start, with a single Windows approval. Until that is answered it listens on this PC only, so the firewall has no reason to ask a second question. Phones already connect through controller.plus. After a **No** nothing else is asked, and the studio and the tray still offer the driver. A store that prepares a program before its first start can run `--setup` itself. Steam does, and sets the firewall from its own script.

A PC without a taskbar refuses the tray icon, for example while Explorer is starting or on a handheld in full screen mode. Controller+ then works without it, tries again every five seconds, and quits when the studio is closed.

**Install Xbox controller driver** in the studio or tray runs the same bundled installer with `/quiet /norestart /log`, elevated once through Windows RunAs. The original Authenticode signature is verified before launching it. Exit codes 0, 1641 and 3010 are recognized; a required restart is reported. Setup failure leaves keys and the mouse working. The running helper re-probes the bus when setup returns; existing Gamepad choices resume without restarting Controller+ when Windows makes the driver available. The actual supported-client test determines whether a Windows restart is needed on that machine.

Check controller obtains each ready Controller+ target's XInput user index from ViGEmBus, then calls Windows `XInputGetState` for that index. It does not treat a physical controller elsewhere in the system as proof. The owner API exposes `backend.controllerCheck`; `POST /api/action` with `{"action":"check-controller"}` refreshes it. Before a phone set to Controller sends a gamepad button, a ready driver alone does not yield a successful controller check.

Copy a report copies the studio's **Report a problem** text, word for word, after a fresh controller check: the shared status codes, the Windows edition and build, and the Xbox controller driver line (installed or not, the last setup and its exit code, whether Windows sees a Controller+ controller through XInput). It is built from fixed words and numbers only, as on the Mac: no owner URLs or tokens, QR contents, identities, phone names, pairing data or paths. It is written to `windows-report.txt` in the state directory, then copied to the clipboard. The owner API serves the same report at `GET /api/report` and its details at `GET /api/diagnostics`. The installer's own log and result stay in `windows-driver/` under the state directory, and the report says so.

## ViGEmBus maintenance and retirement

ViGEmBus is archived upstream, so 1.22.0 is its final release and no fixes will come from its authors. Controller+ keeps shipping that exact installer only while the checks below pass. The pinned source URL, size, SHA-256 and licence are in [third-party/vigembus/README.txt](../third-party/vigembus/README.txt).

What stays fixed:

- The installer is bundled byte for byte with its original Nefarius signature. The build and the runtime both refuse it unless its SHA-256 matches the pinned value, and the runtime verifies the Authenticode signature before launching it. It is never modified, repackaged or re-signed.
- Setup installs the driver only on a PC that has none. A driver that is there, also an older one or one of another program, stays untouched. Controller+ never updates or removes it.
- Setup needs no download, so an unavailable upstream release page does not affect existing or new installs.

Checks before every Windows release (the release lead records the date and result in the release notes):

1. The bundled file still matches the pinned size and SHA-256, and `signtool verify /pa /all /v` (or `Get-AuthenticodeSignature`) reports a valid signature from the same signer as 1.22.0.
2. Microsoft's recommended driver block rules (the vulnerable driver blocklist, also enforced when Memory integrity is on) do not list ViGEmBus or its signer.
3. Published advisories (the National Vulnerability Database and the archived upstream repository) show no unfixed vulnerability in ViGEmBus 1.22.0.
4. On a current Windows 11 x64 client and a Windows 11 Arm client, `--setup` and the owner action install the bundled driver with Memory integrity on, and the same running app sends phone input that `XInputGetState` reads (the real machine workflow does this on its hosted Arm client).

Fallback while the driver is unavailable on a computer: the helper uses an installed vJoy DirectInput device if present; otherwise gamepad targets are shown as off with the reason, and keys, mouse, typing and decks keep working. Phone profiles are not changed.

Stop shipping the installer when any of these happens: a check above fails and cannot be fixed without changing the signed file; Windows blocks the driver or its signer; an unfixed security vulnerability in ViGEmBus 1.22.0 is published; or the signature stops validating. The action, in the next Windows release:

1. Remove `third-party/vigembus/` from the package and the **Install Xbox controller driver** action from the studio and tray, and keep its licence in `THIRD-PARTY-NOTICES.txt` only for as long as earlier releases that contain it are offered.
2. Keep using a ViGEmBus that is already installed only while Windows still loads it and no unfixed vulnerability is known; for a vulnerability, stop using it and tell the owner in the studio and in **Copy a report** how to remove it from Windows' installed apps. Controller+ does not uninstall drivers itself.
3. Make vJoy, or a maintained, signed virtual gamepad driver chosen after its own licence and signature review, the gamepad backend. A new driver needs the owner's explicit approval before it is bundled, following the same pinned-hash, original-signature and owner-action rules.
4. Say in the release notes and the Windows README that the Xbox controller driver is no longer included and what replaces it.

## Code signing

Unsigned application builds can show Windows SmartScreen's unknown-publisher warning. Purchasing or selecting a certificate is the lead's decision. Signing also does not guarantee immediate SmartScreen reputation. The third-party ViGEmBus installer and driver already carry the upstream signatures; never modify or re-sign them.

Use Windows SDK **SignTool** with a trusted Authenticode code-signing certificate and its private key held outside the repository, ideally hardware or a signing service. Use SHA-256 file digests and RFC 3161 timestamps with SHA-256 timestamp digests. A credential-free example for a certificate already available in the signing machine's certificate store:

```powershell
signtool sign /sha1 <certificate-thumbprint> /fd SHA256 /tr <CA-RFC3161-timestamp-URL> /td SHA256 <file>
signtool verify /pa /all /v <file>
```

`CONTROLLER_PLUS_SIGN_SCRIPT` may name an external PowerShell script that accepts a single file path, signs it, verifies it and exits nonzero on any failure. The build invokes it:

1. After compiling `controller-input-helper.exe` and `windows-shell.exe`, before creating the asset hashes and SEA blob. Both extracted executables must retain valid signatures.
2. After SEA injection, icon/version edits and GUI-subsystem selection on `dist/win-x64/controller-plus.exe`. Nothing may edit that executable afterward.
3. The build then computes the final executable hash and creates the ZIP. The ZIP itself does not receive an Authenticode signature; its published checksum must describe the final archive.

The script is optional for personal self-builds and must not be stored with credentials in source control. `build.json` identifies signing as unsigned unless a configured signing script completed. No signing key or certificate was supplied for this work.

Reference: [Microsoft SignTool](https://learn.microsoft.com/en-us/windows/win32/seccrypto/signtool).

## Shared studio request

No file under `runtime/web` was edited. When the macOS studio changes are synced, preserve the Windows shell imports/lifecycle in `runtime/main.mjs`, the Windows owner routes and driver failure message in `runtime/bridge.mjs`, and the `ViGEmBus-LICENSE.txt` updater allowlist entry.

For the shared studio, add a Windows-only **Check controller** button calling the existing `check-controller` owner action. Render `backend.controllerCheck.confirmed` as “Windows sees your controller” only after a fresh XInput confirmation; otherwise ask the player to connect a phone in Gamepad mode. Add **Copy a report** using `/api/windows/report` and the clipboard, with a download fallback. Display `backend.driverMessage` on setup failure and `driverInstall === "restart-required"` as a restart request. Keep the current QR and pairing flow. These controls already exist in the native Windows tray while the shared page is being revised.

## Automated proof and remaining desktop check

The real-machine workflow retains real native keys, mouse, typing, extended keys, helper/self-test and driver fallback checks. A Server install refusal is recorded as an expected restriction only when the original installer reports Windows Server and code 1603. Other install failures fail the job. The Windows 11 Arm job runs the same x64 application and helper under Windows emulation, using the bundled installer's native Arm64 driver payload; it must prove button/stick input through XInput and recovery in the same app process.

The shell harness uses a native window fixture to prove process ownership, app/profile/size arguments, title, icon, activation, close-to-tray and clean quit. It separately renders the real packaged studio with headless Chrome. It never opens Edge or a visible browser. Interactive UAC, visible Edge/Chrome taskbar identity and foreground behavior, SmartScreen, physical phone pairing, games and rumble require a person's supported Windows desktop run. Headless Chrome and the fixture do not count as those checks.

Verified on 10 November 2026 by a passing run of the real machine workflow (`.github/workflows/real-machine.yml`) on source `cbc5c92`. Windows Server 2022 passed all fallback and shell checks. Windows 11 Enterprise Arm64 build 26200 installed the original signed driver with exit code 0, then the same running x64 app/phone produced native Xbox button and stick reports. The helper confirmed Controller+ at XInput slot 0. Neither Windows nor the app restarted. Temporary executable cleanup retries handle Windows file locks; only the hosted input harness uses OS-assigned ports to avoid reserved ranges.

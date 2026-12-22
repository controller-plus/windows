# Build Controller+ for Windows

[Overview](../README.md) · [Platform reference](reference.md) · [License](../LICENSE.md)

After cloning, install Gitleaks and run `python3 scripts/setup_git.py` to turn on the repository’s Git hooks. All commands below run at the repository root.

## Build

Install Node 22, Python 3, and Zig. Windows x64 can also be cross-compiled from macOS or Linux. Then run from this repository:

```sh
npm ci
python3 scripts/build.py --target win-x64
```

The script obtains checksum-verified official Node 22.23.4 archives and embeds the runtime, native helper, controller assets and the unchanged official signed ViGEmBus 1.22.0 installer in one executable. It checks the installer's pinned SHA-256 before packaging. `--no-download` requires previously cached Node archives. The download is `dist/ControllerPlus-<version>-win-x64.zip`. Extract it, then double-click its only executable, `controller-plus.exe`. Portable files are under `dist/win-x64/`; build intermediates are not part of the download. See [Windows download and signing](windows-release.md).

The Windows helper links SetupAPI and User32. It uses the vendored official ViGEm headers; no ViGEmClient DLL or import library is required. The installer source URL, size, checksum and BSD-3-Clause license are in [third-party/vigembus/README.txt](../third-party/vigembus/README.txt). Header provenance and the MIT license are in [third-party/vigemclient/README.txt](../third-party/vigemclient/README.txt).

## Check compatibility from a public checkout

After `npm ci`, run these checks from the repository root. They use synthetic phones and temporary storage. The Studio tests require Chrome.

```sh
node --test --test-concurrency=1 tests/one-table-migration.test.mjs tests/studio-compatibility.test.mjs tests/mix-match-compatibility.test.mjs
node --test --test-concurrency=1 tests/pairing-durable.test.mjs tests/pairing-durable-browser.test.mjs
```

The [released fixtures](../tests/fixtures/released/README.md) contain the desktop modules that read older downloads, profiles and saved controls. The package check exercises the installed and unpacked layouts. No history before the public source release is needed.

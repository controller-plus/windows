![Controller+ for Windows with a phone controller](docs/images/cover.png)

# Controller+ for Windows

Play a Windows game with your phone. Each phone can appear as an Xbox 360 controller or press the game keys you assign to it.

**[Download for Windows](https://controller.plus/downloads)** · [Phone controller](https://controller.plus/) · [Build your own](#build-your-own) · [Documentation](docs/README.md)

[Source-available under PolyForm Noncommercial 1.0.0](LICENSE.md). You can build and modify the app for personal, noncommercial use.

## Connect and play

| Step | How it works |
| --- | --- |
| **Start playing** | Open Controller+ on Windows, scan its QR with your phone, and allow the phone in the desktop app when asked. |
| **Use your phone as an Xbox 360 controller** | Choose **Install the Xbox controller driver** and approve the Windows administrator prompt. The signed ViGEmBus installer is bundled. Its upstream is archived. Read the [driver support plan](docs/windows-release.md#vigembus-maintenance-and-retirement). |
| **Skip the driver** | Choose a game keys profile, then map the controls to the keys your game uses. Test a press in the desktop app before switching to your game. |

A phone browser can join without installing the mobile app. For desktop typing, a trackpad or a button deck, use the native phone app and approve the controls on the computer.

## Build your own

Use Node.js 22 with npm, Python 3.11 or newer, and Zig. Run these commands from the repository root.

```sh
npm ci
python3 scripts/build.py --target win-x64
```

Open `dist/win-x64/controller-plus.exe`. The same folder also contains the build record. A personal build is unsigned by default.

Personal builds start with usage reporting off. [Full build instructions](docs/build.md) · [Platform reference](docs/reference.md)

## Explore

[Game keys, mouse and controller profiles](docs/reference.md#profiles-gamepad-buttons-keys-and-the-mouse) · [Signing and driver checks](docs/windows-release.md) · [Driver provenance and license](third-party/vigembus/README.txt) · [Real machine checks](docs/reference.md#real-machine-checks)

## Contribute

We welcome bug reports and ideas. Include the app version, your device and what you expected to happen. By submitting a pull request, you agree to the [contributor license](CONTRIBUTING.md). You keep ownership and allow All Blue LLC to use and relicense your contribution commercially.

[Report a security issue privately](SECURITY.md) · [Email support](mailto:hello@controller.plus)

## License

**[PolyForm Noncommercial 1.0.0](LICENSE.md)** covers this app. Keep required notices with copies you share. Commercial use and commercial distribution of the app code require separate permission. Third-party components keep their own licenses.

Building a commercial game? The [Controller+ SDK](https://controller.plus/developers) has a separate license that permits commercial game integration.

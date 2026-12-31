![Controller+ for Windows with a phone controller](docs/images/cover.png)

# Controller+ for Windows

Give a friend a controller for your next PC game. Scan the code in the Windows app and choose an Xbox 360 gamepad profile, or put keyboard keys on the phone.

**[Download for Windows](https://controller.plus/downloads)** · [Phone controller](https://controller.plus/) · [Build your own](#build-your-own) · [Documentation](docs/README.md)

[Source-available under PolyForm Noncommercial 1.0.0](LICENSE.md). You can build and modify the app for personal, noncommercial use.

## One phone per player

Choose a phone on the left. Pick its profile beside the picture. For a local multiplayer game that accepts several gamepads, each friend can use a separate phone.

![Four phones in separate seats, with the selected controller and its Gamepad profile](docs/images/studio-players.png)

The QR codes in these pictures open the [downloads page](https://controller.plus/downloads). Scan the one in your own desktop app to connect.

## Connect and play

| Step | How it works |
| --- | --- |
| **Start playing** | Open Controller+ on Windows, scan its QR with your phone, and allow the phone in the desktop app when asked. |
| **Use your phone as an Xbox 360 controller** | The first time you open Controller+, Windows asks once whether it may make changes. Choose **Yes**. That installs the bundled gamepad driver and lets your phone through the Windows firewall, and nothing asks again. The driver is the signed ViGEmBus. Its upstream is archived. Read the [driver support plan](docs/windows-release.md#vigembus-maintenance-and-retirement). |
| **Skip the driver** | Choose **No**, then a game keys profile, and map the controls to the keys your game uses. Test a press in the desktop app before switching to your game. |

A phone browser can join without installing the mobile app. For desktop typing, a trackpad or a button deck, use the native phone app and approve the controls on the computer.

## Choose its look from the computer

Click a look and the phone changes with it. The first seven are free. Camo, Metal, Mixes and the rest come with Pro on the phone, and a phone without Pro tries each one for a few seconds.

![Mira’s iPhone in Cube Camo, chosen from the row of looks under its picture](docs/images/studio-looks.png)

## After the game

Use the phone app and approve desktop control on your computer. [See the setup screens](docs/reference.md).

| **A button deck for shortcuts** | **A trackpad for the sofa** |
| --- | --- |
| ![Media keys on a phone, including play, volume and mute](docs/images/deck-phone.webp) | ![Phone trackpad with separate click, right click, Escape and Enter keys](docs/images/trackpad-phone.webp) |
| Group the controls you use together on one page. | Move the pointer, click or press Enter from your seat. |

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

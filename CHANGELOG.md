# Changelog

## 1.23.0 (2026-12-31)

- **Windows sets itself up.** The first time you open Controller+, Windows asks once whether it may make changes. After **Yes** the gamepad driver is there and your phone gets through the firewall. Before, there were three steps: a firewall question over the code, a button to install the driver, and another approval.
- **Works without a taskbar.** On a handheld in full screen mode, or while Windows was still starting, Controller+ closed without a word. Now it runs there too, and closing its window quits it.
- `controller-plus.exe --setup` prepares a PC without showing a window, for stores and administrators. [How it works](docs/windows-release.md).
- **Calm on small PCs.** While a phone was asking to join, a pulsing light behind the question kept a whole processor busy. It now uses next to nothing, and the question has a clear yellow edge.

## 1.22.6 (2026-12-31)

- **The page answers a click at once.** Going from Controller to Trackpad, Keyboard or Button deck and back could take a second or two on a busy computer. Every picture is now drawn once and kept, so the page follows your click.

## 1.22.5 (2026-12-31)

- **Keys like real hardware.** On a phone that plays in the browser, DRIFT, BOOST, STEADY and START are now black keys in steel rings, and FIRE is a red one. The flight stick in the app's picture has the same FIRE key.
- **Practice on the phone.** The phone's scan screen in the browser has a PRACTICE key with sixteen small pixel games, four for each kind of controller. The red BACK key closes them, and so does joining a computer.
- **Tilt from the start.** Wheel and flight stick steer by tilting as soon as they open. If the phone's browser has to ask for permission, it does so after your first touch. **Tilt steering** in the phone's menu turns it off.
- The key that leaves the computer shows a power sign. X is now only a button for your games.
- In languages with long words, a word wider than its button now always takes a second line.

## 1.22.4 (2026-12-31)

- **The code to scan is the page while no phone is connected.** It is large, also when the app already knows your phones. As soon as a phone is here, its controller takes the room and the code moves to the side.
- **Every look has its own place.** Each part in **Mix and match** now shows a picture and its full name.
- **One language on the whole page.** The small screen on the picture, the keys of the Button Deck, the built-in profiles and every hint now follow the language you chose, in all 60 of them. Words stay inside their boxes in each one.
- **Arabic, Hebrew, Persian and Urdu** read from the right in the panels too, and the arrow of a list keeps clear of the words.
- **Sound and feel** uses its full width. Two dials show the dead zone and move with your sticks, the trigger feels are drawn as curves, and the phone's own sounds and vibration stand beside them.
- Short labels keep their words whole, and lists no longer cut the lower part of letters such as g and y.
- **Write to us.** A card in the side bar invites suggestions, bug reports or anything else.
- Phones that play in the browser get the improvements of Controller+ SDK 0.44.4: a game's menu opens and closes without a stray press, BOOST lights up only when it can fire, and words on large buttons stay readable.

## 1.22.3 (2026-12-30)

- **Larger buttons.** On a phone that plays in the browser, the four buttons of the wheel and the three of the flight stick are a third larger. The picture in the app shows them the same way.
- The name of the chosen mode keeps its distance from the edge while the app waits for something.

## 1.22.2 (2026-12-30)

- The deck's picture is always whole, however many pages you add. The page keys go on a second line when they need one.
- Right after a phone joins, everything about its controller stands beside the picture without scrolling. Until you allow the settings on the phone, the page says that it is waiting for that.
- In every language, a choice shows its full name. A long name takes a second line.

## 1.22.1 (2026-12-30)

- When a phone leaves, the page keeps its size and says so above the picture.

## 1.22.0 (2026-12-30)

- **One page per phone.** The picture, what the buttons do, the look, the sound and the feel are on one page. Every choice is a line that says what is chosen. Click it and its pictures open there.
- **Click a button on the picture** and the panel beside it changes that button. **Done** brings the other choices back.
- **Button Deck.** Wider dark keys with one meaning per color: green plays, amber is sound, blue opens apps, red leaves or stops. A key lights up only while it is on. Dark keys are free now. Glass keys need Pro.
- **Nine and six buttons, trackpad and keyboard** have the new keys of the phone apps.
- The code for another phone is small once a phone is connected, so your controller gets the room.
- A question mark appears when you point at a choice.
- In a small window, and in every language, the four modes stay on one line.
- The app says what games see: on Windows that is an Xbox controller, whatever letters your buttons show.

This version also has the fixes of 1.21.5 to 1.21.11 below, which had no downloads of their own.

## 1.21.11 (2026-12-27)

A held button on the older JSON connection stays down while the phone keeps sending the same input. Repeated packets refresh the timeout without firing a second press. The safety release still applies when packets stop.

## 1.21.10 (2026-12-27)

Pressing Jump after a brief stall while still holding Attack now fires only Jump. The browser host restores the continuing buttons first and preserves the recovery flag from a direct host.

## 1.21.9 (2026-12-27)

The bundled browser host now recognizes a held button when the next input after a brief interruption moves the stick. Games can restore movement without treating the hold as a second press.

## 1.21.8 (2026-12-27)

When you turn off Game sounds, the browser controller stops downloading game sound files. It remembers that choice when you reconnect. Game rumble and button sounds still follow their own settings.

## 1.21.7 (2026-12-27)

When a gamepad disconnects, the browser controller releases its inputs and uses the next connected gamepad. A disconnected pad can no longer keep a button pressed or a stick tilted.

## 1.21.6 (2026-12-27)

The built-in browser controller keeps sending touch input when the browser blocks physical gamepads. A lost gamepad permission releases any buttons the pad held.

## 1.21.5 (2026-12-27)

The built-in controller no longer requests the public relay list when opened directly over HTTPS. Joining a room on another relay still checks that the relay is trusted.

## 1.21.4 (2026-12-24)

The studio keeps what you type and does what you asked:

- Names, websites and text keep every letter, also when you pause while typing. Before, a website typed slowly could be saved scrambled.
- Adding an app or a recorded shortcut to a key with several steps adds one more step. Before, it replaced all of them.
- **Not listed? Switch to it** takes the app you switch to. Before, the countdown ended and nothing was added.
- The question whether your other phones get a change too stays until you answer it. Before, it could disappear, and the studio stopped taking changes.
- A key you drag to the right, or to the last place, lands where you drop it.
- Glass keys can go back to bright ones.
- The lists of apps and Steam games load again after a failed try.

A phone that you remove while it is asleep or out of reach stays removed. Before, it could come back with its old place.

## 1.21.3 (2026-12-24)

- The Motion remote in the app is now the one on your phone: both screens, the four small keys, the thumb pad and your buttons where you find them. Hold a button or move the stick on the phone to see it there.
- With two buttons and no stick, the Remote on phones that play in the browser covered the bright edge of its body. The body is now a little wider there. The buttons keep their size.

## 1.21.2 (2026-12-24)

- In the controller picture, the labels beside the buttons stay in place when the page changes. Before, they jumped for a moment.

## 1.21.1 (2026-12-23)

- Buttons, sticks and the trackpad reach Windows within about two milliseconds. Before, a press could wait 15.
- The trackpad follows slow fingers, and two fingers scroll as far as they travel. Before, slow movements were lost and one swipe could run through a whole page.
- Opening an app, a website or a file from a deck key no longer holds up the gamepads, even while Windows asks for permission.
- **Type text** presses Enter at a line break and Tab at a tab. Messages with several lines arrive whole in chat apps and browsers.
- With Hamachi, Radmin VPN or ZeroTier installed, the QR code names your Wi-Fi or Ethernet network. Phones then connect directly, so decks, the trackpad and the keyboard work.
- The code people can type on a phone is back as soon as the computer wakes.
- Quitting from the tray closes the studio and never another window.

## 1.21.0 (2026-12-23)

The computer now shows every look a phone can wear, with new Camo, Metal and Mixes shelves. Pick Blue Camo, Solid Gold, Gunmetal, Cube Camo or 17 other new looks there and the phone changes with it. Before, a phone in one of these looks appeared in gray.

The profiles beside a phone show everyone who uses them, and **Give to** lists a phone as soon as it joins. Before, a phone that joined while another phone's page was open could be missing from both.

In a phone's browser:

- The start screen says SCAN QR CODE and points at the key to press. MENU starts with Scan QR code and Enter code.
- A shape that a game picks for the phone lasts for that game only.
- One finger draws. A palm on the screen adds no lines.
- The stick and buttons you hold stay held when a game changes their names.
- Fast typing keeps every letter, also right after Shift.
- The flight throttle is back where you left it after a lost connection.
- The Remote points straight ahead when you return from another app.
- Light vibrations feel lighter than strong ones.
- On an iPhone, button sounds come back after a call or a locked screen.
- Shiny looks follow the phone's tilt.
- The controller works where the browser blocks site storage.

When an update fails to download, you can try again right away.

In Arabic, Persian, Hebrew and Urdu, the app's name keeps its plus at the end.

## 1.20.2 (2026-12-23)

An update offer that has been waiting for hours is looked up again when you press it, so the download no longer fails after a newer release has replaced it. If a download fails, the next press looks again too.

When the Wi-Fi drops or the computer sleeps, a phone playing in its browser notices within about ten seconds and reconnects. Before, it could look connected while its buttons did nothing. The Remote’s stick is round in iPhone browsers, and its outline is sharp.

If the part of Controller+ that sends keys and buttons to your computer stops, it starts again by itself in a moment and your phones stay connected. Before, you had to quit and reopen the app.

A malformed request from the network, or a game picture that cannot be read, no longer closes the app. Names with letters such as ş or 日 are always saved whole.

On a phone in its browser, MENU › Scan QR code now has a BACK key to the controller. Before, closing the camera left the phone on the scan screen.

## 1.20.1 (2026-12-23)

Your last keyboard choice wins even if you select another layout before the previous one finishes saving.

## 1.20.0 (2026-12-23)

The desktop app follows your system language on first launch. Open the globe beside Settings to choose among 61 language and region options. The phone keyboard has a separate searchable list of 90 layouts. Switching languages keeps the current pairing and saved profiles.

## 1.19.3 (2026-12-23)

The packaged app check verifies the exact fields in both launch events. It rejects extra fields and visitor IDs on test machines.

## 1.19.2 (2026-12-23)

The packaged app test now checks that a phone can play and switch profiles after the player chooses **Not now** when asked to share controller settings.

## 1.19.1 (2026-12-23)

The controller picture keeps held buttons lit when it resizes. Settings explains how to copy the version and support address. Package, upgrade and rollback checks run from a public source checkout.

## 1.19.0 (2026-12-23)

Click the connection beside a phone’s name to see the route and ping. If controls go through a server, follow the steps for this computer and retry a direct connection without leaving the game.

## 1.18.1 (2026-12-22)

See the desktop controls, keyboard mapping, button deck and trackpad in the README and reference guide. The QR codes in the screenshots point to downloads.

## 1.18.0 (2026-12-22)

The live controller picture shows stick travel and mapped output. The keyboard profiles hold a steady direction when a thumb rocks near the edge of a diagonal. In the local browser controller, tap a stick near its center for L3 or R3, or tap and press again to hold. Wheel pedals slide up to full and down to zero. Motion loss releases steering. Remote travel now matches Gamepad, and pressing a pedal respects the vibration switch.

## 1.17.2 (2026-12-22)

When a phone opens the controller in a browser, both sticks use the full circle. Smaller pushes give finer control. Repeated short game impacts have a cooldown and vibration can stop immediately.

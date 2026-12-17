# Cactus Canyon Fix Patcher _(cactus-canyon-fix-patcher)_

Turns the official Cactus Canyon Remake installer card **1.1.7**, which you download yourself from CGC, into the fixed card **FX1** and writes it to an SD card. It checks every step with checksums. Independent tool: it contains no game software.

![Cactus Canyon Fix Patcher: the four cards to choose from](docs/banner.png)

## ⚠️ At your own risk

You use this patcher, every file it produces and every SD card it writes entirely at your own risk. The authors accept no liability for any damage to your machine, its boards (including the BeagleBone and its eMMC), SD cards, data (settings, audits, high scores) or anything else, nor for any consequence of using it. Never switch the machine off while the installer copies. You can always go back to the official software with the original CGC installer card.

## ✨ What FX1 fixes

| Fix | What you see in 1.1.7 | With FX1 |
|---|---|---|
| Shootout 2 topper light (topper only) | The leftmost topper light never comes on in Shootout 2 | The row reaches the last light |
| False "SALOON DOOR ERROR" | The error shows up although the door works | It only appears when the door really fails |
| Mine and spinner | In Saloon Fight the mine holds the ball until the spinner stops | The mine waits about a second at most |
| Topper shootout with EXTENDED rules (topper only) | The saloon kicks the ball out instead of starting the shootout | The shootout starts again, as in 1.01 |
| Unofficial mark | – | Service menu INFO shows BUILD DATE "UNOFFIC FX1" |

Everything else stays the same: rules, scores, settings, audits, high scores, graphics, sound and installer. Your settings and audits survive the update.

The app also makes the unchanged **original 1.1.7** card (the way back), a **rescue card** for an update that was cut off by a power cut, and FX1 as a rescue card.

## 🎰 Tested on a real machine

FX1 was written to a microSD card with this app on Windows and installed on a real Cactus Canyon Remake. The service menu shows SOFTWARE VERSION 1.1.7 SALOON and BUILD DATE UNOFFIC FX1, and the machine runs as usual.

![Service menu INFO on a real machine with FX1](docs/screenshots/machine-info.jpg)

## 📥 Download and install

Get the newest version from [Releases](https://github.com/druckgott/cactus-canyon-fix-patcher/releases).

| System | File | Notes |
|---|---|---|
| Windows | `cactus-canyon-fix-patcher-win64-v….zip` (installer) or `…-win64-portable-….zip` | Writes SD cards. Asks Windows for administrator permission only while it writes a card. |
| macOS | `cactus-canyon-fix-patcher-macos-arm64-v….zip` (Apple silicon) or `…-x64-….zip` (Intel) | Writes SD cards (not yet tried on a real Mac) and asks for your password while it writes a card. Unzip, open the `.dmg` and move the app to Applications. Not signed by Apple: open it with right-click → Open, or System Settings → Privacy & Security → Open Anyway. |
| Linux | `cactus-canyon-fix-patcher-linux-v….zip` (AppImage, x64) | Writes SD cards (not yet tried on a real Linux PC) and asks for your password while it writes a card; the backup card needs `dosfstools`. Needs `libfuse2`. Unzip, make the AppImage executable and start it. |

**Why so big for 36 bytes?** The app is built on Electron, which brings its own copy of the Chromium browser engine and Node.js so it runs the same on every system without installing anything else. That engine makes up nearly all of the size (Windows: about 120 MB to download, about 370 MB installed); the patcher itself is about 2 MB of it. No game software or image is included.

**Uninstall:** Windows: Settings → Apps → Cactus Canyon Fix Patcher → Uninstall; the portable version is a folder you delete. macOS: move the app to the Trash. Linux: delete the AppImage. Settings are kept in `%LOCALAPPDATA%\Cactus Canyon Fix Patcher` (Windows), `~/Library/Application Support/Cactus Canyon Fix Patcher` (macOS) or `~/.local/share/cactus-canyon-fix-patcher` (Linux); delete that folder too to remove everything.

## 🚀 Usage

1. Photograph settings and audits in the service menu, and take a settings backup (see below).
2. Download `Lyman_Sheats_1.1.7.zip` from CGC.
3. Open the app, read and accept the terms, choose the zip. The app checks it.
4. Choose FX1 (preselected) and save. The new file is checked against the checksum of the tested card.
5. Put a microSD card (4 GB or more) into the reader and write it. The app reads the whole card back and checks it. Do not open the card on the computer again afterwards.
6. Machine off, card into the BeagleBone, switch on, press nothing. "CGC OS", then "NEW VERSION TO INSTALL: 1.1.7" and a progress bar, then "INSTALL COMPLETED SUCCESSFULLY" after about 75 s. **Never switch off while the bar runs.**
7. Switch off, pull the card, switch on. Wait at least 30 s before switching on again.

Every card starts without pressing the boot button S2 on the BeagleBone. Only if the machine still does not start from the card: press S2 while switching on, with a plastic stick only, as the board is live.

Way back: install the original CGC card the same way. If an update was cut off by a power cut, use the rescue card.

**Settings backup** (not yet tried on a machine with 1.1.7): the app prepares a separate SD card (FAT32). With the machine running, put it into the BeagleBone, hold ESCAPE and the left flipper button while opening the service menu, choose DEVELOPMENT MENU → SNARF FRAM (ALPHA) → SNARF FRAM. **The same menu holds NUKE FRAM, which erases all settings, audits and high scores.** Pull the card, then choose `fram_copy.bin` in the app; it is checked and kept with date and checksum.

![Card written](docs/screenshots/done-night.jpg)

## 🔍 The exact changes

FX1 changes 36 bytes in a copy of the image, the rescue change 1 more byte. Before writing it checks every old value and stops on the first mismatch.

| Offset in the image | Old | New | Change |
|---|---|---|---|
| `0x210EBF2C` | `31` | `30` | Shootout 2 topper light |
| `0x211121DC` | `03` | `01` | Saloon door error |
| `0x21166A08` | `96` | `08` | Mine and spinner |
| `0x21180AB4` | 24 bytes `3ae4fceb…1500001a` | `0400a0e1…ca85fdeb` | Topper shootout |
| `0x21198998` | `Oct 21 2026` | `UNOFFIC FX1` | Unofficial mark |
| `0x0929A322` | `69` | `58` | Rescue change (rescue cards only) |

FX1 is tested on a real machine; all cards are tested on a test bench (BeagleBone with the real installer).

## 🔒 Your data

The app sends nothing about you, your files or your machine anywhere. Its only network access: at start, the installed app asks GitHub whether a newer release exists, so GitHub sees your IP address as with any download ([GitHub Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)). You can turn this off in Settings. Your choices (language, appearance) stay in the settings folder on your computer.

## 📖 More documentation

- [Browser interface](docs/browser-interface.md): the same app in your browser, without installing it.
- [Command line](docs/command-line.md): make a card without the interface.
- [Development](docs/development.md): build, test and release.

## ✍️ Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org) (applied for; until it is granted, Windows releases are unsigned).

- Committers and reviewers: [druckgott](https://github.com/druckgott)
- Approvers: [druckgott](https://github.com/druckgott)

Every signed file is built by GitHub Actions from this repository; each release is approved by hand before it is signed.

## ⚖️ Legal

This is an independent hobby project. It is not affiliated with, endorsed or supported by Chicago Gaming Company or any rights holder of the game or its software. Names of games and companies are used only to say which machines the tool works with. The tool contains **no game software and no installer image**: it only reads a file you supply, on your computer, and changes 36 bytes in a copy of it. Use it only with an installer image you obtained from the official source, on your own machine, and do not pass patched files or cards on. No warranty; you modify your machine at your own risk (MIT License).

The license covers only the files in this repository. It grants no rights to any game software, firmware or installer image.

## 📄 License

[MIT](LICENSE). The app contains open source packages under their own licenses (Settings → Show licenses).

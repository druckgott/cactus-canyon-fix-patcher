# Development

Needs [Node.js](https://nodejs.org/) 24 or newer.

| Command | Does |
|---|---|
| `npm ci` | installs the exact dependencies of `package-lock.json` |
| `npm run dev` | the interface with hot reload, at the address it prints (with its key) |
| `npm start` | builds and opens the browser interface, see [Browser interface](browser-interface.md) |
| `npm run desktop` | builds and starts the desktop app |
| `npm test` | runs the tests |
| `npm run typecheck` | checks the types |
| `npm run lint` | checks the code |
| `npm run build` | builds the interface, the desktop app and the license list into `dist/` |
| `npm run dist` | builds the installers for this system into `release/` |

## 📂 Layout

| Folder | Holds |
|---|---|
| `src/core/` | reading, patching and checking the card, SD cards |
| `src/server/` | the local server on `127.0.0.1` the interface talks to |
| `src/ui/` | the interface (React); texts in `src/ui/texts.ts` and `src/ui/texts/` |
| `src/cli/` | the terminal command |
| `src/desktop/` | the desktop app (Electron) |
| `src/helper/` | the Windows helper that writes and reads back the SD card |
| `scripts/` | build steps |
| `tests/` | the tests |

## 📦 Release

A tag `vX.Y.Z` starts [the release workflow](../.github/workflows/release.yml): it tests and builds the app on macOS, Windows and Linux and puts the downloads on a draft release on GitHub. Releases are never built or uploaded by hand.

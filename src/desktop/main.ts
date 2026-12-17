// The desktop app: the same server and page as `npm start`, in its own window, with the system's file dialogs.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow, dialog, screen, session, shell } from 'electron';
import { helperFile } from '../core/disks.ts';
import { setDeflate64Wasm } from '../core/patch.ts';
import { ensureRoot, paths } from '../core/paths.ts';
import { noteRunning, running } from '../server/running.ts';
import { startServer, type RunningServer } from '../server/server.ts';
import { OPEN_SETTINGS } from '../ui/menu.ts';
import { TEXTS, type Texts } from '../ui/texts.ts';
import { isOwnPage, isWebLink } from './links.ts';
import { setAppMenu } from './menu.ts';
import { appUpdates } from './update.ts';

const RELEASES = 'https://github.com/druckgott/cactus-canyon-fix-patcher/releases';
const p = paths();
let server: RunningServer | undefined;
let forget: (() => Promise<void>) | undefined;
let win: BrowserWindow | undefined;
let quitting = false;

function texts(): Texts {
  try {
    const lang = (JSON.parse(readFileSync(p.settings, 'utf8')) as { ui?: { lang?: string } }).ui?.lang;
    return lang === 'de' ? TEXTS.de : TEXTS.en;
  } catch {
    return TEXTS.en;
  }
}

function openWindow(url: string, open: string): BrowserWindow {
  // on the screen with the mouse pointer, centred, 24 pt from its edges
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const width = Math.max(900, Math.min(1280, area.width - 48));
  const height = Math.max(600, Math.min(860, area.height - 48));
  const w = new BrowserWindow({
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2),
    width,
    height,
    minWidth: 900,
    minHeight: 600,
    title: 'Cactus Canyon Fix Patcher',
    webPreferences: { preload: join(app.getAppPath(), 'dist', 'desktop', 'preload.cjs'), sandbox: false },
  });
  if (process.platform !== 'darwin') w.removeMenu();
  w.webContents.setWindowOpenHandler(({ url: to }) => {
    if (isWebLink(to)) void shell.openExternal(to);
    return { action: 'deny' };
  });
  w.webContents.on('will-navigate', (e, to) => {
    if (isOwnPage(to, url)) return;
    e.preventDefault();
    if (isWebLink(to)) void shell.openExternal(to);
  });
  w.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    app.quit();
  });
  void w.loadURL(open);
  return w;
}

async function start(): Promise<void> {
  // only copying to the clipboard; no camera, microphone, location or notifications for any page
  const allowed = (perm: string) => perm === 'clipboard-sanitized-write';
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(allowed(perm)));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => allowed(perm));
  if (process.platform === 'darwin') setAppMenu(texts().desktop.settings, () => void win?.webContents.executeJavaScript(`dispatchEvent(new Event(${JSON.stringify(OPEN_SETTINGS)}))`));
  await ensureRoot(p);
  if (await running(p.server)) {
    const t = texts().desktop;
    await dialog.showMessageBox({ type: 'info', message: t.alreadyRunning, detail: t.alreadyRunningText, buttons: [t.ok] });
    quitting = true;
    return app.quit();
  }
  setDeflate64Wasm(join(app.getAppPath(), 'dist', 'desktop', 'zlib-streams.wasm'));
  const updates = app.isPackaged ? appUpdates(RELEASES) : undefined;
  const t = () => texts().desktop;
  server = await startServer({
    paths: p,
    staticDir: join(app.getAppPath(), 'dist', 'ui'),
    licensesFile: app.isPackaged ? join(process.resourcesPath, 'THIRD_PARTY_LICENSES.txt') : join(app.getAppPath(), 'dist', 'THIRD_PARTY_LICENSES.txt'),
    helper: helperFile(app.isPackaged ? join(process.resourcesPath, 'helper') : join(app.getAppPath(), 'src', 'helper')),
    appUpdates: updates,
    dialogs: {
      open: async (title, kind) => {
        const r = await dialog.showOpenDialog(win!, {
          title,
          properties: ['openFile'],
          filters: [kind === 'fram' ? { name: 'fram_copy.bin', extensions: ['bin'] } : { name: t().cardFiles, extensions: ['zip', 'img'] }],
        });
        return r.canceled ? undefined : r.filePaths[0];
      },
      folder: async (title, start) => {
        const r = await dialog.showOpenDialog(win!, { title, defaultPath: start, properties: ['openDirectory', 'createDirectory'] });
        return r.canceled ? undefined : r.filePaths[0];
      },
    },
  });
  forget = await noteRunning(p.server, 'app', server.open);
  win = openWindow(server.url, server.open);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  app.on('window-all-closed', () => app.quit());
  // FR-24: while a card is checked or made, the app asks first; a cut-off card stays a .part file
  app.on('before-quit', (e) => {
    if (quitting) return;
    e.preventDefault();
    const t = texts().desktop;
    const ask = server?.busy()
      ? dialog.showMessageBox(win!, { type: 'warning', message: t.busy, detail: t.busyText, buttons: [t.stay, t.quit], defaultId: 0, cancelId: 0 }).then((r) => r.response === 1)
      : Promise.resolve(true);
    void ask.then(async (go) => {
      if (!go) return;
      quitting = true;
      await forget?.().catch(() => {});
      if (!server?.busy()) await server?.close();
      app.quit();
    });
  });
  app.whenReady().then(start).catch((e: unknown) => {
    console.error(e);
    quitting = true;
    app.quit();
  });
}

// FR-20: the app's only network access. Installed Windows app and Linux AppImage update themselves;
// macOS (unsigned) and the portable Windows zip link to the release page.
import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { app } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { AppUpdateView } from '../server/api.ts';
import type { AppUpdates } from '../server/server.ts';
import { isNewer } from './version.ts';

const installedWithSetup = () => existsSync(join(dirname(process.execPath), `Uninstall ${basename(process.execPath)}`));

export function appUpdates(releases: string): AppUpdates {
  const installable = process.platform === 'linux' || (process.platform === 'win32' && installedWithSetup());
  let found: AppUpdateView | undefined;
  let changed = () => {};
  if (installable) autoUpdater.autoDownload = false;
  const set = (v: Partial<AppUpdateView>) => {
    found = { ...found!, ...v };
    changed();
  };
  return {
    view: () => found,
    onChange: (fn) => (changed = fn),
    check: async () => {
      let version: string | undefined;
      if (installable) {
        const r = await autoUpdater.checkForUpdates();
        version = r?.isUpdateAvailable ? r.updateInfo.version : undefined;
      } else {
        // /latest forwards to the newest release; no API call
        const tag = (await fetch(`${releases}/latest`, { method: 'HEAD' })).url.split('/tag/')[1];
        version = tag && isNewer(tag, app.getVersion()) ? tag.replace(/^v/, '') : undefined;
      }
      if (!version) return;
      found = { version, url: `${releases}/tag/v${version}`, installable };
      changed();
    },
    install: async () => {
      const onProgress = (p: { percent: number }) => set({ percent: Math.floor(p.percent) });
      autoUpdater.on('download-progress', onProgress);
      try {
        set({ percent: 0 });
        await autoUpdater.downloadUpdate();
      } catch (e) {
        set({ percent: undefined });
        throw e;
      } finally {
        autoUpdater.off('download-progress', onProgress);
      }
      set({ percent: undefined, restarting: true });
      setTimeout(() => autoUpdater.quitAndInstall(true, true), 1000);
    },
  };
}

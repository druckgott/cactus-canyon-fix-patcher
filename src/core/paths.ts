// The data folder of the app and opening things with the computer's own programs.
import { execFile } from 'node:child_process';
import { chmod, mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const NAME = 'Cactus Canyon Fix Patcher';

function dataRoot(): string {
  if (process.platform === 'win32') return join(homedir(), 'AppData', 'Local', NAME);
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support', NAME);
  return join(homedir(), '.local', 'share', 'cactus-canyon-fix-patcher');
}

export interface Paths {
  root: string;
  server: string; // address with start key and process id of the running server
  settings: string; // choices of the interface
  backups: string; // FRAM copies (FR-18)
}

export function paths(root = dataRoot()): Paths {
  return { root, server: join(root, 'server.json'), settings: join(root, 'settings.json'), backups: join(root, 'fram-backups') };
}

// Only this user may open the folder: server.json holds the start key.
export async function ensureRoot(p: Paths): Promise<void> {
  await mkdir(p.root, { recursive: true, mode: 0o700 });
  await chmod(p.root, 0o700);
}

// shortcut: Windows folder fixed at C:\Windows, a moved Windows folder would need the system variable.
const WINDOWS = 'C:\\Windows';

// A web address in the browser or a folder in Explorer/Finder. Programs with their full path on Windows;
// rundll32 keeps the part behind #, which holds the start key.
export function openOnComputer(target: string): void {
  const web = /^https?:/.test(target);
  if (process.platform === 'win32') {
    if (web) execFile(join(WINDOWS, 'System32', 'rundll32.exe'), ['url.dll,FileProtocolHandler', target], () => {});
    else execFile(join(WINDOWS, 'explorer.exe'), [target], () => {});
  } else execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [target], () => {});
}

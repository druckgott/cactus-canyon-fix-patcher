// The system's file and folder dialogs for the browser interface (the browser gives no full path).
import { execFile, execFileSync } from 'node:child_process';
import type { Dialogs } from '../server/server.ts';

const run = (cmd: string, args: string[]) =>
  new Promise<string | undefined>((resolve) =>
    // cancelled or failed: no choice
    execFile(cmd, args, { windowsHide: true }, (e, out) => resolve(e ? undefined : out.trim() || undefined)),
  );

// shortcut: PowerShell fixed at C:\Windows (as in paths.ts), a moved Windows folder needs the system variable.
const POWERSHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const quote = (s: string) => `'${s.replace(/'/g, "''")}'`;
// a hidden topmost window as owner, so the dialog opens in front of the browser
const windows = (make: string, pick: string) =>
  run(POWERSHELL, [
    '-NoProfile',
    '-NonInteractive',
    '-STA',
    '-Command',
    `Add-Type -AssemblyName System.Windows.Forms; $o = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true }; ${make}; if ($d.ShowDialog($o) -eq 'OK') { ${pick} }`,
  ]);

const hasZenity = () => {
  try {
    execFileSync('zenity', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

export function systemDialogs(): Dialogs | undefined {
  if (process.platform === 'win32')
    return {
      open: (title, kind) =>
        windows(`$d = New-Object System.Windows.Forms.OpenFileDialog -Property @{ Title = ${quote(title)}; Filter = '${kind === 'fram' ? 'fram_copy.bin|*.bin' : 'Zip / img|*.zip;*.img'}' }`, '$d.FileName'),
      folder: (title, start) =>
        windows(`$d = New-Object System.Windows.Forms.FolderBrowserDialog -Property @{ Description = ${quote(title)}; SelectedPath = ${quote(start)}; ShowNewFolderButton = $true }`, '$d.SelectedPath'),
    };
  if (process.platform === 'darwin') {
    const as = (s: string) => `"${s.replace(/[\\"]/g, '\\$&')}"`;
    return {
      open: (title, kind) => run('osascript', ['-e', `POSIX path of (choose file with prompt ${as(title)} of type {${kind === 'fram' ? '"bin"' : '"zip", "img"'}})`]),
      folder: (title, start) => run('osascript', ['-e', `POSIX path of (choose folder with prompt ${as(title)} default location POSIX file ${as(start)})`]),
    };
  }
  // Linux: zenity if installed, otherwise the page takes a typed path
  if (!hasZenity()) return undefined;
  return {
    open: (title, kind) => run('zenity', ['--file-selection', `--title=${title}`, kind === 'fram' ? '--file-filter=fram_copy.bin | *.bin' : '--file-filter=Zip / img | *.zip *.img']),
    folder: (title, start) => run('zenity', ['--file-selection', '--directory', `--title=${title}`, `--filename=${start.replace(/\/*$/, '/')}`]),
  };
}

// SD cards: list removable disks and write a card through the helper with administrator rights (ADR 0004):
// disk-helper.ps1 with UAC on Windows, disk-helper.sh with osascript on macOS and pkexec on Linux.
import { execFile } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Paths } from './paths.ts';
import type { Disk, DiskErrorCode } from './targets.ts';

interface RawDisk {
  Number: number;
  FriendlyName: string;
  BusType: string;
  Size: number;
  IsSystem: boolean;
  IsBoot: boolean;
  IsReadOnly: boolean;
  Letters?: string[] | string | null;
  Model?: string | null; // Win32_DiskDrive: a card reader names the card here ("SDHC Card")
  MediaType?: string | null;
}

export class DiskError extends Error {
  code: DiskErrorCode;
  detail: string;
  constructor(code: DiskErrorCode, detail = '') {
    super(detail || code);
    this.code = code;
    this.detail = detail;
  }
}

// shortcut: PowerShell fixed at C:\Windows (as in paths.ts), a moved Windows folder needs the system variable.
const POWERSHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
// An SD card: in a built-in slot (bus SD/MMC) or in a card reader, which Windows reports as removable media
// with the card type as model, e.g. "SDHC Card" [measured]. USB sticks and disks are left out. The helper uses the same rule.
const isSdCard = (d: RawDisk) =>
  ['SD', 'MMC'].includes(d.BusType) || (d.MediaType === 'Removable Media' && /\b(micro ?)?(sd|sdhc|sdxc|mmc)\b|card/i.test(d.Model ?? ''));

const ps = (script: string) =>
  new Promise<string>((resolve, reject) =>
    execFile(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { windowsHide: true, maxBuffer: 1 << 20 }, (e, out, err) =>
      e ? reject(new Error(err.trim() || e.message)) : resolve(out),
    ),
  );

// Only SD cards, never system or boot disks, and only those the image fits on (FR-8, FR-9).
export function sdCards(raw: RawDisk[], minSize: number): Disk[] {
  return raw
    .filter((d) => isSdCard(d) && !d.IsSystem && !d.IsBoot && d.Size >= minSize)
    .map((d) => ({
      number: d.Number,
      model: d.Model || d.FriendlyName,
      size: d.Size,
      letters: ([] as string[]).concat(d.Letters ?? []).filter(Boolean),
      readOnly: d.IsReadOnly,
    }));
}

// What lsblk (Linux) or diskutil (macOS) report about a whole disk, reduced to what the rule needs.
export interface UnixDisk {
  device: string;
  bus: string; // "usb", "mmc" (built-in slot on Linux) or "Secure Digital" (built-in slot on a Mac)
  removable: boolean;
  model: string;
  size: number;
  readOnly: boolean;
  mounts: string[];
  system: boolean; // holds the running system
}

// Card readers on macOS and Linux name the reader, not the card ("STORAGE DEVICE", "SD Card Reader") [guess, not
// measured]; disk-helper.sh uses the same rule.
const SD_MODEL = /(^|[^a-z])(micro ?)?(sd|sdhc|sdxc|mmc)([^a-z]|$)|card|reader|storage device/i;
export const unixSdCards = (raw: UnixDisk[], minSize: number): Disk[] =>
  raw
    .filter((d) => (['mmc', 'Secure Digital'].includes(d.bus) || (d.removable && d.bus.toLowerCase() === 'usb' && SD_MODEL.test(d.model))) && !d.system && d.size >= minSize)
    .map((d, i) => ({ number: i, device: d.device, model: d.model, size: d.size, letters: d.mounts, readOnly: d.readOnly }));

const run = (cmd: string, args: string[], input?: string) =>
  new Promise<string>((resolve, reject) => {
    const child = execFile(cmd, args, { maxBuffer: 1 << 22 }, (e, out, err) => (e ? reject(Object.assign(new Error(err.trim() || e.message), { code: e.code })) : resolve(out)));
    if (input !== undefined) child.stdin?.end(input);
  });
const plist = async (args: string[]) => JSON.parse(await run('plutil', ['-convert', 'json', '-o', '-', '-'], await run('diskutil', [...args, '-plist']))) as Record<string, unknown>;
const SYSTEM_MOUNTS = ['/', '/boot', '/boot/efi', '/home', '/usr', '/var', '[SWAP]'];

interface Lsblk {
  name: string;
  size: number | string;
  rm: boolean | string | number;
  ro: boolean | string | number;
  tran?: string | null;
  model?: string | null;
  mountpoint?: string | null;
  type: string;
  children?: Lsblk[];
}
const yes = (v: unknown) => v === true || v === 1 || v === '1';

// lsblk -J as old (strings) and new (numbers, booleans) versions print it.
export function fromLsblk(json: string): UnixDisk[] {
  const all = (d: Lsblk): Lsblk[] => [d, ...(d.children ?? []).flatMap(all)];
  return ((JSON.parse(json) as { blockdevices?: Lsblk[] }).blockdevices ?? [])
    .filter((d) => d.type === 'disk')
    .map((d) => {
      const mounts = all(d).flatMap((x) => (x.mountpoint ? [x.mountpoint] : []));
      return {
        device: `/dev/${d.name}`,
        bus: d.name.startsWith('mmcblk') ? 'mmc' : (d.tran ?? ''),
        removable: yes(d.rm),
        model: (d.model ?? '').trim(),
        size: Number(d.size),
        readOnly: yes(d.ro),
        mounts: mounts.filter((m) => m !== '[SWAP]'),
        system: mounts.some((m) => SYSTEM_MOUNTS.includes(m)),
      };
    });
}

async function unixDisks(): Promise<UnixDisk[]> {
  if (process.platform === 'linux') return fromLsblk(await run('lsblk', ['-J', '-b', '-o', 'NAME,SIZE,RM,RO,TRAN,MODEL,MOUNTPOINT,TYPE']));
  const list = await plist(['list', 'external', 'physical']);
  const root = (await plist(['info', '/'])).ParentWholeDisk;
  const parts = (list.AllDisksAndPartitions ?? []) as { DeviceIdentifier: string; Partitions?: { MountPoint?: string }[] }[];
  return Promise.all(
    ((list.WholeDisks ?? []) as string[]).map(async (id) => {
      const i = await plist(['info', `/dev/${id}`]);
      return {
        device: `/dev/${id}`,
        bus: String(i.BusProtocol ?? ''),
        removable: i.RemovableMedia === true && i.Internal === false,
        model: String(i.MediaName ?? '').trim(),
        size: Number(i.TotalSize ?? 0),
        readOnly: i.WritableMedia === false,
        mounts: (parts.find((p) => p.DeviceIdentifier === id)?.Partitions ?? []).flatMap((p) => (p.MountPoint ? [p.MountPoint] : [])),
        system: id === root,
      };
    }),
  );
}

export async function listDisks(minSize: number): Promise<Disk[]> {
  if (process.platform === 'darwin' || process.platform === 'linux') return unixSdCards(await unixDisks(), minSize);
  if (process.platform !== 'win32') throw new DiskError('unsupported', process.platform);
  const out = await ps(
    'Get-Disk | ForEach-Object { $n = $_.Number; $w = Get-CimInstance Win32_DiskDrive -Filter "Index=$n"; ' +
      '[pscustomobject]@{ Number = $n; FriendlyName = $_.FriendlyName; BusType = "$($_.BusType)"; Size = $_.Size; ' +
      'IsSystem = $_.IsSystem; IsBoot = $_.IsBoot; IsReadOnly = $_.IsReadOnly; Model = $w.Model; MediaType = $w.MediaType; ' +
      'Letters = @(Get-Partition -DiskNumber $n -ErrorAction SilentlyContinue | Where-Object DriveLetter | ForEach-Object { "$($_.DriveLetter):" }) } } | ConvertTo-Json -Compress',
  );
  return sdCards(([] as RawDisk[]).concat(JSON.parse(out.trim() || '[]')), minSize);
}

export interface WriteJob {
  disk: Disk;
  image: string;
  sha1: string;
}

// Minimum size of a backup card: one FAT32 partition for a file of 8 KB (FR-18).
export const BACKUP_MIN_SIZE = 64 * 1024 * 1024;

export type OnDiskProgress = (phase: 'write' | 'verify', done: number, total: number) => void;

// One line of the helper's progress file.
export function readLog(text: string): {
  progress?: [phase: 'write' | 'verify', done: number, total: number];
  ok?: string;
  ejected?: boolean;
  error?: DiskError;
} {
  const r: ReturnType<typeof readLog> = {};
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const [word, a, ...rest] = line.replace(/^\uFEFF/, '').split(' ');
    if ((word === 'write' || word === 'verify') && a) r.progress = [word, Number(a), Number(rest[0])];
    else if (word === 'ok' && a) r.ok = a;
    else if (word === 'eject' && a) r.ejected = a === 'ok' && !rest.length;
    else if (word === 'error' && a) r.error = new DiskError(a as DiskErrorCode, rest.join(' '));
  }
  return r;
}

export interface Written {
  sha1: string; // read back from the card
  ejected: boolean; // the helper ejected the card after checking it (FR-12)
}

interface HelperJob {
  disk: Disk;
  image?: string;
  sha1?: string; // missing: make a backup card
}

// The helper for this system, next to the app: disk-helper.ps1 on Windows, disk-helper.sh elsewhere.
export const helperFile = (dir: string) => join(dir, process.platform === 'win32' ? 'disk-helper.ps1' : 'disk-helper.sh');

// AppleScript string literal
const as = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;

// Starts the helper as administrator and follows its progress file until it has finished.
async function runHelper(paths: Paths, helper: string, job: HelperJob, onProgress?: OnDiskProgress) {
  const log = join(paths.root, 'disk-job.log');
  await rm(log, { force: true });
  await writeFile(log, ''); // owned by the user, the helper only appends
  const poll = setInterval(async () => {
    const p = readLog(await readFile(log, 'utf8').catch(() => '')).progress;
    if (p) onProgress?.(...p);
  }, 500);
  const jobFile = join(paths.root, 'disk-job.json');
  try {
    if (process.platform === 'win32') {
      await writeFile(jobFile, JSON.stringify({ disk: job.disk.number, size: job.disk.size, model: job.disk.model, ...(job.sha1 ? { image: job.image, sha1: job.sha1 } : { mode: 'backup' }) }));
      const quote = (s: string) => `'${s.replace(/'/g, "''")}'`;
      const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', helper, '-Job', jobFile, '-Log', log].map((a) => quote(`"${a}"`)).join(',');
      await ps(`Start-Process -FilePath ${quote(POWERSHELL)} -ArgumentList ${args} -Verb RunAs -WindowStyle Hidden -Wait`).catch((e: Error) => {
        throw new DiskError(/cancel|abgebrochen/i.test(e.message) ? 'cancelled' : 'io', e.message);
      });
    } else if (process.platform === 'darwin' || process.platform === 'linux') {
      // the script goes along as an argument: a file could be swapped before it runs as root, and root cannot read into a mounted AppImage
      const script = (await readFile(helper, 'utf8')).replace(/\r/g, ''); // bash breaks on CRLF from a Windows checkout
      const args = [job.disk.device ?? '', String(job.disk.size), job.disk.model, job.image ?? '-', job.sha1 ?? 'backup', log];
      if (process.platform === 'linux')
        await run('pkexec', ['/bin/bash', '-c', script, 'ccfp', ...args]).catch((e: Error & { code?: unknown }) => {
          throw new DiskError(e.code === 126 || e.code === 127 ? 'cancelled' : 'io', e.message);
        });
      else
        await run('osascript', ['-e', `do shell script "/bin/bash -c " & quoted form of ${as(script)} & " ccfp" & ${args.map((a) => `" " & quoted form of ${as(a)}`).join(' & ')} with administrator privileges`]).catch((e: Error) => {
          throw new DiskError(/-128|cancel/i.test(e.message) ? 'cancelled' : 'io', e.message);
        });
    } else throw new DiskError('unsupported', process.platform);
  } finally {
    clearInterval(poll);
    await rm(jobFile, { force: true });
  }
  const r = readLog(await readFile(log, 'utf8').catch(() => ''));
  if (r.error) throw r.error;
  return r;
}

export async function writeCard(paths: Paths, helper: string, job: WriteJob, onProgress: OnDiskProgress): Promise<Written> {
  const r = await runHelper(paths, helper, job, onProgress);
  if (r.ok !== job.sha1) throw new DiskError('mismatch', r.ok ?? 'no result');
  return { sha1: r.ok, ejected: !!r.ejected };
}

// An empty FAT32 card for the settings backup (FR-18), checked by the helper like a card to write.
export async function makeBackupCard(paths: Paths, helper: string, disk: Disk): Promise<void> {
  const r = await runHelper(paths, helper, { disk });
  if (r.ok !== 'backup') throw new DiskError('io', r.ok ?? 'no result');
}

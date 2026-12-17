// FRAM copy from the machine (fram_copy.bin): check it and keep it in the backup folder, never overwritten (FR-18).
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import type { Paths } from './paths.ts';
import type { FramBackup, FramErrorCode } from './targets.ts';

export const FRAM_SIZE = 8192;

export class FramError extends Error {
  code: FramErrorCode;
  detail?: string;
  constructor(code: FramErrorCode, detail?: string) {
    super(detail ?? code);
    this.code = code;
    if (detail !== undefined) this.detail = detail;
  }
}

// Settings 0xC00–0xD7F, their CRC-32 at 0x1500 (little endian): zlib polynomial, start 0xFFFFFFFF, no final XOR [measured on a real copy].
export const settingsOk = (b: Buffer) => b.length === FRAM_SIZE && ((~crc32(b.subarray(0xc00, 0xd80))) >>> 0) === b.readUInt32LE(0x1500);

export async function keepFram(paths: Paths, file: string, now = new Date()): Promise<FramBackup> {
  const size = await stat(file).then(
    (s) => (s.isFile() ? s.size : -1),
    () => {
      throw new FramError('framMissing', file);
    },
  );
  if (size !== FRAM_SIZE) throw new FramError('framSize', String(size));
  const b = await readFile(file);
  if (b.length !== FRAM_SIZE) throw new FramError('framSize', String(b.length));
  const sha1 = createHash('sha1').update(b).digest('hex');
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}_${p(now.getHours())}${p(now.getMinutes())}`;
  await mkdir(paths.backups, { recursive: true });
  const path = join(paths.backups, `fram_${stamp}_${sha1.slice(0, 8)}.bin`);
  // same minute and same content: the copy is there already
  await writeFile(path, b, { flag: 'wx' }).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'EEXIST') throw e;
  });
  return { path, sha1, settingsOk: settingsOk(b) };
}

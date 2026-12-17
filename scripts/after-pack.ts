// electron-builder "afterPack": gives the macOS executable its own UUID. All Electron apps ship the same one, and macOS
// keys some permissions (local network, for example) by it, so a permission given to another Electron app would count here.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const LC_UUID = 0x1b;

// Writes a UUID derived from seed into every LC_UUID of a Mach-O file (thin 64-bit or universal); returns how many.
export function setUuid(file: Buffer, seed: string): number {
  const uuid = createHash('sha256').update(seed).digest().subarray(0, 16);
  uuid[6] = (uuid[6]! & 0x0f) | 0x50; // name-based UUID (version 5 layout)
  uuid[8] = (uuid[8]! & 0x3f) | 0x80;
  const thin = (at: number) => {
    if (file.readUInt32LE(at) !== 0xfeedfacf) throw new Error('Not a 64-bit Mach-O file.');
    let n = 0;
    for (let i = 0, cmd = at + 32; i < file.readUInt32LE(at + 16); i++, cmd += file.readUInt32LE(cmd + 4)) {
      if (file.readUInt32LE(cmd) === LC_UUID) n += uuid.copy(file, cmd + 8) && 1;
    }
    return n;
  };
  if (file.readUInt32BE(0) !== 0xcafebabe) return thin(0);
  let n = 0;
  for (let i = 0; i < file.readUInt32BE(4); i++) n += thin(file.readUInt32BE(8 + i * 20 + 8));
  return n;
}

export default async function afterPack(c: { electronPlatformName: string; appOutDir: string; arch: number; packager: { appInfo: { productFilename: string; id: string } } }): Promise<void> {
  if (c.electronPlatformName !== 'darwin') return;
  const name = c.packager.appInfo.productFilename;
  const exe = join(c.appOutDir, `${name}.app`, 'Contents', 'MacOS', name);
  const file = await readFile(exe);
  if (!setUuid(file, `${c.packager.appInfo.id}-${c.arch}`)) throw new Error(`No UUID in ${exe}.`);
  await writeFile(exe, file);
}

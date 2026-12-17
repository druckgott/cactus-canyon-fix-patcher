import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { FRAM_SIZE, keepFram, settingsOk } from '../src/core/fram.ts';
import { paths } from '../src/core/paths.ts';

// A synthetic copy with the settings checksum as the machine writes it.
const copy = () => {
  const b = randomBytes(FRAM_SIZE);
  b.writeUInt32LE((~crc32(b.subarray(0xc00, 0xd80))) >>> 0, 0x1500);
  return b;
};

describe('fram', () => {
  it('checks the settings checksum', () => {
    const b = copy();
    expect(settingsOk(b)).toBe(true);
    b[0xc10]! ^= 1;
    expect(settingsOk(b)).toBe(false);
    expect(settingsOk(b.subarray(0, 4096))).toBe(false);
  });

  it('keeps a copy with date and SHA1 in its name, never overwriting another', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ccfp-fram-'));
    const p = paths(dir);
    const good = copy();
    const bad = Buffer.from(good);
    bad[0xd00]! ^= 0xff;
    await writeFile(join(dir, 'good.bin'), good);
    await writeFile(join(dir, 'bad.bin'), bad);
    const at = new Date(2026, 11, 17, 15, 4);
    const a = await keepFram(p, join(dir, 'good.bin'), at);
    expect(a.sha1).toBe(createHash('sha1').update(good).digest('hex'));
    expect(a.settingsOk).toBe(true);
    expect(a.path).toBe(join(p.backups, `fram_2026-12-17_1504_${a.sha1.slice(0, 8)}.bin`));
    expect(await readFile(a.path)).toEqual(good);
    // same content again: no second file; other content in the same minute: its own file
    expect((await keepFram(p, join(dir, 'good.bin'), at)).path).toBe(a.path);
    const c = await keepFram(p, join(dir, 'bad.bin'), at);
    expect(c.settingsOk).toBe(false);
    expect(await readdir(p.backups)).toHaveLength(2);
    expect(await readFile(a.path)).toEqual(good);
  });

  it('refuses a missing file and the wrong size', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ccfp-fram-'));
    await writeFile(join(dir, 'short.bin'), randomBytes(FRAM_SIZE - 1));
    await expect(keepFram(paths(dir), join(dir, 'none.bin'))).rejects.toMatchObject({ code: 'framMissing' });
    await expect(keepFram(paths(dir), join(dir, 'short.bin'))).rejects.toMatchObject({ code: 'framSize', detail: String(FRAM_SIZE - 1) });
    await expect(keepFram(paths(dir), dir)).rejects.toMatchObject({ code: 'framSize' });
  });
});

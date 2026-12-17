import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { checkInput, makeCard, PatchError } from '../src/core/patch.ts';
import { CARDS, changedBytes, FX1_PATCH, TARGET_IDS, type CardSet, type Change } from '../src/core/targets.ts';

// A small synthetic image with the same kind of changes as the real card (the real one is 2 GB).
const SIZE = 9 * 1024 * 1024 + 123; // more than two 4 MiB blocks, so changes can sit across a block border
const sha1 = (b: Buffer) => createHash('sha1').update(b).digest('hex');
const apply = (img: Buffer, changes: Change[]) => {
  const out = Buffer.from(img);
  for (const c of changes) Buffer.from(c.new, 'hex').copy(out, c.offset);
  return out;
};

const patch: Change[] = [
  { offset: 100, old: '31', new: '30', fix: 'B1' },
  { offset: 4 * 1024 * 1024 - 5, old: '3ae4fceb0400a0e1191800eb', new: '0400a0e11a1800eb38e4fceb', fix: 'T6' }, // across a block border
  { offset: SIZE - 11, old: '4f63742032312032303236', new: '554e4f4646494320465831', fix: 'FX1' },
];
const rescue: Change = { offset: 5000, old: '69', new: '58', fix: 'rescue' };

const original = randomBytes(SIZE);
for (const c of [...patch, rescue]) Buffer.from(c.old, 'hex').copy(original, c.offset);
const target = (changes: Change[], file: string) => ({ sha1: sha1(apply(original, changes)), changes, file, tested: true });
const cards: CardSet = {
  size: SIZE,
  sha1: sha1(original),
  zipEntry: 'Lyman_Sheats_1.1.7.img',
  crc32: crc32(original) >>> 0,
  targets: {
    fx1: target(patch, 'fx1.img'),
    original: target([], 'orig.img'),
    rescue: target([rescue], 'rescue.img'),
    'fx1-rescue': target([rescue, ...patch], 'both.img'),
  },
};

// A zip with one deflated entry, as CGC ships it.
function zip(name: string, data: Buffer, crc = crc32(data) >>> 0): Buffer {
  const packed = deflateRawSync(data);
  const n = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(packed.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(n.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(packed.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(n.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + n.length, 12);
  end.writeUInt32LE(30 + n.length + packed.length, 16);
  return Buffer.concat([local, n, packed, central, n, end]);
}

let dir = '';
let img = '';
let zipFile = '';
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ccfp-'));
  img = join(dir, 'in.img');
  zipFile = join(dir, 'in.zip');
  await writeFile(img, original);
  await writeFile(zipFile, zip(cards.zipEntry, original));
});

const code = (p: Promise<unknown>) =>
  p.then(
    () => 'ok',
    (e: unknown) => (e instanceof PatchError ? e.code : String(e)),
  );

describe('card data', () => {
  it('FX1 changes 36 bytes, the rescue card 1 more', () => {
    expect(changedBytes(CARDS.targets.fx1.changes)).toBe(36);
    expect(changedBytes(CARDS.targets['fx1-rescue'].changes)).toBe(37);
    expect(changedBytes(CARDS.targets.rescue.changes)).toBe(1);
    for (const c of FX1_PATCH) expect(c.old.length).toBe(c.new.length);
  });
});

describe('makeCard', () => {
  it.each(TARGET_IDS)('writes %s from the .img and from the zip, input unchanged', async (id) => {
    for (const input of [img, zipFile]) {
      const out = join(dir, `${id}-${input === img ? 'img' : 'zip'}.img`);
      const before = sha1(await readFile(input));
      const r = await makeCard(input, out, id, () => {}, cards);
      expect(r.sha1).toBe(cards.targets[id].sha1);
      expect(sha1(await readFile(out))).toBe(cards.targets[id].sha1);
      expect(sha1(await readFile(input))).toBe(before);
    }
  });

  it('never overwrites an existing file', async () => {
    const out = join(dir, 'exists.img');
    await writeFile(out, 'mine');
    expect(await code(makeCard(img, out, 'fx1', () => {}, cards))).toBe('outputExists');
    expect(await readFile(out, 'utf8')).toBe('mine');
  });

  it('turns down a card it made itself, and writes nothing', async () => {
    const out = join(dir, 'again.img');
    expect(await code(makeCard(join(dir, 'fx1-img.img'), out, 'fx1', () => {}, cards))).toBe('alreadyTarget');
    expect(existsSync(out)).toBe(false);
    expect(existsSync(`${out}.part`)).toBe(false);
  });

  it('checks the input while writing: a changed image leaves nothing behind', async () => {
    const flipped = Buffer.from(original);
    flipped[54321]! ^= 1;
    const input = join(dir, 'changed.img');
    await writeFile(input, flipped);
    const out = join(dir, 'changed-out.img');
    expect(await code(makeCard(input, out, 'fx1', () => {}, cards))).toBe('wrongImage');
    expect(existsSync(out)).toBe(false);
    expect(existsSync(`${out}.part`)).toBe(false);
  });

  it('reads the input only once before the read-back', async () => {
    const phases = new Set<string>();
    await makeCard(img, join(dir, 'phases.img'), 'fx1', (p) => phases.add(p), cards);
    expect([...phases]).toEqual(['write', 'verify']);
  });

  it('removes the new file when the result is wrong', async () => {
    const wrong: CardSet = { ...cards, targets: { ...cards.targets, fx1: { ...cards.targets.fx1, sha1: '0'.repeat(40) } } };
    const out = join(dir, 'mismatch.img');
    expect(await code(makeCard(img, out, 'fx1', () => {}, wrong))).toBe('resultMismatch');
    expect(existsSync(out)).toBe(false);
    expect(existsSync(`${out}.part`)).toBe(false);
  });

  it('checks the old bytes of each change', async () => {
    const odd: CardSet = { ...cards, targets: { ...cards.targets, fx1: { ...cards.targets.fx1, changes: [{ offset: 7, old: 'ff', new: '00', fix: 'B1' }] } } };
    if (original[7] === 0xff) return; // one in 256 random images
    const out = join(dir, 'oldbytes.img');
    expect(await code(makeCard(img, out, 'fx1', () => {}, odd))).toBe('oldBytes');
    expect(existsSync(out)).toBe(false);
    expect(existsSync(`${out}.part`)).toBe(false);
  });
});

describe('checkInput', () => {
  it('reports progress up to the full size', async () => {
    let last = 0;
    await checkInput(img, (_p, done) => (last = done), cards);
    expect(last).toBe(SIZE);
  });

  it('turns down wrong inputs', async () => {
    const write = async (name: string, data: Buffer) => {
      const f = join(dir, name);
      await writeFile(f, data);
      return f;
    };
    const flipped = Buffer.from(original);
    flipped[12345]! ^= 1;
    expect(await code(checkInput(join(dir, 'missing.img'), () => {}, cards))).toBe('notFound');
    expect(await code(checkInput(await write('short.img', original.subarray(1)), () => {}, cards))).toBe('wrongSize');
    expect(await code(checkInput(await write('flipped.img', flipped), () => {}, cards))).toBe('wrongImage');
    expect(await code(checkInput(await write('name.zip', zip('other.img', original)), () => {}, cards))).toBe('wrongZip');
    expect(await code(checkInput(await write('crc.zip', zip(cards.zipEntry, flipped, cards.crc32)), () => {}, cards))).toMatch(/wrongCrc|unreadable/);
    expect(await code(checkInput(await write('broken.zip', zip(cards.zipEntry, original).subarray(0, 4000)), () => {}, cards))).toBe('wrongZip');
  });
});

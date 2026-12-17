import { describe, expect, it } from 'vitest';
import { setUuid } from '../scripts/after-pack.ts';

// a minimal 64-bit Mach-O: header, one LC_SEGMENT_64 stand-in, one LC_UUID
function machO(uuid: number): Buffer {
  const b = Buffer.alloc(32 + 16 + 24);
  b.writeUInt32LE(0xfeedfacf, 0);
  b.writeUInt32LE(2, 16);
  b.writeUInt32LE(0x19, 32);
  b.writeUInt32LE(16, 36);
  b.writeUInt32LE(0x1b, 48);
  b.writeUInt32LE(24, 52);
  b.fill(uuid, 56, 72);
  return b;
}

describe('after-pack', () => {
  it('gives the executable its own UUID, the same for the same app', () => {
    const a = machO(0xee);
    expect(setUuid(a, 'io.github.druckgott.x-1')).toBe(1);
    const uuid = a.subarray(56, 72);
    expect(uuid.every((x) => x === 0xee)).toBe(false);
    expect(uuid[6]! >> 4).toBe(5);
    expect(a.subarray(32, 48)).toEqual(machO(0xee).subarray(32, 48)); // other commands untouched
    const again = machO(0xee);
    setUuid(again, 'io.github.druckgott.x-1');
    expect(again).toEqual(a);
    const other = machO(0xee);
    setUuid(other, 'io.github.druckgott.x-3');
    expect(other.subarray(56, 72)).not.toEqual(uuid);
  });
  it('handles a universal file and refuses anything else', () => {
    const slice = machO(0);
    const fat = Buffer.alloc(64 + slice.length);
    fat.writeUInt32BE(0xcafebabe, 0);
    fat.writeUInt32BE(1, 4);
    fat.writeUInt32BE(64, 16);
    slice.copy(fat, 64);
    expect(setUuid(fat, 's')).toBe(1);
    expect(() => setUuid(Buffer.alloc(64), 's')).toThrow('Mach-O');
  });
});

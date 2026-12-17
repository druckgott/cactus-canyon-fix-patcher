import { describe, expect, it } from 'vitest';
import { fromLsblk, readLog, sdCards, unixSdCards, type UnixDisk } from '../src/core/disks.ts';

const disk = (o: object) => ({ Number: 2, FriendlyName: 'Generic STORAGE DEVICE', BusType: 'USB', Size: 32e9, IsSystem: false, IsBoot: false, IsReadOnly: false, Letters: 'J:', Model: 'SDHC Card', MediaType: 'Removable Media', ...o });

describe('disks', () => {
  it('offers only SD cards that are neither system nor boot and big enough', () => {
    const raw = [
      disk({ Number: 0, BusType: 'SATA', Model: 'KINGSTON SKC600512G', MediaType: 'Fixed hard disk media' }),
      disk({ Number: 1, Model: 'SanDisk Cruzer Blade USB Device' }), // USB stick
      disk({ Number: 7, Model: 'WD Elements 25A2 USB Device', MediaType: 'External hard disk media' }),
      disk({ Number: 3, IsSystem: true }),
      disk({ Number: 4, IsBoot: true }),
      disk({ Number: 5, Size: 1e9 }),
      disk({ Number: 6, BusType: 'SD', Model: null, MediaType: null, FriendlyName: 'SD Card Slot', Letters: ['K:', 'L:'] }),
      disk({ Letters: null }),
    ];
    expect(sdCards(raw, 2_181_038_592)).toEqual([
      { number: 6, model: 'SD Card Slot', size: 32e9, letters: ['K:', 'L:'], readOnly: false },
      { number: 2, model: 'SDHC Card', size: 32e9, letters: [], readOnly: false },
    ]);
  });

  it('reads the progress file of the helper', () => {
    expect(readLog('﻿write 64 128\r\nwrite 128 128\r\nverify 64 128\r\n').progress).toEqual(['verify', 64, 128]);
    expect(readLog('write 1 2\nok abc\n')).toMatchObject({ ok: 'abc' });
    expect(readLog('ok abc\r\neject ok\r\n')).toMatchObject({ ok: 'abc', ejected: true });
    expect(readLog('ok abc\neject Access is denied.\n').ejected).toBe(false);
    const e = readLog('write 1 2\nerror io read stopped at 5\n').error;
    expect(e?.code).toBe('io');
    expect(e?.detail).toBe('read stopped at 5');
  });
});

describe('disks on macOS and Linux', () => {
  // lsblk -J -b as util-linux 2.34 prints it (strings) and as newer versions do (numbers, booleans)
  const lsblk = JSON.stringify({
    blockdevices: [
      { name: 'sda', size: 512110190592, rm: false, ro: false, tran: 'sata', model: 'KINGSTON SKC600512G', mountpoint: null, type: 'disk', children: [{ name: 'sda1', size: 512e9, rm: false, ro: false, tran: null, model: null, mountpoint: '/', type: 'part' }] },
      { name: 'sdb', size: '31914983424', rm: '1', ro: '0', tran: 'usb', model: 'STORAGE DEVICE  ', mountpoint: null, type: 'disk', children: [{ name: 'sdb1', size: '1000', rm: '1', ro: '0', tran: null, model: null, mountpoint: '/media/u/BOOT', type: 'part' }] },
      { name: 'sdc', size: 16e9, rm: true, ro: false, tran: 'usb', model: 'Cruzer Blade', mountpoint: null, type: 'disk' },
      { name: 'mmcblk0', size: 8e9, rm: false, ro: true, tran: null, model: null, mountpoint: null, type: 'disk' },
      { name: 'loop0', size: 8e9, rm: false, ro: false, tran: null, model: null, mountpoint: '/snap/x', type: 'loop' },
    ],
  });

  it('reads lsblk and offers only SD cards in a reader or slot, never the system disk or a stick', () => {
    const raw = fromLsblk(lsblk);
    expect(raw.map((d) => d.device)).toEqual(['/dev/sda', '/dev/sdb', '/dev/sdc', '/dev/mmcblk0']);
    expect(raw[0]).toMatchObject({ system: true });
    expect(raw[1]).toMatchObject({ bus: 'usb', removable: true, model: 'STORAGE DEVICE', size: 31914983424, mounts: ['/media/u/BOOT'], system: false });
    const cards = unixSdCards(raw, 2_181_038_592);
    expect(cards.map((d) => [d.device, d.readOnly])).toEqual([
      ['/dev/sdb', false],
      ['/dev/mmcblk0', true],
    ]);
    expect(cards[0]).toMatchObject({ number: 0, model: 'STORAGE DEVICE', letters: ['/media/u/BOOT'] });
  });

  it('takes the built-in SD slot of a Mac and leaves internal or unnamed disks out', () => {
    const mac = (o: Partial<UnixDisk>): UnixDisk => ({ device: '/dev/disk4', bus: 'USB', removable: true, model: 'SD Card Reader', size: 32e9, readOnly: false, mounts: [], system: false, ...o });
    const cards = unixSdCards([mac({}), mac({ device: '/dev/disk5', bus: 'Secure Digital', removable: false, model: 'APPLE SD Card' }), mac({ device: '/dev/disk6', model: 'Extreme SSD' }), mac({ device: '/dev/disk7', removable: false }), mac({ device: '/dev/disk8', system: true })], 1e9);
    expect(cards.map((d) => d.device)).toEqual(['/dev/disk4', '/dev/disk5']);
  });
});

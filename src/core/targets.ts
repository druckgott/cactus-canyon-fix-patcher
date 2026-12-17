// The only place of the card data: input, the 36-byte FX1 patch, the rescue byte and the four target cards.

export type Phase = 'check' | 'write' | 'verify';
export type PatchErrorCode =
  | 'notFound'
  | 'unreadable'
  | 'wrongSize'
  | 'wrongZip'
  | 'wrongCrc'
  | 'wrongImage'
  | 'alreadyTarget'
  | 'oldBytes'
  | 'outputExists'
  | 'noSpace'
  | 'resultMismatch';
// SD cards (disks.ts); here so the page can use them without Node
export type FramErrorCode = 'framMissing' | 'framSize';
export interface FramBackup {
  path: string; // where the copy is kept
  sha1: string;
  settingsOk: boolean; // the checksum the machine keeps over its settings matches
}
export type DiskErrorCode = 'notRemovable' | 'diskChanged' | 'readOnly' | 'tooSmall' | 'io' | 'mismatch' | 'cancelled' | 'unsupported';
export interface Disk {
  number: number;
  device?: string; // macOS and Linux: the whole disk, e.g. /dev/disk4 or /dev/sdb
  model: string;
  size: number;
  letters: string[]; // drive letters ("J:") or, on macOS and Linux, mount points
  readOnly: boolean;
}

export type FixId = 'B1' | 'K1' | 'R1' | 'T6' | 'FX1' | 'rescue';
export type TargetId = 'fx1' | 'original' | 'rescue' | 'fx1-rescue';

export interface Change {
  offset: number; // from byte 0 of the card image
  old: string; // hex
  new: string; // hex
  fix: FixId;
}

export interface Target {
  sha1: string;
  changes: Change[];
  file: string; // suggested output name
  tested: boolean; // ran on the test bench as it is
}

export interface CardSet {
  size: number;
  sha1: string; // the official image
  zipEntry: string;
  crc32: number;
  targets: Record<TargetId, Target>;
}

export const FX1_PATCH: Change[] = [
  { offset: 0x210ebf2c, old: '31', new: '30', fix: 'B1' },
  { offset: 0x211121dc, old: '03', new: '01', fix: 'K1' },
  { offset: 0x21166a08, old: '96', new: '08', fix: 'R1' },
  { offset: 0x21180ab4, old: '3ae4fceb0400a0e1191800eb37e4fceb000050e31500001a', new: '0400a0e11a1800eb38e4fceb000050e31600001aca85fdeb', fix: 'T6' },
  { offset: 0x21198998, old: '4f63742032312032303236', new: '554e4f4646494320465831', fix: 'FX1' },
];

export const RESCUE_BYTE: Change = { offset: 0x929a322, old: '69', new: '58', fix: 'rescue' };

export const TARGET_IDS: TargetId[] = ['fx1', 'original', 'rescue', 'fx1-rescue'];

export const CARDS: CardSet = {
  size: 2_181_038_592,
  sha1: 'af33522350824b39d8f78d76f95b16d86056c88d',
  zipEntry: 'Lyman_Sheats_1.1.7.img',
  crc32: 0xc75774ac,
  targets: {
    fx1: { sha1: '3c10ae5262b759f28a724a3949db65732b40b572', changes: FX1_PATCH, file: 'Lyman_Sheats_1.1.7_FX1.img', tested: true },
    original: { sha1: 'af33522350824b39d8f78d76f95b16d86056c88d', changes: [], file: 'Lyman_Sheats_1.1.7_Original.img', tested: true },
    rescue: { sha1: '893cc414e660415cc9b499b0c6656b2b9f01fd47', changes: [RESCUE_BYTE], file: 'Lyman_Sheats_1.1.7_Rescue.img', tested: true },
    'fx1-rescue': { sha1: 'd016019a89d0b9671b6f0cb9850b3eab49b5e0d4', changes: [RESCUE_BYTE, ...FX1_PATCH], file: 'Lyman_Sheats_1.1.7_FX1_Rescue.img', tested: false },
  },
};

// Bytes that differ from the original (a block can keep some of its bytes). No Buffer: the page uses it too.
const pairs = (h: string) => h.match(/../g) ?? [];
export const changedBytes = (changes: Change[]) => changes.reduce((n, c) => n + pairs(c.old).filter((b, i) => b !== pairs(c.new)[i]).length, 0);

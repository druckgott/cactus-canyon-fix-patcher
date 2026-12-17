// Checks the official installer card and writes a target card to a new file: check the input, write, read back.
// Everything streams, nothing of the 2 GB image is held in memory or unpacked on its own.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { open, readFile, rename, rm, stat, statfs } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { dirname } from 'node:path';
import { Readable } from 'node:stream';
import { DecompressionStreamZlib, setWasmExports } from 'zlib-streams/zlib-streams.js';
import { crc32 } from 'node:zlib';
import yauzl from 'yauzl';
import { CARDS, TARGET_IDS, type CardSet, type Change, type PatchErrorCode, type Phase, type TargetId } from './targets.ts';

export type { PatchErrorCode, Phase } from './targets.ts';
export type OnProgress = (phase: Phase, done: number, total: number) => void;

export class PatchError extends Error {
  code: PatchErrorCode;
  detail?: string;
  constructor(code: PatchErrorCode, message: string, detail?: string) {
    super(message);
    this.code = code;
    if (detail !== undefined) this.detail = detail;
  }
}

const BLOCK = 4 * 1024 * 1024;

async function isZip(path: string): Promise<boolean> {
  const fh = await open(path, 'r').catch((e: NodeJS.ErrnoException) => {
    throw e.code === 'ENOENT' ? new PatchError('notFound', `File not found: ${path}`) : new PatchError('unreadable', e.message);
  });
  try {
    const head = Buffer.alloc(4);
    await fh.read(head, 0, 4, 0);
    return head.equals(Buffer.from('504b0304', 'hex'));
  } finally {
    await fh.close();
  }
}

const openZip = (path: string) =>
  new Promise<yauzl.ZipFile>((resolve, reject) => yauzl.open(path, { lazyEntries: true, autoClose: true }, (e, z) => (e ? reject(e) : resolve(z))));

// The image inside the zip from CGC: exactly one entry, with the expected name, size and CRC32 in the directory.
async function zipEntryStream(path: string, cards: CardSet): Promise<Readable> {
  const zip = await openZip(path).catch((e: Error) => {
    throw new PatchError('wrongZip', 'The zip file cannot be read.', e.message);
  });
  if (zip.entryCount !== 1) {
    zip.close();
    throw new PatchError('wrongZip', `The zip holds ${zip.entryCount} files, the official one holds one.`);
  }
  const entry = await new Promise<yauzl.Entry>((resolve, reject) => {
    zip.once('entry', resolve);
    zip.once('error', reject);
    zip.readEntry();
  });
  if (entry.fileName !== cards.zipEntry || entry.uncompressedSize !== cards.size || entry.crc32 !== cards.crc32) {
    zip.close();
    throw new PatchError('wrongZip', 'The zip does not hold the official 1.1.7 image.', `${entry.fileName}, ${entry.uncompressedSize} B`);
  }
  // CGC packs with Deflate64 (method 9, seen 2026-12-16), which node:zlib cannot unpack
  const deflate64 = entry.compressionMethod === 9;
  const raw = await new Promise<Readable>((resolve, reject) =>
    zip.openReadStream(entry, deflate64 ? { decodeFileData: false } : {}, (e, s) => (e ? reject(e) : resolve(s))),
  );
  if (!deflate64) return raw;
  await loadDeflate64();
  const web = (Readable.toWeb(raw) as ReadableStream<Uint8Array>).pipeThrough(new DecompressionStreamZlib('deflate64-raw'));
  return Readable.fromWeb(web as import('node:stream/web').ReadableStream);
}

// zlib's own Deflate64 inflater as WebAssembly; the desktop app ships the file next to its code.
let wasmFile: string | undefined;
export const setDeflate64Wasm = (file: string) => (wasmFile = file);
// the global exists in Node, its types only come with the DOM library
const wasm = (globalThis as unknown as { WebAssembly: { instantiate: (b: Uint8Array) => Promise<{ instance: { exports: object } }> } }).WebAssembly;
let loaded: Promise<void> | undefined;
const loadDeflate64 = () =>
  (loaded ??= readFile(wasmFile ?? createRequire(import.meta.url).resolve('zlib-streams/zlib-streams.wasm'))
    .then((bytes) => wasm.instantiate(bytes))
    .then(({ instance }) => setWasmExports(instance.exports)));

// The image as a stream, from the zip or the .img; a wrong size fails before reading.
async function source(path: string, cards: CardSet): Promise<Readable> {
  if (await isZip(path)) return zipEntryStream(path, cards);
  const size = (await stat(path)).size;
  if (size !== cards.size) throw new PatchError('wrongSize', `The image has ${size} bytes, the official one ${cards.size}.`);
  return createReadStream(path, { highWaterMark: BLOCK });
}

// Patches a chunk at `pos` in place; counts how many bytes of each change matched their old value.
function patchChunk(chunk: Buffer, pos: number, changes: Change[], matched: number[]): void {
  changes.forEach((c, i) => {
    const old = Buffer.from(c.old, 'hex');
    const neu = Buffer.from(c.new, 'hex');
    const from = Math.max(c.offset, pos);
    const to = Math.min(c.offset + old.length, pos + chunk.length);
    for (let at = from; at < to; at++) {
      if (chunk[at - pos] === old[at - c.offset]) matched[i]!++;
      chunk[at - pos] = neu[at - c.offset]!;
    }
  });
}

// Reads the whole image once: SHA1 and CRC32, and with `write` the patched copy goes to it.
async function pass(path: string, cards: CardSet, phase: Phase, onProgress: OnProgress, write?: { out: NodeJS.WritableStream; changes: Change[] }) {
  const stream = await source(path, cards);
  const sha1 = createHash('sha1');
  const matched = write ? write.changes.map(() => 0) : [];
  let crc = 0;
  let pos = 0;
  try {
    for await (const c of stream) {
      const chunk = c as Buffer;
      sha1.update(chunk);
      crc = crc32(chunk, crc);
      if (write) {
        patchChunk(chunk, pos, write.changes, matched);
        if (!write.out.write(chunk)) await once(write.out, 'drain');
      }
      pos += chunk.length;
      onProgress(phase, pos, cards.size);
    }
  } catch (e) {
    if (e instanceof PatchError) throw e;
    throw new PatchError('unreadable', 'The file could not be read to the end.', (e as Error).message);
  }
  return { sha1: sha1.digest('hex'), crc: crc >>> 0, size: pos, matched };
}

export async function sha1Of(path: string, onProgress: OnProgress = () => {}, size?: number): Promise<string> {
  const total = size ?? (await stat(path)).size;
  const h = createHash('sha1');
  let done = 0;
  for await (const c of createReadStream(path, { highWaterMark: BLOCK })) {
    h.update(c as Buffer);
    done += (c as Buffer).length;
    onProgress('verify', done, total);
  }
  return h.digest('hex');
}

// FR-1 to FR-3: the input must be the official 1.1.7 image (zip or .img). A card this tool made is named as such.
export async function checkInput(path: string, onProgress: OnProgress = () => {}, cards: CardSet = CARDS): Promise<{ zip: boolean; sha1: string }> {
  const zip = await isZip(path);
  judge(await pass(path, cards, 'check', onProgress), zip, cards);
  return { zip, sha1: cards.sha1 };
}

function judge(r: { size: number; crc: number; sha1: string }, zip: boolean, cards: CardSet): void {
  if (r.size !== cards.size) throw new PatchError('wrongSize', `The image has ${r.size} bytes, the official one ${cards.size}.`);
  if (zip && r.crc !== cards.crc32) throw new PatchError('wrongCrc', 'The image in the zip is damaged (CRC32).');
  if (r.sha1 !== cards.sha1) {
    const made = TARGET_IDS.find((id) => cards.targets[id].sha1 === r.sha1);
    if (made) throw new PatchError('alreadyTarget', 'This file is already a card made by this tool.', made);
    throw new PatchError('wrongImage', 'This is not the official 1.1.7 image.', r.sha1);
  }
}

// FR-2 to FR-5: writes the target card to "<output>.part" while checking the input in the same pass, reads it back
// and only then names it <output>; a wrong input leaves nothing behind.
// An existing file is never overwritten; a run cut off (app killed) leaves only the .part file.
export async function makeCard(input: string, output: string, target: TargetId, onProgress: OnProgress = () => {}, cards: CardSet = CARDS): Promise<{ sha1: string }> {
  const exists = async () => {
    if (await stat(output).then(() => true, () => false)) throw new PatchError('outputExists', `The file exists already: ${output}`);
  };
  await exists();
  const zip = await isZip(input);
  const free = await statfs(dirname(output)).then((s) => s.bavail * s.bsize, () => Infinity);
  if (free < cards.size) throw new PatchError('noSpace', `Not enough space: ${cards.size} bytes needed.`);
  const t = cards.targets[target];
  const part = `${output}.part`;
  const out = createWriteStream(part);
  try {
    await once(out, 'open');
  } catch (e) {
    throw new PatchError('unreadable', 'The new file could not be created.', (e as Error).message);
  }
  try {
    const r = await pass(input, cards, 'write', onProgress, { out, changes: t.changes });
    out.end();
    await once(out, 'finish');
    judge(r, zip, cards);
    const bad = t.changes.findIndex((c, i) => r.matched[i] !== c.old.length / 2);
    if (bad >= 0) throw new PatchError('oldBytes', 'The bytes to change are not the expected ones.', t.changes[bad]!.offset.toString(16));
    const sha1 = await sha1Of(part, onProgress, cards.size);
    if (sha1 !== t.sha1) throw new PatchError('resultMismatch', 'The new card does not have the expected checksum.', sha1);
    await exists();
    await rename(part, output);
    return { sha1 };
  } catch (e) {
    out.destroy();
    await rm(part, { force: true });
    throw e;
  }
}

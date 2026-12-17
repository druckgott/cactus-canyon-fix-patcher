// The package ships no types; only what patch.ts uses.
declare module 'zlib-streams/zlib-streams.js' {
  export function setWasmExports(exports: object): void;
  export class DecompressionStreamZlib {
    constructor(format: 'deflate' | 'deflate-raw' | 'gzip' | 'deflate64-raw');
    readable: ReadableStream<Uint8Array>;
    writable: WritableStream<Uint8Array>;
  }
}

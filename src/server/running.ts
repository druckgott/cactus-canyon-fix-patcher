// server.json: the running server's address (with the start key) and process id, so a second start opens it.
import { chmod, readFile, rm, writeFile } from 'node:fs/promises';

export type Kind = 'app' | 'browser';
interface Note {
  kind: Kind;
  url: string;
  pid: number;
}

async function read(file: string): Promise<Note | undefined> {
  try {
    const n = JSON.parse(await readFile(file, 'utf8')) as Partial<Note>;
    if (typeof n.url !== 'string' || typeof n.pid !== 'number') return undefined;
    return { kind: n.kind === 'app' ? 'app' : 'browser', url: n.url, pid: n.pid };
  } catch {
    return undefined;
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

// The other server that runs now; a stale note (process gone, or not answering) does not count.
export async function running(file: string): Promise<Note | undefined> {
  const n = await read(file);
  if (!n || n.pid === process.pid || !alive(n.pid)) return undefined;
  const ok = await fetch(n.url, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
  return ok ? n : undefined;
}

// Writes the note; the function returned removes it, unless another server wrote its own since.
export async function noteRunning(file: string, kind: Kind, url: string): Promise<() => Promise<void>> {
  await writeFile(file, JSON.stringify({ kind, url, pid: process.pid }) + '\n', { mode: 0o600 });
  await chmod(file, 0o600);
  return async () => {
    if ((await read(file))?.pid === process.pid) await rm(file, { force: true });
  };
}

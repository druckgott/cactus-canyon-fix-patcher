import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { paths } from '../src/core/paths.ts';
import { startServer, type RunningServer } from '../src/server/server.ts';
import { TOKEN_HEADER, type StateView } from '../src/server/api.ts';
import type { CardSet } from '../src/core/targets.ts';

let s: RunningServer;
let dir = '';
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ccfp-srv-'));
  s = await startServer({ paths: paths(dir) });
});
afterAll(() => s.close());

// raw request, so the Host header can be set freely
function send(path: string, o: { method?: string; host?: string; token?: string | null; body?: unknown } = {}) {
  const url = new URL(s.url);
  return new Promise<{ status: number; body: Record<string, unknown>; headers: Record<string, unknown> }>((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port: url.port,
        path,
        method: o.method ?? 'GET',
        headers: { host: o.host ?? `localhost:${url.port}`, 'content-type': 'application/json', ...(o.token !== null && { [TOKEN_HEADER]: o.token ?? s.token }) },
      },
      (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => resolve({ status: res.statusCode!, body: text ? (JSON.parse(text) as Record<string, unknown>) : {}, headers: res.headers }));
      },
    );
    req.on('error', reject);
    req.end(o.body === undefined ? undefined : JSON.stringify(o.body));
  });
}

describe('server protection', () => {
  it('turns away a wrong key, no key and a foreign host name', async () => {
    expect((await send('/api/state', { token: 'wrong' })).status).toBe(403);
    expect((await send('/api/state', { token: null })).status).toBe(403);
    expect((await send('/api/state', { host: 'evil.example' })).status).toBe(403);
    const ok = await send('/api/state');
    expect(ok.status).toBe(200);
    expect(ok.headers['content-security-policy']).toContain("default-src 'self'");
    expect(ok.headers['x-frame-options']).toBe('DENY');
  });

  it('listens only on 127.0.0.1', () => {
    expect(s.url).toMatch(/^http:\/\/localhost:\d+$/);
    expect(s.open).toContain('#token=');
  });
});

describe('api', () => {
  it('takes only full paths and only .img as output', async () => {
    expect((await send('/api/input', { method: 'POST', body: { path: 'relative.zip' } })).status).toBe(400);
    expect((await send('/api/make', { method: 'POST', body: { target: 'fx1', output: join(dir, 'x.exe') } })).status).toBe(400);
    expect((await send('/api/make', { method: 'POST', body: { target: 'nope', output: join(dir, 'x.img') } })).status).toBe(400);
    expect((await send('/api/make', { method: 'POST', body: { target: 'fx1', output: join(dir, 'x.img') } })).body.code).toBe('noInput');
  });

  it('reports a wrong input in the state', async () => {
    expect((await send('/api/input', { method: 'POST', body: { path: join(dir, 'missing.zip') } })).status).toBe(200);
    let st: StateView | undefined;
    for (let i = 0; i < 50 && !st?.input?.error; i++) {
      await new Promise((r) => setTimeout(r, 20));
      st = (await send('/api/state')).body as unknown as StateView;
    }
    expect(st?.input?.error?.code).toBe('notFound');
  });

  it('keeps valid choices and refuses odd ones', async () => {
    expect((await send('/api/prefs', { method: 'POST', body: { lang: 'xx' } })).status).toBe(400);
    expect((await send('/api/prefs', { method: 'POST', body: { theme: 'pink' } })).status).toBe(400);
    expect((await send('/api/prefs', { method: 'POST', body: { lang: 'de', theme: 'dark' } })).status).toBe(200);
    expect((await send('/api/prefs', { method: 'POST', body: { updateCheck: 'no' } })).status).toBe(400);
    expect((await send('/api/prefs', { method: 'POST', body: { updateCheck: false } })).status).toBe(200);
    expect(JSON.parse(await readFile(join(dir, 'settings.json'), 'utf8'))).toEqual({ ui: { lang: 'de', theme: 'dark', updateCheck: false } });
  });
});

describe('sd cards', () => {
  it('writes nothing without a made card or on a system without helper', async () => {
    expect((await send('/api/disks', { method: 'POST' })).body.code).toBe('unsupported');
    const listed: number[] = [];
    const other = await startServer({
      paths: paths(dir),
      sd: {
        list: async (min) => (listed.push(min), [{ number: 2, model: 'Card', size: 32e9, letters: ['J:'], readOnly: false }]),
        write: async () => ({ sha1: 'never', ejected: false }),
        backup: async () => {},
      },
    });
    const url = new URL(other.url);
    const call = (path: string, body?: unknown) =>
      fetch(`http://127.0.0.1:${url.port}${path}`, { method: 'POST', headers: { [TOKEN_HEADER]: other.token, 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
    expect((await call('/api/disks')).status).toBe(200);
    expect(listed).toEqual([2_181_038_592]);
    const state = (await (await fetch(`http://127.0.0.1:${url.port}/api/state`, { headers: { [TOKEN_HEADER]: other.token } })).json()) as StateView;
    expect(state.sd).toBe(true);
    expect(state.disks?.[0]?.number).toBe(2);
    expect(((await (await call('/api/write', { disk: 2 })).json()) as { code: string }).code).toBe('noResult');
    await other.close();
  });

  it('is busy from the click on, so a second click cannot start a second write', async () => {
    // a tiny card set: 16 bytes, FX1 changes one of them
    const original = Buffer.alloc(16, 7);
    const fx1 = Buffer.from(original);
    fx1[3] = 8;
    const sha = (b: Buffer) => createHash('sha1').update(b).digest('hex');
    const t = (b: Buffer, changes: CardSet['targets']['fx1']['changes']) => ({ sha1: sha(b), changes, file: 'x.img', tested: true });
    const cards: CardSet = {
      size: 16,
      sha1: sha(original),
      zipEntry: 'x.img',
      crc32: 0,
      targets: { fx1: t(fx1, [{ offset: 3, old: '07', new: '08', fix: 'B1' }]), original: t(original, []), rescue: t(original, []), 'fx1-rescue': t(original, []) },
    };
    const input = join(dir, 'busy-in.img');
    await writeFile(input, original);
    const card = { number: 2, model: 'Card', size: 32e9, letters: [], readOnly: false };
    let release = () => {};
    let lists = 0;
    const writes: number[] = [];
    const other = await startServer({
      paths: paths(dir),
      cards,
      sd: {
        // the search answers at once, the check before writing waits until released (as with a slow reader)
        list: () => (++lists === 1 ? Promise.resolve([card]) : new Promise((r) => (release = () => r([card])))),
        write: async (job) => (writes.push(job.disk.number), { sha1: sha(fx1), ejected: true }),
        backup: async () => {},
      },
    });
    const url = new URL(other.url);
    const call = (path: string, body?: unknown) =>
      fetch(`http://127.0.0.1:${url.port}${path}`, { method: 'POST', headers: { [TOKEN_HEADER]: other.token, 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
    const state = async () => (await (await fetch(`http://127.0.0.1:${url.port}/api/state`, { headers: { [TOKEN_HEADER]: other.token } })).json()) as StateView;
    const until = async (ok: (s: StateView) => unknown) => {
      while (!ok(await state())) await new Promise((r) => setTimeout(r, 10));
    };
    await call('/api/input', { path: input });
    await until((s) => s.input?.ok);
    await call('/api/make', { target: 'fx1', output: join(dir, 'busy-out.img') });
    await until((s) => s.result);
    await call('/api/disks');
    expect((await call('/api/write', { disk: 2 })).status).toBe(200);
    expect((await state()).job?.kind).toBe('sd');
    expect(((await (await call('/api/write', { disk: 2 })).json()) as { code: string }).code).toBe('busy');
    release();
    await until((s) => s.written);
    expect(writes).toEqual([2]);
    expect((await state()).written).toMatchObject({ model: 'Card', ejected: true });
    await other.close();
  });
});

describe('settings backup', () => {
  it('prepares only a card from the last search and keeps fram_copy.bin', async () => {
    const card = { number: 3, model: 'SDHC Card', size: 8e9, letters: ['K:'], readOnly: false };
    const made: number[] = [];
    const listed: number[] = [];
    const other = await startServer({
      paths: paths(dir),
      sd: { list: async (min) => (listed.push(min), [card]), write: async () => ({ sha1: 'never', ejected: false }), backup: async (d) => void made.push(d.number) },
    });
    const url = new URL(other.url);
    const call = (path: string, body?: unknown) =>
      fetch(`http://127.0.0.1:${url.port}${path}`, { method: 'POST', headers: { [TOKEN_HEADER]: other.token, 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
    const state = async () => (await (await fetch(`http://127.0.0.1:${url.port}/api/state`, { headers: { [TOKEN_HEADER]: other.token } })).json()) as StateView;
    const until = async (ok: (s: StateView) => unknown) => {
      while (!ok(await state())) await new Promise((r) => setTimeout(r, 10));
    };
    // not searched yet: nothing is prepared
    await call('/api/backup-card', { disk: 3 });
    await until((s) => s.backupError);
    expect((await state()).backupError?.code).toBe('noDisk');
    await call('/api/backup-disks');
    expect(listed).toEqual([64 * 1024 * 1024]);
    expect((await state()).disks).toBeUndefined(); // the install card list stays apart
    await call('/api/backup-card', { disk: 3 });
    await until((s) => s.backupCard);
    expect(made).toEqual([3]);

    const copy = Buffer.alloc(8192, 1);
    await writeFile(join(dir, 'fram_copy.bin'), copy);
    await writeFile(join(dir, 'short.bin'), copy.subarray(1));
    expect((await call('/api/fram', { path: join(dir, 'short.bin') })).status).toBe(200);
    expect((await state()).backupError?.code).toBe('framSize');
    expect((await call('/api/fram', { path: 'fram_copy.bin' })).status).toBe(400); // only a full path
    await call('/api/fram', { path: join(dir, 'fram_copy.bin') });
    const kept = (await state()).fram;
    expect(kept?.settingsOk).toBe(false);
    expect(await readFile(kept!.path)).toEqual(copy);
    expect((await state()).backupError).toBeUndefined();
    await other.close();
  });
});

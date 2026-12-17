// The local server of the interface: only on 127.0.0.1, a new key per start, live state over Server-Sent Events (ADR 0003).
import { randomBytes } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { dirname, extname, isAbsolute, join, normalize, sep } from 'node:path';
import { BACKUP_MIN_SIZE, DiskError, listDisks, makeBackupCard, writeCard, type OnDiskProgress, type WriteJob, type Written } from '../core/disks.ts';
import { FramError, keepFram } from '../core/fram.ts';
import { checkInput, makeCard, PatchError, type Phase } from '../core/patch.ts';
import type { Paths } from '../core/paths.ts';
import { CARDS, TARGET_IDS, type CardSet, type Disk, type TargetId } from '../core/targets.ts';
import { TOKEN_HASH, TOKEN_HEADER, withPrefs, type AppUpdateView, type ErrorCode, type ErrorView, type JobView, type LicensesView, type PrefsView, type StateView } from './api.ts';

// The desktop app opens the system's file dialogs; in the browser the page takes a typed path.
export interface Dialogs {
  open: (title: string, kind?: 'card' | 'fram') => Promise<string | undefined>;
  folder: (title: string, start: string) => Promise<string | undefined>;
}

export interface AppUpdates {
  view: () => AppUpdateView | undefined;
  onChange: (fn: () => void) => void;
  install: () => Promise<void>;
  check: () => Promise<void>;
}

// Writing SD cards; replaced in tests, missing where the system has no helper yet.
export interface SdCards {
  list: (minSize: number) => Promise<Disk[]>;
  write: (job: WriteJob, onProgress: OnDiskProgress) => Promise<Written>;
  backup: (disk: Disk) => Promise<void>;
}

export interface ServerOptions {
  paths: Paths;
  port?: number;
  staticDir?: string;
  licensesFile?: string;
  dialogs?: Dialogs;
  appUpdates?: AppUpdates;
  cards?: CardSet; // replaced in tests
  helper?: string; // disk-helper.ps1 or disk-helper.sh
  sd?: SdCards;
}

export interface RunningServer {
  url: string;
  token: string;
  open: string; // address with the key behind #, which the browser never sends to the server
  busy: () => boolean; // a card is being made: quitting waits (FR-24)
  close: () => Promise<void>;
}

class HttpError extends Error {
  status: number;
  code: ErrorCode;
  constructor(status: number, code: ErrorCode, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

export const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
  ].join('; '),
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

// A name pointed at this computer by someone else's DNS (rebinding) is turned away.
const isLocalHost = (host = '') => {
  try {
    return ['localhost', '127.0.0.1'].includes(new URL(`http://${host}`).hostname);
  } catch {
    return false;
  }
};

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  let text = '';
  for await (const c of req) {
    text += c;
    if (text.length > 64 * 1024) throw new HttpError(413, 'invalidRequest', 'Request too large.');
  }
  try {
    const v: unknown = text ? JSON.parse(text) : {};
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // below
  }
  throw new HttpError(400, 'invalidRequest', 'Not a JSON object.');
}

const errorView = (e: unknown): ErrorView =>
  e instanceof PatchError || e instanceof DiskError || e instanceof FramError ? { code: e.code, ...(e.detail ? { detail: e.detail } : {}) } : { code: 'failed', detail: e instanceof Error ? e.message : String(e) };

export async function startServer(o: ServerOptions): Promise<RunningServer> {
  const cards = o.cards ?? CARDS;
  const token = randomBytes(24).toString('base64url');
  let prefs: PrefsView = await readFile(o.paths.settings, 'utf8').then((s) => (JSON.parse(s) as { ui?: PrefsView }).ui ?? {}, () => ({}));
  const sd: SdCards | undefined =
    o.sd ?? (['win32', 'darwin', 'linux'].includes(process.platform) && o.helper ? { list: listDisks, write: (job, onProgress) => writeCard(o.paths, o.helper!, job, onProgress), backup: (disk) => makeBackupCard(o.paths, o.helper!, disk) } : undefined);
  const state: StateView = { dialogs: !!o.dialogs, sd: !!sd, updates: !!o.appUpdates };
  const clients = new Set<ServerResponse>();
  let work: Promise<unknown> | undefined;

  const view = (): StateView => ({ ...state, appUpdate: o.appUpdates?.view() });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const push = () => {
    timer ??= setTimeout(() => {
      timer = undefined;
      const data = `event: state\ndata: ${JSON.stringify(view())}\n\n`;
      for (const c of clients) c.write(data);
    }, 100);
  };
  o.appUpdates?.onChange(push);
  const lookForUpdate = () => o.appUpdates?.check().catch((e: unknown) => console.error('Update check failed:', e));
  if (prefs.updateCheck !== false) void lookForUpdate();

  const progress = (kind: JobView['kind'], target?: TargetId) => (phase: Phase, done: number, total: number) => {
    state.job = { kind, phase, done, total, ...(target && { target }) };
    push();
  };

  const run = (job: () => Promise<void>) => {
    work = job().finally(() => {
      delete state.job;
      work = undefined;
      push();
    });
  };

  const notBusy = () => {
    if (work) throw new HttpError(409, 'busy', 'A card is being checked or made.');
  };

  const takeInput = (path: string) => {
    notBusy();
    state.input = { path };
    delete state.result;
    delete state.error;
    delete state.written;
    run(async () => {
      try {
        const { zip, sha1 } = await checkInput(path, progress('check'), cards);
        state.input = { path, zip, ok: true, sha1, folder: dirname(path) };
      } catch (e) {
        state.input = { path, error: errorView(e) };
      }
    });
  };

  const takeFram = async (path: string) => {
    notBusy();
    delete state.backupError;
    try {
      state.fram = await keepFram(o.paths, path);
    } catch (e) {
      delete state.fram;
      state.backupError = errorView(e);
    }
    push();
  };

  const absolute = (v: unknown) => {
    if (typeof v !== 'string' || !isAbsolute(v) || v.length > 4096) throw new HttpError(400, 'invalidRequest', 'Not a full path.');
    return normalize(v);
  };

  const title = (v: unknown) => (typeof v === 'string' ? v.slice(0, 200) : '');

  const routes: Record<string, (req: IncomingMessage) => Promise<unknown>> = {
    'GET /api/state': async () => view(),
    'POST /api/input': async (req) => takeInput(absolute((await body(req)).path)),
    'POST /api/pick-input': async (req) => {
      const b = await body(req);
      notBusy();
      const path = await o.dialogs?.open(title(b.title));
      if (path) takeInput(path);
    },
    'POST /api/pick-folder': async (req) => {
      const b = await body(req);
      return { path: (await o.dialogs?.folder(title(b.title), absolute(b.start))) ?? null };
    },
    // FR-4, FR-5: the output must end in .img and not exist yet; makeCard checks the input once more
    'POST /api/make': async (req) => {
      const b = await body(req);
      const target = b.target as TargetId;
      if (!TARGET_IDS.includes(target)) throw new HttpError(400, 'invalidRequest', 'Unknown card.');
      const output = absolute(b.output);
      if (extname(output).toLowerCase() !== '.img') throw new HttpError(400, 'invalidRequest', 'The new file must end in .img.');
      const input = state.input;
      if (!input?.ok) throw new HttpError(409, 'noInput', 'Choose and check the download first.');
      notBusy();
      delete state.result;
      delete state.error;
      delete state.written;
      run(async () => {
        try {
          const { sha1 } = await makeCard(input.path, output, target, progress('make', target), cards);
          state.result = { target, path: output, sha1 };
        } catch (e) {
          state.error = errorView(e);
        }
      });
    },
    'POST /api/disks': async () => {
      if (!sd) throw new HttpError(400, 'unsupported', 'No SD card writing on this system yet.');
      state.disks = await sd.list(cards.size);
      delete state.sdError;
      push();
    },
    // FR-8: only a disk from the last search, still there with the same model and size; the helper checks it once more
    'POST /api/write': async (req) => {
      if (!sd) throw new HttpError(400, 'unsupported', 'No SD card writing on this system yet.');
      const n = (await body(req)).disk;
      const card = state.result;
      if (!card) throw new HttpError(409, 'noResult', 'Make a card first.');
      notBusy();
      delete state.written;
      delete state.sdError;
      // busy from the click on: searching again and the Windows prompt take a while, a second click must not start a second write
      progress('sd')('write', 0, cards.size);
      run(async () => {
        try {
          const seen = state.disks?.find((d) => d.number === n);
          const disk = seen && (await sd.list(cards.size)).find((d) => d.number === n && d.device === seen.device && d.model === seen.model && d.size === seen.size);
          if (!disk) return void (state.sdError = { code: 'noDisk' });
          if (disk.readOnly) return void (state.sdError = { code: 'readOnly' });
          const { sha1, ejected } = await sd.write({ disk, image: card.path, sha1: card.sha1 }, progress('sd'));
          state.written = { target: card.target, model: disk.model, sha1, ejected };
        } catch (e) {
          state.sdError = errorView(e);
        }
      });
    },
    // FR-18: a backup card from the last search, checked once more like a card to write
    'POST /api/backup-disks': async () => {
      if (!sd) throw new HttpError(400, 'unsupported', 'No SD card writing on this system yet.');
      state.backupDisks = await sd.list(BACKUP_MIN_SIZE);
      delete state.backupCard;
      delete state.backupError;
      push();
    },
    'POST /api/backup-card': async (req) => {
      if (!sd) throw new HttpError(400, 'unsupported', 'No SD card writing on this system yet.');
      const n = (await body(req)).disk;
      notBusy();
      delete state.backupCard;
      delete state.backupError;
      progress('backup')('write', 0, 1);
      run(async () => {
        try {
          const seen = state.backupDisks?.find((d) => d.number === n);
          const disk = seen && (await sd.list(BACKUP_MIN_SIZE)).find((d) => d.number === n && d.device === seen.device && d.model === seen.model && d.size === seen.size);
          if (!disk) return void (state.backupError = { code: 'noDisk' });
          if (disk.readOnly) return void (state.backupError = { code: 'readOnly' });
          await sd.backup(disk);
          state.backupCard = disk.model;
        } catch (e) {
          state.backupError = errorView(e);
        }
      });
    },
    'POST /api/fram': async (req) => takeFram(absolute((await body(req)).path)),
    'POST /api/pick-fram': async (req) => {
      const b = await body(req);
      notBusy();
      const path = await o.dialogs?.open(title(b.title), 'fram');
      if (path) await takeFram(path);
    },
    'POST /api/prefs': async (req) => {
      const b = (await body(req)) as PrefsView;
      if (b.lang !== undefined && !['en', 'de'].includes(b.lang)) throw new HttpError(400, 'invalidRequest', 'Unknown language.');
      if (b.theme !== undefined && !['system', 'light', 'dark'].includes(b.theme)) throw new HttpError(400, 'invalidRequest', 'Unknown theme.');
      if (b.sidebarCollapsed !== undefined && typeof b.sidebarCollapsed !== 'boolean') throw new HttpError(400, 'invalidRequest', 'Unknown sidebar state.');
      if (b.updateCheck !== undefined && typeof b.updateCheck !== 'boolean') throw new HttpError(400, 'invalidRequest', 'Unknown update setting.');
      const turnedOn = b.updateCheck === true && prefs.updateCheck === false;
      prefs = {
        ...prefs,
        ...(b.lang !== undefined && { lang: b.lang }),
        ...(b.theme !== undefined && { theme: b.theme }),
        ...(b.sidebarCollapsed !== undefined && { sidebarCollapsed: b.sidebarCollapsed }),
        ...(b.updateCheck !== undefined && { updateCheck: b.updateCheck }),
      };
      await writeFile(o.paths.settings, JSON.stringify({ ui: prefs }, null, 2) + '\n');
      if (turnedOn) void lookForUpdate();
    },
    'GET /api/licenses': async (): Promise<LicensesView> => {
      const text = o.licensesFile ? await readFile(o.licensesFile, 'utf8').catch(() => undefined) : undefined;
      if (text === undefined) throw new HttpError(404, 'licensesMissing', 'Build the app first with "npm run build".');
      return { text };
    },
    'POST /api/app-update': async () => {
      if (!o.appUpdates?.view()?.installable) throw new HttpError(400, 'invalidRequest', 'No update to install.');
      notBusy();
      await o.appUpdates.install().catch(() => {
        throw new HttpError(502, 'appUpdateFailed', 'The update could not be downloaded.');
      });
    },
  };

  const serveStatic = async (res: ServerResponse, path: string) => {
    const root = o.staticDir!;
    let file = normalize(join(root, decodeURIComponent(path)));
    if (!file.startsWith(root + sep) && file !== root) throw new HttpError(404, 'invalidRequest', 'Not found.');
    if (!(await stat(file).catch(() => undefined))?.isFile()) file = join(root, 'index.html');
    const html = extname(file) === '.html';
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', ...(html && { 'Cache-Control': 'no-store' }) });
    res.end(html ? withPrefs(await readFile(file, 'utf8'), prefs) : await readFile(file));
  };

  const server = createServer(async (req, res) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    const url = new URL(req.url ?? '/', 'http://localhost');
    try {
      if (!isLocalHost(req.headers.host)) throw new HttpError(403, 'invalidRequest', 'Wrong host.');
      if (url.pathname.startsWith('/api/') && (req.headers[TOKEN_HEADER] ?? url.searchParams.get(TOKEN_HASH)) !== token) throw new HttpError(403, 'invalidRequest', 'Wrong key.');
      if (url.pathname === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
        clients.add(res);
        req.on('close', () => clients.delete(res));
        res.write(`event: state\ndata: ${JSON.stringify(view())}\n\n`);
        return;
      }
      const route = routes[`${req.method} ${url.pathname}`];
      if (route) {
        const out = await route(req);
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        return void res.end(JSON.stringify(out ?? { ok: true }));
      }
      if (url.pathname.startsWith('/api/') || !o.staticDir) throw new HttpError(404, 'invalidRequest', 'Not found.');
      await serveStatic(res, url.pathname);
    } catch (e) {
      const err = e instanceof HttpError ? e : new HttpError(500, 'failed', e instanceof Error ? e.message : String(e));
      if (!(e instanceof HttpError)) console.error(e);
      res.writeHead(err.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message, code: err.code }));
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(o.port ?? 0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const url = `http://localhost:${typeof address === 'object' && address ? address.port : 0}`;
  return {
    url,
    token,
    open: `${url}/#${TOKEN_HASH}=${token}`,
    busy: () => !!work,
    close: async () => {
      for (const c of clients) c.end();
      server.close();
      await work;
    },
  };
}

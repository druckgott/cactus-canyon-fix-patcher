import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { listModules } from './scripts/licenses.ts';
import type { RunningServer } from './src/server/server.ts';

const { version } = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8')) as { version: string };

// npm run dev: the page from Vite with hot reload, the API from the app's own server, which /api is passed on to.
function api(): Plugin {
  return {
    name: 'api',
    apply: 'serve',
    // the stored language and theme, as the app's server puts them into the page
    async transformIndexHtml(html) {
      const { paths } = await import('./src/core/paths.ts');
      const { withPrefs } = await import('./src/server/api.ts');
      let ui = {};
      try {
        ui = (JSON.parse(readFileSync(paths().settings, 'utf8')) as { ui?: object }).ui ?? {};
      } catch {
        // no settings yet
      }
      return withPrefs(html, ui);
    },
    async configureServer(vite) {
      const { ensureRoot, paths } = await import('./src/core/paths.ts');
      const { running, noteRunning } = await import('./src/server/running.ts');
      const { startServer } = await import('./src/server/server.ts');
      const { systemDialogs } = await import('./src/cli/dialogs.ts');
      const p = paths();
      // one API server per process: Vite loads this file again when it restarts, the server and its key stay
      const g = globalThis as { ccfpApi?: Promise<RunningServer> };
      g.ccfpApi ??= (async () => {
        await ensureRoot(p);
        if (await running(p.server)) throw new Error('The app is already running; quit it first.');
        const root = import.meta.dirname;
        return startServer({ paths: p, helper: join(root, 'src', 'helper', 'disk-helper.ps1'), licensesFile: join(root, 'dist', 'THIRD_PARTY_LICENSES.txt'), dialogs: systemDialogs() });
      })();
      const s = await g.ccfpApi;
      const target = new URL(s.url);
      // only /api/…: the page's own api.ts must stay with Vite
      vite.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next();
        const up = request({ host: '127.0.0.1', port: target.port, path: req.url, method: req.method, headers: { ...req.headers, host: target.host } }, (r) => {
          res.writeHead(r.statusCode ?? 502, r.headers);
          r.pipe(res);
        });
        up.on('error', () => res.writeHead(502).end());
        req.pipe(up);
      });
      vite.httpServer?.once('listening', async () => {
        const a = vite.httpServer!.address();
        const page = `http://localhost:${typeof a === 'object' && a ? a.port : 5173}/#token=${s.token}`;
        await noteRunning(p.server, 'browser', page); // left behind on quit; a dead process id counts as not running
        setTimeout(() => console.log(`\n  App with its key: ${page}\n`), 100);
      });
    },
  };
}

export default defineConfig({
  root: 'src/ui',
  plugins: [react(), tailwindcss(), listModules(), api()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  build: { outDir: '../../dist/ui', emptyOutDir: true },
  server: { host: '127.0.0.1' },
});

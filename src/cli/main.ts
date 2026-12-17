// Terminal: "ui" opens the app in the browser, "patch" makes a card without the interface.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { helperFile } from '../core/disks.ts';
import { makeCard, PatchError, type Phase } from '../core/patch.ts';
import { systemDialogs } from './dialogs.ts';
import { ensureRoot, openOnComputer, paths } from '../core/paths.ts';
import { TARGET_IDS, type TargetId } from '../core/targets.ts';
import { noteRunning, running } from '../server/running.ts';
import { startServer } from '../server/server.ts';

const ROOT = resolve(import.meta.dirname, '..', '..');
const USAGE = `Usage:
  npm start [-- --no-open]                      open the app in the browser (--no-open: only print the address)
  npm run patch -- <input> <output> [--target T]  T: ${TARGET_IDS.join(', ')} (default fx1)`;

async function patch(args: string[]): Promise<void> {
  const t = args.indexOf('--target');
  const target = (t >= 0 ? args.splice(t, 2)[1] : 'fx1') as TargetId;
  const [input, output] = args;
  if (!input || !output || !TARGET_IDS.includes(target)) {
    console.error(USAGE);
    process.exit(2);
  }
  let shown = '';
  const progress = (phase: Phase, done: number, total: number) => {
    const line = `${phase} ${Math.floor((done / total) * 100)} %`;
    if (line !== shown) process.stdout.write(`\r${(shown = line)}   `);
  };
  try {
    const r = await makeCard(input, output, target, progress);
    console.log(`\n${target}: ${output}\nSHA1 ${r.sha1}`);
  } catch (e) {
    if (!(e instanceof PatchError)) throw e;
    console.error(`\n${e.code}: ${e.message}${e.detail ? ` (${e.detail})` : ''}`);
    process.exit(1);
  }
}

async function ui(open: boolean): Promise<void> {
  const p = paths();
  await ensureRoot(p);
  const other = await running(p.server);
  if (other) {
    console.log(open ? 'The app is already running, opening it.' : `The app is already running at ${other.url}`);
    if (open) openOnComputer(other.url);
    return;
  }
  const staticDir = join(ROOT, 'dist', 'ui');
  if (!existsSync(join(staticDir, 'index.html'))) {
    console.error('The interface is not built yet. Start with "npm start".');
    process.exit(1);
  }
  const server = await startServer({ paths: p, staticDir, licensesFile: join(ROOT, 'dist', 'THIRD_PARTY_LICENSES.txt'), helper: helperFile(join(ROOT, 'src', 'helper')), dialogs: systemDialogs() });
  const forget = await noteRunning(p.server, 'browser', server.open);
  const stop = async () => {
    if (server.busy()) return console.log('\nA card is being made, quit once it is done.');
    await forget();
    await server.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void stop());
  console.log(`Running at ${server.open}\nQuit with Ctrl + C.`);
  if (open) openOnComputer(server.open);
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'patch') await patch(rest);
else if (cmd === 'ui') await ui(!rest.includes('--no-open'));
else {
  console.error(USAGE);
  process.exit(2);
}

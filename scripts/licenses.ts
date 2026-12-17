// Writes dist/THIRD_PARTY_LICENSES.txt: every package the app ships, with its license texts.
// Inputs: dist/ui-modules.json (written by the Vite plugin below) and the esbuild metafile of the desktop part.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');

// Vite plugin: notes which modules went into the page.
export function listModules() {
  return {
    name: 'list-modules',
    apply: 'build' as const,
    generateBundle(this: { getModuleIds(): IterableIterator<string> }) {
      mkdirSync(dist, { recursive: true });
      writeFileSync(join(dist, 'ui-modules.json'), JSON.stringify([...this.getModuleIds()]));
    },
  };
}

// ".../node_modules/@a/b/x.js" -> ".../node_modules/@a/b"
export function packageDir(file: string): string | undefined {
  const p = file.replace(/\\/g, '/').replace(/^\0/, '').split('?')[0]!;
  const at = p.lastIndexOf('/node_modules/');
  if (at < 0) return undefined;
  const [a, b] = p.slice(at + 14).split('/');
  return p.slice(0, at + 14) + (a!.startsWith('@') ? `${a}/${b}` : a);
}

function main(): void {
  const read = (f: string): string[] => (existsSync(join(dist, f)) ? JSON.parse(readFileSync(join(dist, f), 'utf8')) : []);
  const desktop = existsSync(join(dist, 'desktop-meta.json'))
    ? Object.keys((JSON.parse(readFileSync(join(dist, 'desktop-meta.json'), 'utf8')) as { inputs: object }).inputs).map((f) => resolve(root, f))
    : [];
  const dirs = new Set([...read('ui-modules.json'), ...desktop].map(packageDir).filter((d): d is string => !!d && existsSync(join(d, 'package.json'))));
  const blocks = [...dirs]
    .map((dir) => {
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name: string; version: string; license?: string };
      const files = readdirSync(dir).filter((n) => /^(licen[cs]e|copying|notice)/i.test(n)).sort();
      const texts = files.map((n) => readFileSync(join(dir, n), 'utf8').trim());
      return { id: `${pkg.name} ${pkg.version}`, license: pkg.license ?? 'unknown', texts: texts.length ? texts : ['(no license file in the package)'] };
    })
    .filter((b, i, all) => all.findIndex((x) => x.id === b.id) === i)
    .sort((a, b) => a.id.localeCompare(b.id));
  const rule = '='.repeat(80);
  const out = [
    'THIRD-PARTY SOFTWARE NOTICES',
    '',
    `Cactus Canyon Fix Patcher contains these ${blocks.length} open source packages. Electron and Chromium ship their own license files next to the app.`,
    ...blocks.flatMap((b) => ['', rule, b.id, `License: ${b.license}`, rule, '', ...b.texts.flatMap((x) => [x, ''])]),
  ];
  writeFileSync(join(dist, 'THIRD_PARTY_LICENSES.txt'), out.join('\n').trimEnd() + '\n');
  const missing = blocks.filter((b) => b.texts[0]!.startsWith('(no license'));
  console.log(`THIRD_PARTY_LICENSES.txt: ${blocks.length} packages${missing.length ? `, without license file: ${missing.map((b) => b.id).join(', ')}` : ''}`);
}

if (process.argv[1] === import.meta.filename) main();

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Form controls on a surface (card, alert, dialog) need variant="secondary", else they vanish in the night theme.
const SURFACE = /<(\/?)(Card|Alert|Modal\.Dialog|Surface)\b[^>]*?(\/?)>/g;
const CONTROL = /<(Input|TextArea|TextField|Select|Checkbox|CheckboxGroup|RadioGroup|SearchField|NumberField|ComboBox)(?![.\w])[^>]*>/g;

function offending(source: string): string[] {
  const opens: number[] = [];
  const closes: number[] = [];
  for (const m of source.matchAll(SURFACE)) if (!m[3]) (m[1] ? closes : opens).push(m.index);
  const onSurface = (at: number) => opens.filter((o) => o < at).length > closes.filter((c) => c < at).length;
  return [...source.matchAll(CONTROL)].filter((m) => onSurface(m.index) && !m[0].includes('variant="secondary"')).map((m) => m[0].slice(0, 60));
}

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.tsx') ? [join(dir, e.name)] : []));

describe('ui variants', () => {
  it('finds a control on a surface without the secondary variant', () => {
    expect(offending('<Card><Input value={a} /></Card><Input />')).toEqual(['<Input value={a} />']);
    expect(offending('<Alert><Select variant="secondary"></Select></Alert>')).toEqual([]);
  });
  it('gives every form control on a surface variant="secondary"', () => {
    for (const f of files(join(import.meta.dirname, '..', 'src', 'ui'))) expect(offending(readFileSync(f, 'utf8')), f).toEqual([]);
  });
});

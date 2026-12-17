import { describe, expect, it } from 'vitest';
import { TEXTS } from '../src/ui/texts.ts';

// every German text has the English shape: same keys, same list lengths, functions where English has one
const shape = (v: unknown): unknown =>
  typeof v === 'function' ? 'fn' : Array.isArray(v) ? v.map(shape) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)])) : typeof v;

describe('texts', () => {
  it('German has every English text', () => expect(shape(TEXTS.de)).toEqual(shape(TEXTS.en)));
});

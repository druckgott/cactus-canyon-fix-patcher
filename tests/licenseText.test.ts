import { describe, expect, it } from 'vitest';
import { reflow } from '../src/ui/licenseText.ts';

describe('license text', () => {
  it('joins the lines of a paragraph and keeps the structure', () => {
    const mit = [
      'MIT License',
      '',
      'Copyright (c) 2026 Someone',
      'Permission is hereby granted, free of charge, to any person obtaining a copy',
      'of this software.',
      '',
      '1. First point',
      '   goes on here.',
      '2. Second point',
      '- an item',
      '================',
      'next-package 1.0.0',
    ].join('\r\n');
    expect(reflow(mit)).toBe(
      [
        'MIT License',
        '',
        'Copyright (c) 2026 Someone',
        'Permission is hereby granted, free of charge, to any person obtaining a copy of this software.',
        '',
        '1. First point goes on here.',
        '2. Second point',
        '- an item',
        '================',
        'next-package 1.0.0',
      ].join('\n'),
    );
  });
  it('keeps package headers, headings and a copyright word inside a sentence', () => {
    const t = ['====', 'pkg 1.0.0', 'License: MIT', '====', '', 'PREAMBLE', 'The goals of', 'the license.', 'names after the', 'copyright statement.'].join('\n');
    expect(reflow(t)).toBe(['====', 'pkg 1.0.0', 'License: MIT', '====', '', 'PREAMBLE', 'The goals of the license. names after the copyright statement.'].join('\n'));
  });
  it('leaves indented code and empty text alone', () => {
    expect(reflow('a\n    indented code\nb')).toBe('a\n    indented code\nb');
    expect(reflow('')).toBe('');
  });
});

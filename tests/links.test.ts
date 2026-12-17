import { describe, expect, it } from 'vitest';
import { isOwnPage, isWebLink } from '../src/desktop/links.ts';
import { isNewer } from '../src/desktop/version.ts';

describe('links', () => {
  it('lets only web pages out', () => {
    expect(isWebLink('https://ko-fi.com/druckgott')).toBe(true);
    for (const u of ['file:///C:/Windows/System32/calc.exe', 'smb://x/y', 'javascript:alert(1)', 'ms-msdt:/id x', 'not a url']) expect(isWebLink(u)).toBe(false);
  });
  it('tells the own page by origin', () => {
    expect(isOwnPage('http://localhost:5000/#token=a', 'http://localhost:5000')).toBe(true);
    for (const u of ['http://localhost:5000@evil.example/', 'http://127.0.0.1:5000/', 'http://localhost:5001/']) expect(isOwnPage(u, 'http://localhost:5000')).toBe(false);
  });
  it('compares versions', () => {
    expect(isNewer('v1.0.1', '1.0.0')).toBe(true);
    expect(isNewer('v1.0.0', '1.0.0')).toBe(false);
    expect(isNewer('0.9.9', '1.0.0')).toBe(false);
    expect(isNewer('v1.0.0', 'v1.0.0-rc2')).toBe(true);
    expect(isNewer('v1.0.0-rc2', 'v1.0.0-rc1')).toBe(true);
    expect(isNewer('v1.0.0-rc1', 'v1.0.0')).toBe(false);
    expect(isNewer('v1.0.1-rc1', 'v1.0.0')).toBe(true);
  });
});

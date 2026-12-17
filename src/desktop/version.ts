// Whether release a is newer than b ("v1.2.0", "1.1.0", "v1.2.0-rc1"); a release candidate comes before its release.
export function isNewer(a: string, b: string): boolean {
  const n = (v: string) => {
    const [main = '', rc] = v.replace(/^v/, '').split(/-rc/i);
    const [x = 0, y = 0, z = 0] = main.split('.').map((s) => parseInt(s, 10) || 0);
    return [x, y, z, rc === undefined ? Infinity : parseInt(rc, 10) || 0];
  };
  const [x, y] = [n(a), n(b)];
  const i = x.findIndex((v, k) => v !== y[k]);
  return i >= 0 && x[i]! > y[i]!;
}

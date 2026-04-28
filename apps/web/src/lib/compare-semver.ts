function parseSemver(s: string): [number, number, number] {
  const parts = s.split('.');
  if (parts.length !== 3) {
    throw new Error(`Invalid semver (expected major.minor.patch): ${s}`);
  }
  const [major, minor, patch] = parts.map((p) => Number.parseInt(p, 10));
  if ([major, minor, patch].some((n) => Number.isNaN(n))) {
    throw new Error(`Invalid semver: ${s}`);
  }
  return [major, minor, patch];
}

/** True if `a` is strictly greater than `b` (major.minor.patch). */
export function semverGt(a: string, b: string): boolean {
  const [ma, ia, pa] = parseSemver(a);
  const [mb, ib, pb] = parseSemver(b);
  if (ma !== mb) return ma > mb;
  if (ia !== ib) return ia > ib;
  return pa > pb;
}

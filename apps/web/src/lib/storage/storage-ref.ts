/**
 * Supabase Storage references — relative `bucket/path` strings that survive
 * tunnel rotation, env changes, and prod/dev switches. Stored in DB instead
 * of absolute URLs; resolved to absolute URLs only at the rendering boundary.
 *
 * Why : public storage URLs embed the host (local Supabase, cloudflared
 * tunnel, prod project URL). Storing the absolute URL means every host
 * rotation orphans every row that referenced it. Storing a ref keeps the
 * DB clean and decouples persistence from network topology.
 */
import 'server-only';

const STORAGE_PATH_PREFIX = '/storage/v1/object/public/';

/**
 * Extract `<bucket>/<path>` from any Supabase Storage public URL.
 * Returns `null` if `url` is not a recognisable storage URL — callers
 * decide whether that's an error or a passthrough (third-party images).
 */
export function toStorageRef(url: string): string | null {
  if (!url) return null;
  const idx = url.indexOf(STORAGE_PATH_PREFIX);
  if (idx < 0) return null;
  const tail = url.slice(idx + STORAGE_PATH_PREFIX.length);
  // Strip query (e.g. ?token=…) — refs are pure bucket/path.
  const q = tail.indexOf('?');
  const clean = q >= 0 ? tail.slice(0, q) : tail;
  return clean.length > 0 ? clean : null;
}

/**
 * A ref looks like `bucket/path/to/file.ext` — no scheme, no leading slash.
 * Anything containing `://` or starting with `data:` is NOT a ref.
 */
export function isStorageRef(value: string): boolean {
  if (!value) return false;
  if (value.includes('://')) return false;
  if (value.startsWith('data:')) return false;
  if (value.startsWith('/')) return false;
  return value.includes('/');
}

/**
 * Reconstruct an absolute URL from a ref. Passthrough for values that are
 * already absolute (`http(s)://`, `data:`) — this is what makes the read
 * path backwards-compatible with rows written before the migration.
 */
export function resolveStorageUrl(value: string | null | undefined): string | null {
  if (value == null || value === '') return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('data:')) return value;
  if (!isStorageRef(value)) return value;
  const base = storageBaseUrl();
  return `${base}${STORAGE_PATH_PREFIX}${value}`;
}

function storageBaseUrl(): string {
  const override = process.env.STORAGE_PUBLIC_BASE_URL?.replace(/\/$/, '');
  if (override) return override;
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '');
  if (!supabase) {
    throw new Error(
      'resolveStorageUrl: NEXT_PUBLIC_SUPABASE_URL et STORAGE_PUBLIC_BASE_URL absents.',
    );
  }
  return supabase;
}

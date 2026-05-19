/**
 * Materialise any image input into a publicly-fetchable absolute HTTPS URL
 * suitable for handing to an external AI provider (BytePlus ARK / Seedance,
 * Replicate, xAI Grok, Gemini Vision, …).
 *
 * Strategy :
 *   - `http(s)://` URLs pass through unchanged.
 *   - `data:` URLs are uploaded to the bucket, then resolved.
 *   - Storage refs (`bucket/path`) are resolved to absolute URLs.
 *   - Anything else is rejected.
 *
 * NOTE : for **DB persistence**, call `uploadToStorage` directly — that
 * returns a relative ref which is what we want to store. This helper is
 * specifically for the "I need an absolute URL right now to call a third
 * party" path.
 */

import 'server-only';

import { resolveStorageUrl, isStorageRef } from '@/lib/storage/storage-ref';
import {
  uploadToStorage,
  type UploadToStorageOptions,
} from '@/lib/storage/upload-to-storage';

export type EnsureHttpsUrlOptions = UploadToStorageOptions;

export async function ensureHttpsUrl(
  url: string,
  opts: EnsureHttpsUrlOptions = {},
): Promise<string> {
  if (!url) throw new Error('ensureHttpsUrl: empty url');
  if (/^https?:\/\//i.test(url)) return url;
  if (isStorageRef(url)) {
    const resolved = resolveStorageUrl(url);
    if (!resolved) throw new Error('ensureHttpsUrl: ref resolution failed.');
    return guardLocalHost(resolved);
  }
  if (!url.startsWith('data:')) {
    throw new Error(
      `ensureHttpsUrl: unsupported scheme (got ${url.slice(0, 16)}…). Expected http(s)://, data:, or storage ref.`,
    );
  }
  const ref = await uploadToStorage(url, opts);
  const resolved = resolveStorageUrl(ref);
  if (!resolved) throw new Error('ensureHttpsUrl: ref resolution failed.');
  return guardLocalHost(resolved);
}

/**
 * Third-party providers (BytePlus ARK, Replicate, xAI…) can't reach a local
 * Supabase host. We surface a clear error rather than letting the call fail
 * server-side with an opaque fetch error.
 */
function guardLocalHost(absoluteUrl: string): string {
  if (/^https?:\/\/(127\.0\.0\.1|localhost|0\.0\.0\.0)/i.test(absoluteUrl)) {
    throw new Error(
      'ensureHttpsUrl: Supabase Storage est local (' +
        absoluteUrl +
        ') donc inaccessible depuis les serveurs IA. ' +
        'Lance un tunnel (ex: cloudflared tunnel --url http://127.0.0.1:54321) et pose ' +
        'STORAGE_PUBLIC_BASE_URL=<url-tunnel> dans .env.local, ' +
        'ou bascule sur un Supabase remote.',
    );
  }
  return absoluteUrl;
}

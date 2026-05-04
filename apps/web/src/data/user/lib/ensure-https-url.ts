/**
 * Materialise a data URL into a publicly-fetchable HTTPS URL.
 *
 * Why : some video providers (BytePlus ModelArk / Seedance, Replicate, …)
 * only accept HTTPS URLs as input. The rest of our pipeline stores images
 * as `data:image/...;base64,...` URLs (Phase 1 keyframes, catalog ref
 * photos, edited variants). Without this bridge step, those data URLs
 * would crash the provider call.
 *
 * Strategy :
 *   - HTTPS / HTTP URLs pass through unchanged.
 *   - Data URLs get uploaded to the `transient-uploads` Supabase bucket
 *     (per-user folder) and we return the public URL.
 *   - Anything else (bare blob:, file://, …) is rejected with an error
 *     the caller can show to the user.
 *
 * Lifecycle : objects in the bucket are NOT cached — we always upload a
 * fresh copy on every call. A scheduled cleanup can prune > 24h objects
 * to keep storage costs negligible.
 */

import 'server-only';

import { createSupabaseClient } from '@/supabase-clients/server';

export interface EnsureHttpsUrlOptions {
  /** Folder prefix inside the bucket. Defaults to the authenticated user's
   *  id when available, falls back to 'shared' otherwise. */
  ownerId?: string;
  /** Filename hint, used to make the object name human-readable. The real
   *  name is `<ownerId>/<hint>-<timestamp>.<ext>`. */
  filenameHint?: string;
}

const BUCKET = 'transient-uploads';

export async function ensureHttpsUrl(
  url: string,
  opts: EnsureHttpsUrlOptions = {},
): Promise<string> {
  if (!url) throw new Error('ensureHttpsUrl: empty url');
  if (/^https?:\/\//i.test(url)) return url;
  if (!url.startsWith('data:')) {
    throw new Error(
      `ensureHttpsUrl: unsupported scheme (got ${url.slice(0, 16)}…). Expected http(s):// or data:.`,
    );
  }

  const match = url.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error('ensureHttpsUrl: malformed data URL.');
  }
  const mime = match[1];
  const buf = Buffer.from(match[2], 'base64');
  const ext = extFromMime(mime);

  const supabase = await createSupabaseClient();
  // Owner folder : auth user id, or 'shared' if running with a service role
  // outside of a request context.
  let owner = opts.ownerId;
  if (!owner) {
    const { data } = await supabase.auth.getUser();
    owner = data.user?.id ?? 'shared';
  }
  const hint = (opts.filenameHint ?? 'image')
    .replace(/[^a-z0-9_-]/gi, '_')
    .slice(0, 40);
  const objectPath = `${owner}/${hint}-${Date.now()}-${randomSuffix()}.${ext}`;

  const { error: upErr } = await supabase.storage
    .from(BUCKET)
    .upload(objectPath, buf, {
      contentType: mime,
      upsert: false,
    });
  if (upErr) {
    throw new Error(`ensureHttpsUrl: upload failed (${upErr.message}).`);
  }

  // Public bucket → getPublicUrl is sync + signature-free.
  const { data: pub } = supabase.storage
    .from(BUCKET)
    .getPublicUrl(objectPath);
  if (!pub?.publicUrl) {
    throw new Error('ensureHttpsUrl: missing publicUrl after upload.');
  }

  return rewritePublicUrl(pub.publicUrl);
}

/**
 * When the project's Supabase URL is local (`http://127.0.0.1:54321`,
 * `http://localhost:...`), the URL returned by `getPublicUrl` is NOT
 * reachable from third-party providers (BytePlus ARK / xAI / Replicate).
 * We rewrite the host to `STORAGE_PUBLIC_BASE_URL` when set — typically
 * a tunnel URL (ngrok / cloudflared) the user runs in dev so providers
 * can fetch local Storage objects.
 *
 * In production (remote Supabase), the URL is already public and we
 * return it unchanged.
 */
function rewritePublicUrl(rawUrl: string): string {
  const override = process.env.STORAGE_PUBLIC_BASE_URL?.replace(/\/$/, '');
  if (!override) {
    if (/^https?:\/\/(127\.0\.0\.1|localhost|0\.0\.0\.0)/i.test(rawUrl)) {
      throw new Error(
        'ensureHttpsUrl: Supabase Storage est local (' +
          rawUrl +
          ') donc inaccessible depuis les serveurs IA. ' +
          'Lance un tunnel (ex: ngrok http 54321) et pose ' +
          'STORAGE_PUBLIC_BASE_URL=<url-tunnel> dans .env.local, ' +
          'ou bascule sur un Supabase remote.',
      );
    }
    return rawUrl;
  }
  // Replace the origin (proto://host[:port]) with the override; keep the
  // path / query intact so /storage/v1/object/public/... still resolves.
  try {
    const u = new URL(rawUrl);
    const o = new URL(override);
    u.protocol = o.protocol;
    u.host = o.host; // includes port if any
    u.port = o.port;
    return u.toString();
  } catch {
    return rawUrl;
  }
}

function extFromMime(mime: string): string {
  switch (mime.toLowerCase()) {
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    default:
      return 'bin';
  }
}

function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 8);
}

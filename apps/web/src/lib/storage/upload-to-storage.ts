/**
 * Upload a base64 data URL to Supabase Storage and return a relative
 * `bucket/path` ref. The ref is what we persist in the DB — never the
 * absolute URL (see `storage-ref.ts` for rationale).
 *
 * For the "I need an absolute HTTPS URL to hand to an AI provider" use case,
 * use `ensureHttpsUrl` (data/user/lib/ensure-https-url.ts) which wraps this
 * helper + `resolveStorageUrl`.
 */
import 'server-only';

import { createSupabaseClient } from '@/supabase-clients/server';

export interface UploadToStorageOptions {
  /** Folder prefix inside the bucket. Defaults to the authenticated user's
   *  id when available, falls back to 'shared' otherwise. */
  ownerId?: string;
  /** Filename hint, used to make the object name human-readable. The real
   *  name is `<ownerId>/<hint>-<timestamp>-<rand>.<ext>`. */
  filenameHint?: string;
  /** Bucket name. Defaults to 'transient-uploads'. */
  bucket?: string;
}

const DEFAULT_BUCKET = 'transient-uploads';

/**
 * Upload a `data:` URL to the configured bucket and return the storage ref
 * (`<bucket>/<path>`). Throws on malformed input.
 */
export async function uploadToStorage(
  dataUrl: string,
  opts: UploadToStorageOptions = {},
): Promise<string> {
  if (!dataUrl) throw new Error('uploadToStorage: empty data URL');
  if (!dataUrl.startsWith('data:')) {
    throw new Error(
      `uploadToStorage: expected data: URL (got ${dataUrl.slice(0, 16)}…).`,
    );
  }
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) throw new Error('uploadToStorage: malformed data URL.');

  const mime = match[1];
  const buf = Buffer.from(match[2], 'base64');
  const ext = extFromMime(mime);

  const supabase = await createSupabaseClient();
  let owner = opts.ownerId;
  if (!owner) {
    const { data } = await supabase.auth.getUser();
    owner = data.user?.id ?? 'shared';
  }
  const hint = (opts.filenameHint ?? 'image')
    .replace(/[^a-z0-9_-]/gi, '_')
    .slice(0, 40);
  const bucket = opts.bucket ?? DEFAULT_BUCKET;
  const objectPath = `${owner}/${hint}-${Date.now()}-${randomSuffix()}.${ext}`;

  const { error } = await supabase.storage
    .from(bucket)
    .upload(objectPath, buf, { contentType: mime, upsert: false });
  if (error) {
    throw new Error(`uploadToStorage: upload failed (${error.message}).`);
  }

  return `${bucket}/${objectPath}`;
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
    case 'video/mp4':
      return 'mp4';
    case 'video/webm':
      return 'webm';
    default:
      return 'bin';
  }
}

function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 8);
}

/**
 * Universal "make this a storage ref" converter for write paths.
 *
 *   data:…           → uploaded to the bucket, ref returned.
 *   bucket/path      → returned as-is (already a ref).
 *   https://…/storage/v1/object/public/bucket/path[?…]
 *                    → host stripped, returned as a ref.
 *   https://…(other) → returned unchanged (third-party hot-linked image).
 *   null/''          → null.
 *
 * Use this anywhere we're about to write a URL-shaped value into the DB
 * so the row survives host changes (tunnel rotation, prod/dev switch).
 */
import 'server-only';

import { isStorageRef, toStorageRef } from './storage-ref';
import {
  uploadToStorage,
  type UploadToStorageOptions,
} from './upload-to-storage';

export async function materialiseRef(
  value: string | null | undefined,
  opts: UploadToStorageOptions = {},
): Promise<string | null> {
  if (value == null || value === '') return null;
  if (value.startsWith('data:')) {
    return uploadToStorage(value, opts);
  }
  if (/^https?:\/\//i.test(value)) {
    return toStorageRef(value) ?? value;
  }
  if (isStorageRef(value)) return value;
  return value;
}

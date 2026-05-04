-- Migration: public bucket for transient-storage image uploads.
--
-- Why : some providers (BytePlus ModelArk / Seedance) only accept
-- publicly-reachable HTTPS URLs as input — they reject base64 data URLs.
-- The rest of the project stores images as data URLs (Phase 1 keyframes,
-- character refs, etc.) so we need a side path that materialises a data
-- URL into an HTTPS URL just-in-time before the provider call.
--
-- Lifecycle: objects in this bucket are short-lived (we re-upload from
-- the source data URL on every call rather than caching). A scheduled
-- job can prune anything older than ~24h to keep storage costs flat.
--
-- Access: public READ (so any HTTPS provider can fetch), authenticated
-- WRITE only.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'transient-uploads',
  'transient-uploads',
  true,
  20 * 1024 * 1024,
  ARRAY['image/jpeg','image/jpg','image/png','image/webp']::text[]
)
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Authenticated users can upload to their own folder (id-prefixed). The
-- folder is the user's auth.uid() so we get per-user isolation cheaply.
CREATE POLICY "transient-uploads write own folder"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'transient-uploads'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Same authenticated users can also DELETE their own folder (cleanup).
CREATE POLICY "transient-uploads delete own folder"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'transient-uploads'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Public read — the bucket is already public=true above, but the explicit
-- SELECT policy is required for storage.objects RLS to allow GET.
CREATE POLICY "transient-uploads public read"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'transient-uploads');

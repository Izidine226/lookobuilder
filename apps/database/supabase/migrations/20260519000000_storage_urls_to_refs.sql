-- Migrate catalog image URLs from absolute (host + /storage/v1/object/public/...)
-- to relative `<bucket>/<path>` refs. The app resolves refs to absolute URLs
-- at render time via `resolveStorageUrl`, so rows stay valid across tunnel
-- rotations and prod/dev host changes.
--
-- Idempotent: rows that already store a ref (no scheme) are left alone.
-- Scope: catalog columns only (characters, locations). Scene / shot / video
-- URL fields are out of scope for this pass — they'll be migrated in a
-- follow-up once the corresponding read sites are updated to resolve refs.

UPDATE characters
SET image_url = substring(image_url FROM '/storage/v1/object/public/(.*)')
WHERE image_url ~ '^https?://.*/storage/v1/object/public/';

UPDATE locations
SET image_url = substring(image_url FROM '/storage/v1/object/public/(.*)')
WHERE image_url ~ '^https?://.*/storage/v1/object/public/';

-- Strip any trailing query string (signed-URL artefacts, cache busters).
UPDATE characters
SET image_url = split_part(image_url, '?', 1)
WHERE image_url IS NOT NULL
  AND image_url NOT LIKE '%://%'
  AND image_url LIKE '%?%';

UPDATE locations
SET image_url = split_part(image_url, '?', 1)
WHERE image_url IS NOT NULL
  AND image_url NOT LIKE '%://%'
  AND image_url LIKE '%?%';

-- Kling Element Library — pin a server-side element id on each catalog
-- entry. When set, the Omni provider sends the asset via `element_list`
-- (cached visual embedding) instead of re-uploading the photo as a raw
-- URL ref each time.
--
-- BIGINT (Postgres) maps cleanly to Kling's `long` element_id.

ALTER TABLE public.characters
  ADD COLUMN IF NOT EXISTS kling_element_id BIGINT NULL,
  ADD COLUMN IF NOT EXISTS kling_element_synced_at TIMESTAMPTZ NULL;

ALTER TABLE public.locations
  ADD COLUMN IF NOT EXISTS kling_element_id BIGINT NULL,
  ADD COLUMN IF NOT EXISTS kling_element_synced_at TIMESTAMPTZ NULL;

COMMENT ON COLUMN public.characters.kling_element_id IS
  'Kling Element Library id (multi_image_element). When NULL the photo is sent as a URL ref instead.';
COMMENT ON COLUMN public.locations.kling_element_id IS
  'Kling Element Library id (multi_image_element). When NULL the photo is sent as a URL ref instead.';

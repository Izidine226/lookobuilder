-- Migration: per-scene keyframe (image-clé).
--
-- Workflow split: first generate a still keyframe per scene (Nano Banana
-- Pro), let the user validate it, then use that keyframe as the source for
-- the Kling image-to-video job. This is the cheap visual checkpoint before
-- spending video credits.
--
-- Storage choices:
--   - image_url      : the FINAL chosen variant URL (data URL or remote).
--   - image_variants : jsonb array of {url, createdAt} for quick re-pick.
--   - image_status   : idle | generating | ready | error.
--   - image_error    : last error message, surfaced to the UI.

DO $$ BEGIN
  CREATE TYPE public.scene_image_status AS ENUM (
    'idle',
    'generating',
    'ready',
    'error'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE public.scenes
  ADD COLUMN IF NOT EXISTS image_url text,
  ADD COLUMN IF NOT EXISTS image_status public.scene_image_status NOT NULL DEFAULT 'idle',
  ADD COLUMN IF NOT EXISTS image_variants jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS image_error text;

-- Migration: Projects feature
--
-- 1. series.story — raw narrative typed by the user at project creation.
--    Gemini decomposes it into scenes. Kept verbatim so users can
--    re-decompose later without losing the original.
--
-- 2. image_url on characters / locations / props — per-entity reference
--    photo. Needed by the /projects/[id] hub where the user uploads a
--    photo for each character and location to keep visual consistency
--    across scenes (Nano Banana Pro / Kling Omni reference).

ALTER TABLE public.series
  ADD COLUMN IF NOT EXISTS story text NOT NULL DEFAULT '';

ALTER TABLE public.characters
  ADD COLUMN IF NOT EXISTS image_url text;

ALTER TABLE public.locations
  ADD COLUMN IF NOT EXISTS image_url text;

ALTER TABLE public.props
  ADD COLUMN IF NOT EXISTS image_url text;

-- Migration: per-scene start + end keyframes (Kling start_image + image_tail).
--
-- Replace the single "image-clé" with two reference frames:
--   • start : opening still of the scene (Kling `image`).
--   • end   : closing still of the scene  (Kling `image_tail`).
-- Plus a new free-text `action_plan` column where the user describes the
-- camera plan (e.g. "gros plan portefeuille → visage de Marie → réaction de
-- Paul"). That text becomes the motion prompt fed to Kling so it interpolates
-- between the two frames in the way the user wants.
--
-- Backfill: existing scenes have a single `image_url` + variants. We copy
-- those into the `start_*` columns so currently-validated scenes keep their
-- keyframe usable as the opening frame. The user must generate / pick an
-- end frame manually before Phase 2 unlocks (intentional — old scenes can't
-- magically infer an ending).
--
-- The legacy `image_url` / `image_status` / `image_variants` / `image_hint`
-- / `image_error` columns are kept on the table for now (no DROP) so any
-- in-flight code paths keep working until the loader migration is shipped.

ALTER TABLE public.scenes
  ADD COLUMN IF NOT EXISTS start_image_url text,
  ADD COLUMN IF NOT EXISTS start_image_status public.scene_image_status NOT NULL DEFAULT 'idle',
  ADD COLUMN IF NOT EXISTS start_image_variants jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS start_image_hint text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS start_image_error text,
  ADD COLUMN IF NOT EXISTS end_image_url text,
  ADD COLUMN IF NOT EXISTS end_image_status public.scene_image_status NOT NULL DEFAULT 'idle',
  ADD COLUMN IF NOT EXISTS end_image_variants jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS end_image_hint text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS end_image_error text,
  ADD COLUMN IF NOT EXISTS action_plan text NOT NULL DEFAULT '';

-- Backfill: legacy image becomes the start frame for scenes that already
-- have a validated keyframe. End frame stays empty — user picks it later.
UPDATE public.scenes
SET
  start_image_url = COALESCE(start_image_url, image_url),
  start_image_status = CASE
    WHEN start_image_status = 'idle' AND image_url IS NOT NULL THEN 'ready'::public.scene_image_status
    ELSE start_image_status
  END,
  start_image_variants = CASE
    WHEN start_image_variants = '[]'::jsonb THEN COALESCE(image_variants, '[]'::jsonb)
    ELSE start_image_variants
  END,
  start_image_hint = CASE
    WHEN start_image_hint = '' THEN COALESCE(image_hint, '')
    ELSE start_image_hint
  END,
  start_image_error = COALESCE(start_image_error, image_error)
WHERE image_url IS NOT NULL OR image_variants <> '[]'::jsonb;

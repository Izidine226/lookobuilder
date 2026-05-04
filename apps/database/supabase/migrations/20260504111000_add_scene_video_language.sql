-- Migration: add video_language to scenes to control translation/lip-sync
-- Default is 'en' as requested.

ALTER TABLE public.scenes
ADD COLUMN video_language text NOT NULL DEFAULT 'en';

COMMENT ON COLUMN public.scenes.video_language IS 'Language of the scene dialogue (fr, en...) used for lip-sync and deciding whether to skip translation.';

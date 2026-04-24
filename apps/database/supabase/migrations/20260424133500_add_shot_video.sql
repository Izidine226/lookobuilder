-- Migration: shot animation columns
--
-- The image-to-video flow attaches ONE animation clip to the user's
-- selected shot variant. We store it on the shot row directly rather
-- than on shot_variants so swapping the chosen variant mid-workflow
-- doesn't silently orphan a video.
--
-- video_provider is kept free-form ("kling", "runway", ...) so the
-- agnostic layer can evolve without extra migrations.
-- video_status mirrors the shot_status enum shape without coupling.

DO $$ BEGIN
  CREATE TYPE public.shot_video_status AS ENUM ('idle', 'queued', 'processing', 'ready', 'error');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE public.shots
  ADD COLUMN IF NOT EXISTS video_url text,
  ADD COLUMN IF NOT EXISTS video_status public.shot_video_status NOT NULL DEFAULT 'idle',
  ADD COLUMN IF NOT EXISTS video_provider text,
  ADD COLUMN IF NOT EXISTS video_job_id text,
  ADD COLUMN IF NOT EXISTS video_error text;

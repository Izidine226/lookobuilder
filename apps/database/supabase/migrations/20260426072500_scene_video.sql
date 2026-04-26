-- Migration: per-scene video (Phase 2 — image-to-video via Kling).
--
-- The user validates the keyframe (Phase 1) then animates that frame into
-- a short clip (Phase 2). We reuse the existing `shot_video_status` enum
-- so scenes and shots speak the same vocabulary.
--
-- video_url       : final clip URL once the provider is done.
-- video_status    : idle | queued | processing | ready | error.
-- video_provider  : free-form ('kling', 'runway', ...).
-- video_job_id    : provider-side task id for polling / audit.
-- video_error     : last error message surfaced to the UI.

ALTER TABLE public.scenes
  ADD COLUMN IF NOT EXISTS video_url text,
  ADD COLUMN IF NOT EXISTS video_status public.shot_video_status NOT NULL DEFAULT 'idle',
  ADD COLUMN IF NOT EXISTS video_provider text,
  ADD COLUMN IF NOT EXISTS video_job_id text,
  ADD COLUMN IF NOT EXISTS video_error text;

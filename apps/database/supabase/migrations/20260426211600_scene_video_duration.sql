-- Migration: persist the duration the user picked for each Kling video so
-- the subtitle file (SRT/VTT) can be regenerated client-side from the
-- exact (dialogue, duration) pair that was submitted.
--
-- Without this column we could only guess at the duration after the fact,
-- and any change to the picker default would silently shift the subtitle
-- timings out of sync with the audio.

ALTER TABLE public.scenes
  ADD COLUMN IF NOT EXISTS video_duration_seconds integer;

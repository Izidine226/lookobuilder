-- Migration: video trim window per scene.
--
-- User report (2026-04-30): "des fois l'IA génère trop de vidéo et je n'ai
-- pas besoin du reste — je veux pouvoir dire où la vidéo doit s'arrêter."
--
-- We do NOT re-encode the MP4 on disk (would require ffmpeg in the runtime
-- + a transcoding queue). Instead we persist a logical [start, end] window
-- and every consumer respects it: the player clamps playback, the subtitle
-- exporter trims its timeline, and the "last frame" extractor seeks to
-- end_seconds instead of duration. Future export pipelines can run a real
-- cut server-side using these boundaries as input.
--
-- Both columns are NULL by default = no trim, full clip plays.

ALTER TABLE public.scenes
  ADD COLUMN IF NOT EXISTS video_start_seconds numeric(6, 3),
  ADD COLUMN IF NOT EXISTS video_end_seconds numeric(6, 3);

-- Defensive: a non-null end MUST be greater than the start (or 0 when
-- start is null). Keeps obviously-broken rows out of the system.
ALTER TABLE public.scenes
  ADD CONSTRAINT scenes_video_trim_window_check
  CHECK (
    video_end_seconds IS NULL
    OR video_end_seconds > COALESCE(video_start_seconds, 0)
  );

-- Migration: per-scene voice-over (Phase 3 — TTS via ElevenLabs).
--
-- The scene already has `dialogue` (text). This migration tracks the
-- generated audio render so the user can:
--   1. Pick a voice (per-scene for MVP, per-character later).
--   2. Render the dialogue into an MP3 via ElevenLabs.
--   3. Play it alongside the Kling video to preview the final mix.
--
-- audio_url stores either a data URL (MVP) or a remote URL (when we move
-- to Supabase storage). audio_status follows the same pipeline pattern as
-- the image / video columns for UI consistency.

DO $$ BEGIN
  CREATE TYPE public.scene_audio_status AS ENUM (
    'idle',
    'generating',
    'ready',
    'error'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE public.scenes
  ADD COLUMN IF NOT EXISTS audio_url text,
  ADD COLUMN IF NOT EXISTS audio_status public.scene_audio_status NOT NULL DEFAULT 'idle',
  ADD COLUMN IF NOT EXISTS audio_error text,
  ADD COLUMN IF NOT EXISTS voice_id text;

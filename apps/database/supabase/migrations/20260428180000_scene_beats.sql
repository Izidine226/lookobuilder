-- Migration: scenes.opening_beat_seconds / closing_beat_seconds — silent
-- holds at the start and end of a scene that the dialogue timeline must
-- reserve so the Kling motion prompt asks for explicit dead time.
--
-- Why: without these, the dialogue timeline fills the entire scene duration
-- and Kling cuts immediately on the last word — videos chain back-to-back
-- with no breathing room. The continuity adapter (and decomposer) decide
-- the beats based on narrative context (heavy line at end of N-1 → opening
-- reaction beat in N; reveal at end of N → closing held silence).
--
-- Units: seconds, capped to 0–3.0s (anything longer should be a separate
-- scene, not a beat). Defaults to 0 so existing scenes keep current
-- behavior until re-adapted.

ALTER TABLE public.scenes
  ADD COLUMN IF NOT EXISTS opening_beat_seconds numeric(3,1) NOT NULL DEFAULT 0
    CHECK (opening_beat_seconds >= 0 AND opening_beat_seconds <= 3),
  ADD COLUMN IF NOT EXISTS closing_beat_seconds numeric(3,1) NOT NULL DEFAULT 0
    CHECK (closing_beat_seconds >= 0 AND closing_beat_seconds <= 3);

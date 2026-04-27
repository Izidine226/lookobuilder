-- Migration: scenes.image_hint — extra visual notes the user feeds into the
-- Phase 1 keyframe generator without polluting the action / dialogue fields.
--
-- Use case: the user wants to iterate on a keyframe without rewriting the
-- whole action ("plus triste", "lumière dorée du soir", "plan large",
-- "Marie regarde Paul"). Persisted per scene so re-running Phase 1 keeps
-- the hint by default.

ALTER TABLE public.scenes
  ADD COLUMN IF NOT EXISTS image_hint text NOT NULL DEFAULT '';

-- Migration: explicit ordering for scenes within an episode.
--
-- User report: 'la génération de l'épisode ne suit pas l'ordre
-- chronologique'. Cause: bulk inserts via Supabase write rows in parallel,
-- so created_at doesn't reliably preserve the array order the LLM
-- decomposer returned. Sorting by created_at then yields a shuffled
-- timeline.
--
-- Fix: a real order_index column scoped per (episode_id). New inserts set
-- it explicitly; existing rows are backfilled from their current
-- created_at order (so the display doesn't change for projects that
-- happen to be already correct). Users can re-order from the UI.

ALTER TABLE public.scenes
  ADD COLUMN IF NOT EXISTS order_index integer NOT NULL DEFAULT 0;

-- Backfill: order existing scenes within each episode by created_at.
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY episode_id
      ORDER BY created_at, id
    ) AS rn
  FROM public.scenes
)
UPDATE public.scenes s
SET order_index = ranked.rn
FROM ranked
WHERE s.id = ranked.id;

CREATE INDEX IF NOT EXISTS idx_scenes_episode_order
  ON public.scenes(episode_id, order_index);

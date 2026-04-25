-- Migration: scene becomes the unit of edition.
--
-- - series.style : project-wide visual style preset id ('vlog', 'cinema-35mm'…),
--   used by the LLM enricher to rewrite scenes consistently.
-- - scenes.action / scenes.dialogue : explicit split. The legacy `script`
--   column stays as the source-of-truth narrative blob; action+dialogue are
--   the editable, structured fields the user works with.
-- - Backfill : copy script into dialogue so existing scenes don't lose
--   content. Action stays empty — the user (or LLM) fills it.

ALTER TABLE public.series
  ADD COLUMN IF NOT EXISTS style text NOT NULL DEFAULT 'natural';

ALTER TABLE public.scenes
  ADD COLUMN IF NOT EXISTS action text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS dialogue text NOT NULL DEFAULT '';

UPDATE public.scenes
SET dialogue = COALESCE(script, '')
WHERE dialogue = '' AND COALESCE(script, '') <> '';

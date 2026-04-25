-- Migration: introduce the Episode layer between series (project) and scenes.
--
-- Hierarchy: Project (= series) → Episode → Scene → Shot
--
-- Backfill strategy: every existing series gets one default "Épisode 1" and
-- all its current scenes are attached to it. After backfill, scenes.episode_id
-- becomes NOT NULL so the FK invariant holds going forward.

-- ------------------------------------------------------------------
-- 1. episodes table
-- ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.episodes (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  series_id uuid NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'Épisode',
  order_index integer NOT NULL DEFAULT 1,
  recap text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_episodes_series_id ON public.episodes(series_id);
CREATE INDEX IF NOT EXISTS idx_episodes_owner_id ON public.episodes(owner_id);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_episodes_series_order
  ON public.episodes(series_id, order_index);

CREATE TRIGGER trg_episodes_owner BEFORE INSERT ON public.episodes
  FOR EACH ROW EXECUTE FUNCTION public.set_owner_id_from_auth();
CREATE TRIGGER trg_episodes_updated BEFORE UPDATE ON public.episodes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.episodes ENABLE ROW LEVEL SECURITY;
CREATE POLICY episodes_select ON public.episodes FOR SELECT USING (auth.uid() = owner_id);
CREATE POLICY episodes_insert ON public.episodes FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY episodes_update ON public.episodes FOR UPDATE USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE POLICY episodes_delete ON public.episodes FOR DELETE USING (auth.uid() = owner_id);

-- ------------------------------------------------------------------
-- 2. scenes.episode_id (nullable first, backfill, then NOT NULL)
-- ------------------------------------------------------------------
ALTER TABLE public.scenes
  ADD COLUMN IF NOT EXISTS episode_id uuid REFERENCES public.episodes(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_scenes_episode_id ON public.scenes(episode_id);

-- Backfill: one default episode per series, attach all scenes.
INSERT INTO public.episodes (series_id, owner_id, title, order_index)
SELECT s.id, s.owner_id, 'Épisode 1', 1
FROM public.series s
WHERE NOT EXISTS (
  SELECT 1 FROM public.episodes e WHERE e.series_id = s.id
);

UPDATE public.scenes sc
SET episode_id = e.id
FROM public.episodes e
WHERE e.series_id = sc.series_id
  AND sc.episode_id IS NULL;

ALTER TABLE public.scenes
  ALTER COLUMN episode_id SET NOT NULL;

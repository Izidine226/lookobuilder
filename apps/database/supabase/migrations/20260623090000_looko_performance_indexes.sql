-- LOOKO performance indexes.
--
-- These indexes target the hot paths used by the project and scene editors:
-- loading an episode's scene rail, loading project catalogs, and rendering
-- episode/project overviews. They are additive only and do not alter data.

CREATE INDEX IF NOT EXISTS idx_scenes_episode_order_created
  ON public.scenes(episode_id, order_index, created_at);

CREATE INDEX IF NOT EXISTS idx_scenes_series_episode_order
  ON public.scenes(series_id, episode_id, order_index);

CREATE INDEX IF NOT EXISTS idx_characters_series_created
  ON public.characters(series_id, created_at);

CREATE INDEX IF NOT EXISTS idx_locations_series_created
  ON public.locations(series_id, created_at);

CREATE INDEX IF NOT EXISTS idx_episodes_series_order
  ON public.episodes(series_id, order_index);


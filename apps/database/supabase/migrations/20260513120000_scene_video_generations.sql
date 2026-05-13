-- Append-only history of successful scene video renders. Enables per-scene
-- version picker and project-wide catalog (filter by series_id).

CREATE TABLE IF NOT EXISTS public.scene_video_generations (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  scene_id uuid NOT NULL REFERENCES public.scenes(id) ON DELETE CASCADE,
  series_id uuid NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  video_url text NOT NULL,
  video_provider text,
  video_job_id text,
  duration_seconds integer,
  created_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_scene_video_generations_scene_created
  ON public.scene_video_generations(scene_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_scene_video_generations_series_created
  ON public.scene_video_generations(series_id, created_at DESC);

CREATE TRIGGER trg_scene_video_generations_owner
  BEFORE INSERT ON public.scene_video_generations
  FOR EACH ROW EXECUTE FUNCTION public.set_owner_id_from_auth();

ALTER TABLE public.scene_video_generations ENABLE ROW LEVEL SECURITY;

CREATE POLICY scene_video_generations_select
  ON public.scene_video_generations FOR SELECT
  USING (auth.uid() = owner_id);

CREATE POLICY scene_video_generations_insert
  ON public.scene_video_generations FOR INSERT
  WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY scene_video_generations_delete
  ON public.scene_video_generations FOR DELETE
  USING (auth.uid() = owner_id);

-- Backfill one row per scene that already has a finished clip.
INSERT INTO public.scene_video_generations (
  scene_id,
  series_id,
  owner_id,
  video_url,
  video_provider,
  video_job_id,
  duration_seconds,
  created_at
)
SELECT
  s.id,
  s.series_id,
  s.owner_id,
  s.video_url,
  s.video_provider,
  s.video_job_id,
  s.video_duration_seconds,
  s.updated_at
FROM public.scenes s
WHERE s.video_status = 'ready'
  AND s.video_url IS NOT NULL
  AND trim(s.video_url) <> '';

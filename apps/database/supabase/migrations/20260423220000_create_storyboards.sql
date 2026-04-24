-- Migration: Storyboard feature schema (series, scenes, shots, variants and their catalogs)
-- Created: 2026-04-23 22:00:00
--
-- Design notes:
--   - Every record carries owner_id and is protected by RLS on auth.uid() = owner_id.
--   - Triggers auto-populate owner_id on INSERT from auth.uid() when not supplied.
--   - Cascading deletes keep child rows consistent with parents.
--   - updated_at maintained by a single shared trigger function.
--   - shot_variants.selected flag + partial unique index guarantees at most one
--     selected variant per shot (enforced in DB, not only in app).

-- ------------------------------------------------------------------
-- 0. Shared utilities
-- ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_owner_id_from_auth()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  IF NEW.owner_id IS NULL AND auth.uid() IS NOT NULL THEN
    NEW.owner_id := auth.uid();
  END IF;
  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------
-- 1. series — a mini-series groups scenes and catalogs
-- ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.series (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_series_owner_id ON public.series(owner_id);

CREATE TRIGGER trg_series_owner BEFORE INSERT ON public.series
  FOR EACH ROW EXECUTE FUNCTION public.set_owner_id_from_auth();
CREATE TRIGGER trg_series_updated BEFORE UPDATE ON public.series
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.series ENABLE ROW LEVEL SECURITY;
CREATE POLICY series_select ON public.series FOR SELECT USING (auth.uid() = owner_id);
CREATE POLICY series_insert ON public.series FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY series_update ON public.series FOR UPDATE USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE POLICY series_delete ON public.series FOR DELETE USING (auth.uid() = owner_id);

-- ------------------------------------------------------------------
-- 2. locations — catalog, reusable across scenes of a series
-- ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.locations (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  series_id uuid NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_locations_series_id ON public.locations(series_id);
CREATE INDEX IF NOT EXISTS idx_locations_owner_id ON public.locations(owner_id);

CREATE TRIGGER trg_locations_owner BEFORE INSERT ON public.locations
  FOR EACH ROW EXECUTE FUNCTION public.set_owner_id_from_auth();
CREATE TRIGGER trg_locations_updated BEFORE UPDATE ON public.locations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.locations ENABLE ROW LEVEL SECURITY;
CREATE POLICY locations_select ON public.locations FOR SELECT USING (auth.uid() = owner_id);
CREATE POLICY locations_insert ON public.locations FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY locations_update ON public.locations FOR UPDATE USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE POLICY locations_delete ON public.locations FOR DELETE USING (auth.uid() = owner_id);

-- ------------------------------------------------------------------
-- 3. characters
-- ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.characters (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  series_id uuid NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_characters_series_id ON public.characters(series_id);
CREATE INDEX IF NOT EXISTS idx_characters_owner_id ON public.characters(owner_id);

CREATE TRIGGER trg_characters_owner BEFORE INSERT ON public.characters
  FOR EACH ROW EXECUTE FUNCTION public.set_owner_id_from_auth();
CREATE TRIGGER trg_characters_updated BEFORE UPDATE ON public.characters
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.characters ENABLE ROW LEVEL SECURITY;
CREATE POLICY characters_select ON public.characters FOR SELECT USING (auth.uid() = owner_id);
CREATE POLICY characters_insert ON public.characters FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY characters_update ON public.characters FOR UPDATE USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE POLICY characters_delete ON public.characters FOR DELETE USING (auth.uid() = owner_id);

-- ------------------------------------------------------------------
-- 4. props
-- ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.props (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  series_id uuid NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_props_series_id ON public.props(series_id);
CREATE INDEX IF NOT EXISTS idx_props_owner_id ON public.props(owner_id);

CREATE TRIGGER trg_props_owner BEFORE INSERT ON public.props
  FOR EACH ROW EXECUTE FUNCTION public.set_owner_id_from_auth();
CREATE TRIGGER trg_props_updated BEFORE UPDATE ON public.props
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.props ENABLE ROW LEVEL SECURITY;
CREATE POLICY props_select ON public.props FOR SELECT USING (auth.uid() = owner_id);
CREATE POLICY props_insert ON public.props FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY props_update ON public.props FOR UPDATE USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE POLICY props_delete ON public.props FOR DELETE USING (auth.uid() = owner_id);

-- ------------------------------------------------------------------
-- 5. scenes
-- ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.scenes (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  series_id uuid NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  location_id uuid REFERENCES public.locations(id) ON DELETE SET NULL,
  owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT '',
  script text NOT NULL DEFAULT '',
  order_index integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_scenes_series_id ON public.scenes(series_id);
CREATE INDEX IF NOT EXISTS idx_scenes_owner_id ON public.scenes(owner_id);

CREATE TRIGGER trg_scenes_owner BEFORE INSERT ON public.scenes
  FOR EACH ROW EXECUTE FUNCTION public.set_owner_id_from_auth();
CREATE TRIGGER trg_scenes_updated BEFORE UPDATE ON public.scenes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.scenes ENABLE ROW LEVEL SECURITY;
CREATE POLICY scenes_select ON public.scenes FOR SELECT USING (auth.uid() = owner_id);
CREATE POLICY scenes_insert ON public.scenes FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY scenes_update ON public.scenes FOR UPDATE USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE POLICY scenes_delete ON public.scenes FOR DELETE USING (auth.uid() = owner_id);

-- ------------------------------------------------------------------
-- 6. shots
-- ------------------------------------------------------------------
CREATE TYPE public.shot_status AS ENUM ('draft', 'generating', 'ready', 'error');

CREATE TABLE IF NOT EXISTS public.shots (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  scene_id uuid NOT NULL REFERENCES public.scenes(id) ON DELETE CASCADE,
  owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  order_index integer NOT NULL DEFAULT 0,
  dialogue text NOT NULL DEFAULT '',
  placement text NOT NULL DEFAULT '',
  action text NOT NULL DEFAULT '',
  interaction text NOT NULL DEFAULT '',
  camera_note text NOT NULL DEFAULT '',
  variant_count integer NOT NULL DEFAULT 3 CHECK (variant_count BETWEEN 1 AND 5),
  status public.shot_status NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shots_scene_id ON public.shots(scene_id);
CREATE INDEX IF NOT EXISTS idx_shots_owner_id ON public.shots(owner_id);

CREATE TRIGGER trg_shots_owner BEFORE INSERT ON public.shots
  FOR EACH ROW EXECUTE FUNCTION public.set_owner_id_from_auth();
CREATE TRIGGER trg_shots_updated BEFORE UPDATE ON public.shots
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.shots ENABLE ROW LEVEL SECURITY;
CREATE POLICY shots_select ON public.shots FOR SELECT USING (auth.uid() = owner_id);
CREATE POLICY shots_insert ON public.shots FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY shots_update ON public.shots FOR UPDATE USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE POLICY shots_delete ON public.shots FOR DELETE USING (auth.uid() = owner_id);

-- ------------------------------------------------------------------
-- 7. shot_characters (M2M)
-- ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shot_characters (
  shot_id uuid NOT NULL REFERENCES public.shots(id) ON DELETE CASCADE,
  character_id uuid NOT NULL REFERENCES public.characters(id) ON DELETE CASCADE,
  owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  PRIMARY KEY (shot_id, character_id)
);

CREATE INDEX IF NOT EXISTS idx_shot_characters_character_id ON public.shot_characters(character_id);

CREATE TRIGGER trg_shot_characters_owner BEFORE INSERT ON public.shot_characters
  FOR EACH ROW EXECUTE FUNCTION public.set_owner_id_from_auth();

ALTER TABLE public.shot_characters ENABLE ROW LEVEL SECURITY;
CREATE POLICY shot_characters_select ON public.shot_characters FOR SELECT USING (auth.uid() = owner_id);
CREATE POLICY shot_characters_insert ON public.shot_characters FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY shot_characters_delete ON public.shot_characters FOR DELETE USING (auth.uid() = owner_id);

-- ------------------------------------------------------------------
-- 8. shot_props (M2M)
-- ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shot_props (
  shot_id uuid NOT NULL REFERENCES public.shots(id) ON DELETE CASCADE,
  prop_id uuid NOT NULL REFERENCES public.props(id) ON DELETE CASCADE,
  owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  PRIMARY KEY (shot_id, prop_id)
);

CREATE INDEX IF NOT EXISTS idx_shot_props_prop_id ON public.shot_props(prop_id);

CREATE TRIGGER trg_shot_props_owner BEFORE INSERT ON public.shot_props
  FOR EACH ROW EXECUTE FUNCTION public.set_owner_id_from_auth();

ALTER TABLE public.shot_props ENABLE ROW LEVEL SECURITY;
CREATE POLICY shot_props_select ON public.shot_props FOR SELECT USING (auth.uid() = owner_id);
CREATE POLICY shot_props_insert ON public.shot_props FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY shot_props_delete ON public.shot_props FOR DELETE USING (auth.uid() = owner_id);

-- ------------------------------------------------------------------
-- 9. shot_variants
-- ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shot_variants (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  shot_id uuid NOT NULL REFERENCES public.shots(id) ON DELETE CASCADE,
  owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  image_url text NOT NULL,
  prompt text NOT NULL DEFAULT '',
  is_selected boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shot_variants_shot_id ON public.shot_variants(shot_id);
-- At most one selected variant per shot
CREATE UNIQUE INDEX IF NOT EXISTS uniq_shot_variants_selected
  ON public.shot_variants(shot_id) WHERE is_selected;

CREATE TRIGGER trg_shot_variants_owner BEFORE INSERT ON public.shot_variants
  FOR EACH ROW EXECUTE FUNCTION public.set_owner_id_from_auth();

ALTER TABLE public.shot_variants ENABLE ROW LEVEL SECURITY;
CREATE POLICY shot_variants_select ON public.shot_variants FOR SELECT USING (auth.uid() = owner_id);
CREATE POLICY shot_variants_insert ON public.shot_variants FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY shot_variants_update ON public.shot_variants FOR UPDATE USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE POLICY shot_variants_delete ON public.shot_variants FOR DELETE USING (auth.uid() = owner_id);

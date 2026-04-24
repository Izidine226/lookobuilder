-- Migration: Prompt Builder schema (assets library, character cards, scenes)
-- Created: 2026-04-24 12:59:00
--
-- Design notes:
--   - Agnostic core: scenes store composition state as jsonb, not provider-specific tags.
--   - Exporters (Kling Omni, future Runway, etc.) live in app code and render from the jsonb.
--   - owner_id + RLS identical to the storyboards schema for consistency.
--   - prompt_characters.image_asset_id nullable ON DELETE SET NULL so asset deletions
--     don't nuke the character card — the user just loses the visual reference.

-- ------------------------------------------------------------------
-- 1. prompt_assets — reusable images / visual references library
-- ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.prompt_assets (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'Auto',
  image_url text,
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_prompt_assets_owner_id ON public.prompt_assets(owner_id);

CREATE TRIGGER trg_prompt_assets_owner BEFORE INSERT ON public.prompt_assets
  FOR EACH ROW EXECUTE FUNCTION public.set_owner_id_from_auth();
CREATE TRIGGER trg_prompt_assets_updated BEFORE UPDATE ON public.prompt_assets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.prompt_assets ENABLE ROW LEVEL SECURITY;
CREATE POLICY prompt_assets_select ON public.prompt_assets FOR SELECT USING (auth.uid() = owner_id);
CREATE POLICY prompt_assets_insert ON public.prompt_assets FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY prompt_assets_update ON public.prompt_assets FOR UPDATE USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE POLICY prompt_assets_delete ON public.prompt_assets FOR DELETE USING (auth.uid() = owner_id);

-- ------------------------------------------------------------------
-- 2. prompt_characters — structured character cards
-- ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.prompt_characters (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  traits text NOT NULL DEFAULT '',
  outfit text NOT NULL DEFAULT '',
  voice text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  image_asset_id uuid REFERENCES public.prompt_assets(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_prompt_characters_owner_id ON public.prompt_characters(owner_id);
CREATE INDEX IF NOT EXISTS idx_prompt_characters_image_asset_id ON public.prompt_characters(image_asset_id);

CREATE TRIGGER trg_prompt_characters_owner BEFORE INSERT ON public.prompt_characters
  FOR EACH ROW EXECUTE FUNCTION public.set_owner_id_from_auth();
CREATE TRIGGER trg_prompt_characters_updated BEFORE UPDATE ON public.prompt_characters
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.prompt_characters ENABLE ROW LEVEL SECURITY;
CREATE POLICY prompt_characters_select ON public.prompt_characters FOR SELECT USING (auth.uid() = owner_id);
CREATE POLICY prompt_characters_insert ON public.prompt_characters FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY prompt_characters_update ON public.prompt_characters FOR UPDATE USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE POLICY prompt_characters_delete ON public.prompt_characters FOR DELETE USING (auth.uid() = owner_id);

-- ------------------------------------------------------------------
-- 3. prompt_scenes — composed scene: references + action + style
-- content jsonb shape:
-- {
--   "subjectCharacterIds": ["uuid", ...],
--   "action": string,
--   "camera": string,
--   "mood": string,
--   "styleNotes": string,
--   "extraAssetIds": ["uuid", ...]
-- }
-- ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.prompt_scenes (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  content jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_prompt_scenes_owner_id ON public.prompt_scenes(owner_id);

CREATE TRIGGER trg_prompt_scenes_owner BEFORE INSERT ON public.prompt_scenes
  FOR EACH ROW EXECUTE FUNCTION public.set_owner_id_from_auth();
CREATE TRIGGER trg_prompt_scenes_updated BEFORE UPDATE ON public.prompt_scenes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.prompt_scenes ENABLE ROW LEVEL SECURITY;
CREATE POLICY prompt_scenes_select ON public.prompt_scenes FOR SELECT USING (auth.uid() = owner_id);
CREATE POLICY prompt_scenes_insert ON public.prompt_scenes FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY prompt_scenes_update ON public.prompt_scenes FOR UPDATE USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE POLICY prompt_scenes_delete ON public.prompt_scenes FOR DELETE USING (auth.uid() = owner_id);

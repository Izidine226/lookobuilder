-- Migration: add visual_descriptor to characters and locations
-- This will store the physical traits used in the text-based "Cast" for Grok/Kling.

ALTER TABLE public.characters
ADD COLUMN visual_descriptor text;

ALTER TABLE public.locations
ADD COLUMN visual_descriptor text;

COMMENT ON COLUMN public.characters.visual_descriptor IS 'Short physical description (e.g. "bearded man in blue shirt") used to help the AI identify the person in the scene.';
COMMENT ON COLUMN public.locations.visual_descriptor IS 'Short visual description of the location for AI targeting.';

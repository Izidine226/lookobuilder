-- Migration: add visual_description to characters and locations
-- This stores the Gemini-analyzed physical description for better AI targeting.

ALTER TABLE public.characters
ADD COLUMN visual_description text;

ALTER TABLE public.locations
ADD COLUMN visual_description text;

COMMENT ON COLUMN public.characters.visual_description IS 'Short physical description of the character (e.g. "man with red hat") for video AI targeting.';
COMMENT ON COLUMN public.locations.visual_description IS 'Short visual description of the location (e.g. "modern kitchen with white tiles") for video AI targeting.';

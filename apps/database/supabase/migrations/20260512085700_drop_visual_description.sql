-- Cleanup: visual_description was never connected to application code.
-- visual_descriptor (added in 20260504140500) is the active field used
-- by all AI providers (Grok, Kling) and the catalog UI.
ALTER TABLE public.characters DROP COLUMN visual_description;
ALTER TABLE public.locations  DROP COLUMN visual_description;

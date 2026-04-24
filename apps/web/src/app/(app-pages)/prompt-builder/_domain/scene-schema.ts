import { z } from 'zod';

/**
 * Runtime schema for SceneContent. Used by server actions to validate the
 * jsonb payload before writing it, and to reject malformed rows when reading.
 */
export const sceneContentSchema = z.object({
  subjectCharacterIds: z.array(z.string()).default([]),
  action: z.string().default(''),
  camera: z.string().default(''),
  mood: z.string().default(''),
  styleNotes: z.string().default(''),
  extraAssetIds: z.array(z.string()).default([]),
});

export type SceneContentSchema = z.infer<typeof sceneContentSchema>;

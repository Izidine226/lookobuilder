import { z } from 'zod';

/**
 * Zod schema for persisting a full Scene from the client.
 * Mirrors the shape of `Scene` in types.ts but limited to DB-safe fields.
 */

export const uuid = z.string().uuid();

export const directionSchema = z.object({
  placement: z.string().default(''),
  action: z.string().default(''),
  interaction: z.string().default(''),
  cameraNote: z.string().default(''),
});

export const variantSchema = z.object({
  id: uuid,
  imageUrl: z.string().url().or(z.string().min(1)),
  createdAt: z.number().int(),
});

export const shotSchema = z.object({
  id: uuid,
  order: z.number().int().min(1),
  dialogue: z.string().default(''),
  characterIds: z.array(uuid),
  propIds: z.array(uuid),
  direction: directionSchema,
  variantCount: z.number().int().min(1).max(5),
  variants: z.array(variantSchema),
  selectedVariantId: uuid.nullable(),
  status: z.enum(['draft', 'generating', 'ready', 'error']),
});

export const namedEntitySchema = z.object({
  id: uuid,
  name: z.string().min(1),
  description: z.string().default(''),
});

export const scenePayloadSchema = z.object({
  id: uuid,
  title: z.string().default(''),
  script: z.string().default(''),
  locationId: uuid.nullable(),
  characters: z.array(namedEntitySchema),
  locations: z.array(namedEntitySchema),
  props: z.array(namedEntitySchema),
  shots: z.array(shotSchema),
});

export type ScenePayload = z.infer<typeof scenePayloadSchema>;

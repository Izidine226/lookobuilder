'use server';

/**
 * Server actions for the Prompt Builder feature.
 *
 * NOTE: the new tables (prompt_assets / prompt_characters / prompt_scenes) are
 * NOT yet in `database.types.ts` — run `pnpm gen-types` after applying the
 * migration to get typed table access. Until then we cast the client to an
 * untyped form at the repository layer below so the rest of the code stays
 * readable and SOLID.
 */

import { authActionClient } from '@/lib/safe-action';
import { createSupabaseClient } from '@/supabase-clients/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { sceneContentSchema } from '@/app/(app-pages)/prompt-builder/_domain/scene-schema';
import type {
  PromptAsset,
  PromptCharacter,
  PromptScene,
} from '@/app/(app-pages)/prompt-builder/_domain/types';

// ---------------------------------------------------------------------------
// Schemas (validation boundary at the server-action edge)
// ---------------------------------------------------------------------------

const assetSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().min(1).max(120),
  category: z.string().default('Auto'),
  imageUrl: z.string().nullable().optional(),
  description: z.string().default(''),
});

const characterSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().min(1).max(120),
  traits: z.string().default(''),
  outfit: z.string().default(''),
  voice: z.string().default(''),
  description: z.string().default(''),
  imageAssetId: z.string().uuid().nullable().optional(),
});

const sceneSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().min(1).max(200),
  content: sceneContentSchema,
});

// ---------------------------------------------------------------------------
// Repository shim — encapsulates the untyped cast
// ---------------------------------------------------------------------------

/** Untyped Supabase client used only for tables not yet in database.types.ts. */
// biome-ignore lint/suspicious/noExplicitAny: tables added after last `pnpm gen-types`
type UntypedClient = SupabaseClient<any, 'public', any>;

async function untypedClient(): Promise<UntypedClient> {
  const client = await createSupabaseClient();
  return client as unknown as UntypedClient;
}

// ---------------------------------------------------------------------------
// Row mappers (snake_case ↔ camelCase)
// ---------------------------------------------------------------------------

// biome-ignore lint/suspicious/noExplicitAny: row from untyped query
function mapAsset(row: any): PromptAsset {
  return {
    id: row.id,
    name: row.name,
    category: row.category ?? 'Auto',
    imageUrl: row.image_url ?? null,
    description: row.description ?? '',
  };
}

// biome-ignore lint/suspicious/noExplicitAny: row from untyped query
function mapCharacter(row: any): PromptCharacter {
  return {
    id: row.id,
    name: row.name,
    traits: row.traits ?? '',
    outfit: row.outfit ?? '',
    voice: row.voice ?? '',
    description: row.description ?? '',
    imageAssetId: row.image_asset_id ?? null,
  };
}

// biome-ignore lint/suspicious/noExplicitAny: row from untyped query
function mapScene(row: any): PromptScene {
  const parsed = sceneContentSchema.safeParse(row.content ?? {});
  return {
    id: row.id,
    title: row.title,
    content: parsed.success
      ? parsed.data
      : {
          subjectCharacterIds: [],
          action: '',
          camera: '',
          mood: '',
          styleNotes: '',
          extraAssetIds: [],
        },
  };
}

// ---------------------------------------------------------------------------
// Assets
// ---------------------------------------------------------------------------

/** Hard cap on the number of rows returned by the catalog list endpoints.
 *  100 is enough to fill the prompt-builder UI; we'll add server-side
 *  pagination the day a user actually exceeds it. */
const LIST_LIMIT = 100;

export async function listAssets(): Promise<PromptAsset[]> {
  const supabase = await untypedClient();
  const { data, error } = await supabase
    .from('prompt_assets')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(LIST_LIMIT);
  if (error) throw new Error(error.message);
  return (data ?? []).map(mapAsset);
}

export const upsertAssetAction = authActionClient
  .schema(assetSchema)
  .action(async ({ parsedInput, ctx }) => {
    const supabase = await untypedClient();
    const row = {
      id: parsedInput.id,
      owner_id: ctx.userId,
      name: parsedInput.name,
      category: parsedInput.category,
      image_url: parsedInput.imageUrl ?? null,
      description: parsedInput.description,
    };
    const { data, error } = await supabase
      .from('prompt_assets')
      .upsert(row, { onConflict: 'id' })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    revalidatePath('/prompt-builder');
    return { asset: mapAsset(data) };
  });

export const deleteAssetAction = authActionClient
  .schema(z.object({ id: z.string().uuid() }))
  .action(async ({ parsedInput }) => {
    const supabase = await untypedClient();
    const { error } = await supabase
      .from('prompt_assets')
      .delete()
      .eq('id', parsedInput.id);
    if (error) throw new Error(error.message);
    revalidatePath('/prompt-builder');
    return { id: parsedInput.id };
  });

// ---------------------------------------------------------------------------
// Characters
// ---------------------------------------------------------------------------

export async function listCharacters(): Promise<PromptCharacter[]> {
  const supabase = await untypedClient();
  const { data, error } = await supabase
    .from('prompt_characters')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(LIST_LIMIT);
  if (error) throw new Error(error.message);
  return (data ?? []).map(mapCharacter);
}

export const upsertCharacterAction = authActionClient
  .schema(characterSchema)
  .action(async ({ parsedInput, ctx }) => {
    const supabase = await untypedClient();
    const row = {
      id: parsedInput.id,
      owner_id: ctx.userId,
      name: parsedInput.name,
      traits: parsedInput.traits,
      outfit: parsedInput.outfit,
      voice: parsedInput.voice,
      description: parsedInput.description,
      image_asset_id: parsedInput.imageAssetId ?? null,
    };
    const { data, error } = await supabase
      .from('prompt_characters')
      .upsert(row, { onConflict: 'id' })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    revalidatePath('/prompt-builder');
    return { character: mapCharacter(data) };
  });

export const deleteCharacterAction = authActionClient
  .schema(z.object({ id: z.string().uuid() }))
  .action(async ({ parsedInput }) => {
    const supabase = await untypedClient();
    const { error } = await supabase
      .from('prompt_characters')
      .delete()
      .eq('id', parsedInput.id);
    if (error) throw new Error(error.message);
    revalidatePath('/prompt-builder');
    return { id: parsedInput.id };
  });

// ---------------------------------------------------------------------------
// Scenes
// ---------------------------------------------------------------------------

export async function listScenes(): Promise<PromptScene[]> {
  const supabase = await untypedClient();
  const { data, error } = await supabase
    .from('prompt_scenes')
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(LIST_LIMIT);
  if (error) throw new Error(error.message);
  return (data ?? []).map(mapScene);
}

export const upsertSceneAction = authActionClient
  .schema(sceneSchema)
  .action(async ({ parsedInput, ctx }) => {
    const supabase = await untypedClient();
    const row = {
      id: parsedInput.id,
      owner_id: ctx.userId,
      title: parsedInput.title,
      content: parsedInput.content,
    };
    const { data, error } = await supabase
      .from('prompt_scenes')
      .upsert(row, { onConflict: 'id' })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    revalidatePath('/prompt-builder');
    return { scene: mapScene(data) };
  });

export const deleteSceneAction = authActionClient
  .schema(z.object({ id: z.string().uuid() }))
  .action(async ({ parsedInput }) => {
    const supabase = await untypedClient();
    const { error } = await supabase
      .from('prompt_scenes')
      .delete()
      .eq('id', parsedInput.id);
    if (error) throw new Error(error.message);
    revalidatePath('/prompt-builder');
    return { id: parsedInput.id };
  });

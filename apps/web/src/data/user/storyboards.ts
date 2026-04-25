'use server';

import { authActionClient } from '@/lib/safe-action';
import { createSupabaseClient } from '@/supabase-clients/server';
import type { AppSupabaseClient } from '@/types';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { scenePayloadSchema, uuid, type ScenePayload } from '@/app/(app-pages)/storyboards/_domain/scene-payload';

const DEFAULT_SERIES_TITLE = 'My Storyboards';

/**
 * Ensure the user has a default "series" row. One series per user is created lazily.
 * Centralises the logic so every scene persistence path uses the same container.
 */
async function ensureDefaultSeriesId(
  supabase: AppSupabaseClient,
  userId: string,
): Promise<string> {
  const { data: existing, error: selectErr } = await supabase
    .from('series')
    .select('id')
    .eq('owner_id', userId)
    .eq('title', DEFAULT_SERIES_TITLE)
    .maybeSingle();

  if (selectErr) throw new Error(selectErr.message);
  if (existing) return existing.id;

  const { data: inserted, error: insertErr } = await supabase
    .from('series')
    .insert({ title: DEFAULT_SERIES_TITLE, owner_id: userId })
    .select('id')
    .single();

  if (insertErr) throw new Error(insertErr.message);
  return inserted.id;
}

/**
 * Persist the full scene graph.
 *
 * Strategy: upsert root + catalogs, then REPLACE the shots subtree (delete-then-insert)
 * which keeps the code trivial and correct. Variant images are cheap to re-reference
 * since we store URLs — the user doesn't re-pay for generation.
 */
async function persistScene(
  supabase: AppSupabaseClient,
  userId: string,
  seriesId: string,
  payload: ScenePayload,
): Promise<string> {
  // 1. Upsert catalogs: locations, characters, props (series-scoped)
  const upsertCatalog = async (
    table: 'locations' | 'characters' | 'props',
    rows: Array<{ id: string; name: string; description: string }>,
  ) => {
    if (rows.length === 0) return;
    const { error } = await supabase
      .from(table)
      .upsert(
        rows.map((r) => ({
          id: r.id,
          name: r.name,
          description: r.description,
          series_id: seriesId,
          owner_id: userId,
        })),
        { onConflict: 'id' },
      );
    if (error) throw new Error(`${table}: ${error.message}`);
  };

  await upsertCatalog('locations', payload.locations);
  await upsertCatalog('characters', payload.characters);
  await upsertCatalog('props', payload.props);

  // 2. Resolve the scene's episode (NOT NULL FK since the episodes migration).
  //    If editing an existing scene, reuse its current episode_id. Otherwise
  //    pick the project's first episode, creating one if the series has none.
  const { data: existingScene } = await supabase
    .from('scenes')
    // biome-ignore lint/suspicious/noExplicitAny: episode_id pending gen-types
    .select('episode_id' as any)
    .eq('id', payload.id)
    .maybeSingle();
  // biome-ignore lint/suspicious/noExplicitAny: untyped row
  let episodeId: string | null = (existingScene as any)?.episode_id ?? null;

  if (!episodeId) {
    const { data: ep } = await supabase
      .from('episodes')
      .select('id')
      .eq('series_id', seriesId)
      .order('order_index', { ascending: true })
      .limit(1)
      .maybeSingle();
    episodeId = ep?.id ?? null;
  }

  if (!episodeId) {
    const { data: createdEp, error: epErr } = await supabase
      .from('episodes')
      .insert({
        series_id: seriesId,
        owner_id: userId,
        title: 'Épisode 1',
        order_index: 1,
      })
      .select('id')
      .single();
    if (epErr) throw new Error(`episodes: ${epErr.message}`);
    episodeId = createdEp.id;
  }

  // 3. Upsert scene
  const { error: sceneErr } = await supabase.from('scenes').upsert(
    {
      id: payload.id,
      series_id: seriesId,
      // biome-ignore lint/suspicious/noExplicitAny: episode_id pending gen-types
      episode_id: episodeId,
      location_id: payload.locationId,
      owner_id: userId,
      title: payload.title,
      script: payload.script,
    } as any,
    { onConflict: 'id' },
  );
  if (sceneErr) throw new Error(`scenes: ${sceneErr.message}`);

  // 3. Reconcile shots without wiping server-owned fields (video_url, etc.).
  //    Delete only shots that are no longer in the payload, upsert the rest.
  const payloadShotIds = new Set(payload.shots.map((s) => s.id));
  const { data: existingShots } = await supabase
    .from('shots')
    .select('id')
    .eq('scene_id', payload.id);
  const toDelete = (existingShots ?? [])
    .map((r) => r.id)
    .filter((id) => !payloadShotIds.has(id));
  if (toDelete.length > 0) {
    const { error: deleteShotsErr } = await supabase
      .from('shots')
      .delete()
      .in('id', toDelete);
    if (deleteShotsErr) throw new Error(`shots delete: ${deleteShotsErr.message}`);
  }

  if (payload.shots.length === 0) return payload.id;

  // 4. Upsert shots (preserves video_* columns on existing rows).
  const shotRows = payload.shots.map((s) => ({
    id: s.id,
    scene_id: payload.id,
    owner_id: userId,
    order_index: s.order,
    dialogue: s.dialogue,
    placement: s.direction.placement,
    action: s.direction.action,
    interaction: s.direction.interaction,
    camera_note: s.direction.cameraNote,
    variant_count: s.variantCount,
    status: s.status,
  }));
  const { error: shotsErr } = await supabase
    .from('shots')
    .upsert(shotRows, { onConflict: 'id' });
  if (shotsErr) throw new Error(`shots upsert: ${shotsErr.message}`);

  // Replace M2M rows for the affected shots (cleaner than diffing pair-by-pair).
  const shotIds = payload.shots.map((s) => s.id);
  await supabase.from('shot_characters').delete().in('shot_id', shotIds);
  await supabase.from('shot_props').delete().in('shot_id', shotIds);
  await supabase.from('shot_variants').delete().in('shot_id', shotIds);

  // 5. Insert M2M links
  const charLinks = payload.shots.flatMap((s) =>
    s.characterIds.map((cid) => ({
      shot_id: s.id,
      character_id: cid,
      owner_id: userId,
    })),
  );
  if (charLinks.length > 0) {
    const { error } = await supabase.from('shot_characters').insert(charLinks);
    if (error) throw new Error(`shot_characters: ${error.message}`);
  }

  const propLinks = payload.shots.flatMap((s) =>
    s.propIds.map((pid) => ({
      shot_id: s.id,
      prop_id: pid,
      owner_id: userId,
    })),
  );
  if (propLinks.length > 0) {
    const { error } = await supabase.from('shot_props').insert(propLinks);
    if (error) throw new Error(`shot_props: ${error.message}`);
  }

  // 6. Insert variants
  const variantRows = payload.shots.flatMap((s) =>
    s.variants.map((v) => ({
      id: v.id,
      shot_id: s.id,
      owner_id: userId,
      image_url: v.imageUrl,
      is_selected: v.id === s.selectedVariantId,
    })),
  );
  if (variantRows.length > 0) {
    const { error } = await supabase.from('shot_variants').insert(variantRows);
    if (error) throw new Error(`shot_variants: ${error.message}`);
  }

  return payload.id;
}

export const saveSceneAction = authActionClient
  .schema(z.object({ scene: scenePayloadSchema }))
  .action(async ({ parsedInput, ctx }) => {
    const supabase = await createSupabaseClient();
    const seriesId = await ensureDefaultSeriesId(supabase, ctx.userId);
    const sceneId = await persistScene(supabase, ctx.userId, seriesId, parsedInput.scene);
    revalidatePath('/storyboards');
    return { sceneId };
  });

/**
 * Project-scoped save: same as saveSceneAction but writes to a specific
 * series (project) instead of the default one. Used by the Projects feature.
 */
export const saveProjectSceneAction = authActionClient
  .schema(z.object({ projectId: uuid, scene: scenePayloadSchema }))
  .action(async ({ parsedInput, ctx }) => {
    const supabase = await createSupabaseClient();
    const sceneId = await persistScene(
      supabase,
      ctx.userId,
      parsedInput.projectId,
      parsedInput.scene,
    );
    revalidatePath(`/projects/${parsedInput.projectId}`);
    revalidatePath(`/projects/${parsedInput.projectId}/scenes/${sceneId}`);
    return { sceneId };
  });

/**
 * Load a single scene + its project context, shaped as the `Scene` domain type
 * the reducer expects. Returns null if the scene doesn't exist or doesn't
 * belong to the caller (RLS takes care of that).
 */
export async function getSceneForEdit(sceneId: string): Promise<{
  projectId: string;
  scene: import('@/app/(app-pages)/storyboards/_domain/types').Scene;
} | null> {
  const supabase = await createSupabaseClient();

  const { data: scene, error: sceneErr } = await supabase
    .from('scenes')
    .select('id, title, script, location_id, series_id')
    .eq('id', sceneId)
    .maybeSingle();
  if (sceneErr) throw new Error(sceneErr.message);
  if (!scene) return null;

  const projectId = scene.series_id;

  const [charsRes, locsRes, propsRes, shotsRes] = await Promise.all([
    supabase
      .from('characters')
      // biome-ignore lint/suspicious/noExplicitAny: image_url pending gen-types
      .select('id, name, description, image_url' as any)
      .eq('series_id', projectId),
    supabase
      .from('locations')
      // biome-ignore lint/suspicious/noExplicitAny: same
      .select('id, name, description, image_url' as any)
      .eq('series_id', projectId),
    supabase
      .from('props')
      // biome-ignore lint/suspicious/noExplicitAny: same
      .select('id, name, description, image_url' as any)
      .eq('series_id', projectId),
    supabase
      .from('shots')
      // biome-ignore lint/suspicious/noExplicitAny: video columns pending gen-types
      .select(
        `id, order_index, dialogue, placement, action, interaction, camera_note, variant_count, status,
         video_url, video_status, video_provider, video_job_id, video_error,
         shot_characters:shot_characters(character_id),
         shot_props:shot_props(prop_id),
         shot_variants:shot_variants(id, image_url, created_at, is_selected)` as any,
      )
      .eq('scene_id', sceneId)
      .order('order_index', { ascending: true }),
  ]);

  if (charsRes.error) throw new Error(charsRes.error.message);
  if (locsRes.error) throw new Error(locsRes.error.message);
  if (propsRes.error) throw new Error(propsRes.error.message);
  if (shotsRes.error) throw new Error(shotsRes.error.message);

  // biome-ignore lint/suspicious/noExplicitAny: untyped rows
  const mapNamed = (r: any) => ({
    id: r.id,
    name: r.name,
    description: r.description ?? '',
    imageUrl: r.image_url ?? undefined,
  });

  const hydrated = {
    id: scene.id,
    title: scene.title,
    script: scene.script ?? '',
    locationId: scene.location_id,
    characters: (charsRes.data ?? []).map(mapNamed),
    locations: (locsRes.data ?? []).map(mapNamed),
    props: (propsRes.data ?? []).map(mapNamed),
    shots: (shotsRes.data ?? []).map((s) => {
      // biome-ignore lint/suspicious/noExplicitAny: untyped row
      const row = s as any;
      const variants = (row.shot_variants ?? []).map((v: any) => ({
        id: v.id,
        imageUrl: v.image_url,
        createdAt: v.created_at ? new Date(v.created_at).getTime() : Date.now(),
      }));
      const selectedVariant = (row.shot_variants ?? []).find(
        (v: any) => v.is_selected,
      );
      return {
        id: row.id,
        order: row.order_index ?? 1,
        dialogue: row.dialogue ?? '',
        characterIds: (row.shot_characters ?? []).map(
          (r: any) => r.character_id,
        ),
        propIds: (row.shot_props ?? []).map((r: any) => r.prop_id),
        direction: {
          placement: row.placement ?? '',
          action: row.action ?? '',
          interaction: row.interaction ?? '',
          cameraNote: row.camera_note ?? '',
        },
        variantCount: row.variant_count ?? 3,
        variants,
        selectedVariantId: selectedVariant?.id ?? null,
        status: (row.status ?? 'draft') as 'draft' | 'generating' | 'ready' | 'error',
        video: {
          url: row.video_url ?? null,
          status: (row.video_status ?? 'idle') as
            | 'idle' | 'queued' | 'processing' | 'ready' | 'error',
          provider: row.video_provider ?? null,
          jobId: row.video_job_id ?? null,
          error: row.video_error ?? null,
        },
      };
    }),
  };

  return { projectId, scene: hydrated };
}

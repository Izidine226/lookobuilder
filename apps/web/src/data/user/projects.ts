'use server';

/**
 * Server actions for the Projects feature.
 * A "project" is a row in the existing `series` table, augmented with a
 * `story` column (migration: add_series_story).
 */

import { authActionClient } from '@/lib/safe-action';
import { createSupabaseClient } from '@/supabase-clients/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type {
  Project,
  ProjectCharacter,
  ProjectDetail,
  ProjectEpisode,
  ProjectLocation,
  ProjectScene,
  ProjectVideoCatalogEntry,
} from '@/app/(app-pages)/projects/_domain/types';

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------

export async function listProjects(): Promise<Project[]> {
  const supabase = await createSupabaseClient();
  // Keep the first query lightweight to avoid statement timeouts on large
  // datasets (RLS + multiple embedded counts can be expensive).
  const { data, error } = await supabase
    .from('series')
    // biome-ignore lint/suspicious/noExplicitAny: story/style columns added after gen-types
    .select('id, title, description, story, style, created_at, updated_at' as any)
    .order('updated_at', { ascending: false });
  if (error) throw new Error(error.message);

  // biome-ignore lint/suspicious/noExplicitAny: untyped rows
  const rows = (data ?? []) as any[];
  if (rows.length === 0) return [];

  const countByProjectId = new Map<
    string,
    {
      episodes: number;
      scenes: number;
      characters: number;
      locations: number;
    }
  >();

  // Run per-project count queries without row payloads (head=true).
  // This is slower than embedded counts but far more resilient to SQL timeouts.
  for (const row of rows) {
    const projectId = row.id as string;

    const [episodesRes, scenesRes, charsRes, locsRes] = await Promise.all([
      supabase
        .from('episodes')
        .select('id', { count: 'exact', head: true })
        .eq('series_id', projectId),
      supabase
        .from('scenes')
        .select('id', { count: 'exact', head: true })
        .eq('series_id', projectId),
      supabase
        .from('characters')
        .select('id', { count: 'exact', head: true })
        .eq('series_id', projectId),
      supabase
        .from('locations')
        .select('id', { count: 'exact', head: true })
        .eq('series_id', projectId),
    ]);

    if (episodesRes.error) throw new Error(episodesRes.error.message);
    if (scenesRes.error) throw new Error(scenesRes.error.message);
    if (charsRes.error) throw new Error(charsRes.error.message);
    if (locsRes.error) throw new Error(locsRes.error.message);

    countByProjectId.set(projectId, {
      episodes: episodesRes.count ?? 0,
      scenes: scenesRes.count ?? 0,
      characters: charsRes.count ?? 0,
      locations: locsRes.count ?? 0,
    });
  }

  return rows.map((r) => {
    const counts = countByProjectId.get(r.id as string);
    return {
      id: r.id,
      title: r.title,
      story: r.story ?? '',
      style: r.style ?? 'natural',
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      episodeCount: counts?.episodes ?? 0,
      sceneCount: counts?.scenes ?? 0,
      characterCount: counts?.characters ?? 0,
      locationCount: counts?.locations ?? 0,
    };
  });
}

// ---------------------------------------------------------------------------
// Get one (with scenes + catalog)
// ---------------------------------------------------------------------------

export async function getProject(id: string): Promise<ProjectDetail | null> {
  const supabase = await createSupabaseClient();

  const { data: series, error: seriesErr } = await supabase
    .from('series')
    // biome-ignore lint/suspicious/noExplicitAny: tolerate type drift
    .select('id, title, description, story, style, created_at, updated_at' as any)
    .eq('id', id)
    .maybeSingle();
  if (seriesErr) throw new Error(seriesErr.message);
  if (!series) return null;

  const [episodesRes, scenesRes, charsRes, locsRes, videoGenRes] =
    await Promise.all([
    supabase
      .from('episodes')
      .select('id, title, recap, order_index')
      .eq('series_id', id)
      .order('order_index', { ascending: true }),
    supabase
      .from('scenes')
      // biome-ignore lint/suspicious/noExplicitAny: action/dialogue/order cols pending sync
      .select(
        'id, title, script, action, dialogue, created_at, episode_id, order_index, shots:shots(count)' as any,
      )
      .eq('series_id', id)
      // biome-ignore lint/suspicious/noExplicitAny: order_index pending sync
      .order('order_index' as any, { ascending: true })
      .order('created_at', { ascending: true }),
    supabase
      .from('characters')
      // biome-ignore lint/suspicious/noExplicitAny: image_url pending gen-types
      .select('id, name, description, image_url, visual_descriptor' as any)
      .eq('series_id', id)
      .order('created_at', { ascending: true }),
    supabase
      .from('locations')
      // biome-ignore lint/suspicious/noExplicitAny: image_url pending gen-types
      .select('id, name, description, image_url, visual_descriptor' as any)
      .eq('series_id', id)
      .order('created_at', { ascending: true }),
    supabase
      .from('scene_video_generations')
      .select(
        'id, scene_id, video_url, video_provider, duration_seconds, created_at',
      )
      .eq('series_id', id)
      .order('created_at', { ascending: false })
      .limit(400),
  ]);

  if (episodesRes.error) throw new Error(episodesRes.error.message);
  if (scenesRes.error) throw new Error(scenesRes.error.message);
  if (charsRes.error) throw new Error(charsRes.error.message);
  if (locsRes.error) throw new Error(locsRes.error.message);
  if (videoGenRes.error) throw new Error(videoGenRes.error.message);

  // Group scenes under their episodes, preserve creation order within an episode.
  const sceneCounters = new Map<string, number>();
  const scenesByEpisode = new Map<string, ProjectScene[]>();
  // biome-ignore lint/suspicious/noExplicitAny: untyped rows
  for (const s of (scenesRes.data ?? []) as any[]) {
    const epId: string = s.episode_id;
    const next = (sceneCounters.get(epId) ?? 0) + 1;
    sceneCounters.set(epId, next);
    const list = scenesByEpisode.get(epId) ?? [];
    list.push({
      id: s.id,
      episodeId: epId,
      title: s.title,
      script: s.script ?? '',
      action: s.action ?? '',
      dialogue: s.dialogue ?? '',
      order: next,
      shotCount: (s.shots as any)?.[0]?.count ?? 0,
    });
    scenesByEpisode.set(epId, list);
  }

  const episodes: ProjectEpisode[] = (episodesRes.data ?? []).map((e) => ({
    id: e.id,
    title: e.title,
    recap: e.recap ?? '',
    order: e.order_index,
    scenes: scenesByEpisode.get(e.id) ?? [],
  }));

  const totalScenes = episodes.reduce((acc, e) => acc + e.scenes.length, 0);

  const { resolveStorageUrl } = await import('@/lib/storage/storage-ref');

  // biome-ignore lint/suspicious/noExplicitAny: untyped rows
  const characters: ProjectCharacter[] = ((charsRes.data ?? []) as any[]).map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description ?? '',
    imageUrl: resolveStorageUrl(c.image_url),
    visualDescriptor: c.visual_descriptor ?? null,
  }));

  // biome-ignore lint/suspicious/noExplicitAny: untyped rows
  const locations: ProjectLocation[] = ((locsRes.data ?? []) as any[]).map((l) => ({
    id: l.id,
    name: l.name,
    description: l.description ?? '',
    imageUrl: resolveStorageUrl(l.image_url),
    visualDescriptor: l.visual_descriptor ?? null,
  }));

  const sceneTitleById = new Map<string, string>();
  for (const s of (scenesRes.data ?? []) as any[]) {
    sceneTitleById.set(s.id as string, (s.title as string) ?? '');
  }

  // biome-ignore lint/suspicious/noExplicitAny: untyped rows
  const videoCatalog: ProjectVideoCatalogEntry[] = (
    (videoGenRes.data ?? []) as any[]
  ).map((r) => {
    const sid = r.scene_id as string;
    const rawTitle = sceneTitleById.get(sid)?.trim() ?? '';
    return {
      id: r.id as string,
      sceneId: sid,
      sceneTitle: rawTitle.length > 0 ? rawTitle : 'Sans titre',
      videoUrl: resolveStorageUrl(r.video_url as string) ?? '',
      provider: (r.video_provider as string | null) ?? null,
      durationSeconds:
        typeof r.duration_seconds === 'number' ? r.duration_seconds : null,
      createdAt: r.created_at as string,
    };
  });

  // biome-ignore lint/suspicious/noExplicitAny: untyped series row
  const row = series as any;
  return {
    project: {
      id: row.id,
      title: row.title,
      story: row.story ?? '',
      style: row.style ?? 'natural',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      episodeCount: episodes.length,
      sceneCount: totalScenes,
      characterCount: characters.length,
      locationCount: locations.length,
    },
    episodes,
    characters,
    locations,
    videoCatalog,
  };
}

// ---------------------------------------------------------------------------
// Create (with scene drafts + suggested catalog)
// ---------------------------------------------------------------------------

const sceneDraftSchema = z.object({
  title: z.string(),
  script: z.string().default(''),
  action: z.string().default(''),
  dialogue: z.string().default(''),
  characterNames: z.array(z.string()).default([]),
  locationNames: z.array(z.string()).default([]),
  openingBeatSeconds: z.number().min(0).max(3).default(0),
  closingBeatSeconds: z.number().min(0).max(3).default(0.5),
});

const suggestionSchema = z.object({
  name: z.string(),
  description: z.string().default(''),
});

const createProjectSchema = z.object({
  title: z.string().min(1).max(200),
  story: z.string().min(1),
  scenes: z.array(sceneDraftSchema),
  suggestedCharacters: z.array(suggestionSchema),
  suggestedLocations: z.array(suggestionSchema),
});

export const createProjectAction = authActionClient
  .schema(createProjectSchema)
  .action(async ({ parsedInput, ctx }) => {
    const supabase = await createSupabaseClient();

    // 1. Insert the series (project)
    const { data: series, error: seriesErr } = await supabase
      .from('series')
      .insert({
        title: parsedInput.title,
        description: '',
        owner_id: ctx.userId,
        // biome-ignore lint/suspicious/noExplicitAny: story column pending gen-types
        story: parsedInput.story,
      } as any)
      .select('id')
      .single();
    if (seriesErr) throw new Error(seriesErr.message);
    const projectId = series.id;

    // 2. Seed characters + locations from the suggestions (skip duplicates by name)
    const charNameToId = new Map<string, string>();
    if (parsedInput.suggestedCharacters.length > 0) {
      const { data: insertedChars, error: charsErr } = await supabase
        .from('characters')
        .insert(
          parsedInput.suggestedCharacters.map((c) => ({
            name: c.name,
            description: c.description,
            series_id: projectId,
            owner_id: ctx.userId,
          })),
        )
        .select('id, name');
      if (charsErr) throw new Error(charsErr.message);
      for (const c of insertedChars ?? []) charNameToId.set(c.name, c.id);
    }

    const locNameToId = new Map<string, string>();
    if (parsedInput.suggestedLocations.length > 0) {
      const { data: insertedLocs, error: locsErr } = await supabase
        .from('locations')
        .insert(
          parsedInput.suggestedLocations.map((l) => ({
            name: l.name,
            description: l.description,
            series_id: projectId,
            owner_id: ctx.userId,
          })),
        )
        .select('id, name');
      if (locsErr) throw new Error(locsErr.message);
      for (const l of insertedLocs ?? []) locNameToId.set(l.name, l.id);
    }

    // 3. Create the first episode that will contain the decomposed scenes.
    const { data: episode, error: epErr } = await supabase
      .from('episodes')
      .insert({
        series_id: projectId,
        owner_id: ctx.userId,
        title: 'Épisode 1',
        order_index: 1,
      })
      .select('id')
      .single();
    if (epErr) throw new Error(epErr.message);
    const episodeId = episode.id;

    // 4. Insert scenes attached to that episode. First matched location becomes
    //    the scene's location_id so the scene builder has a hint right away.
    //    order_index is set explicitly per row (1-based) so the chronological
    //    order of the LLM decomposition is preserved — bulk inserts otherwise
    //    don't guarantee created_at monotonicity.
    if (parsedInput.scenes.length > 0) {
      const rows = parsedInput.scenes.map((s, i) => {
        const firstLocName = s.locationNames[0];
        const locId = firstLocName ? locNameToId.get(firstLocName) ?? null : null;
        return {
          title: s.title,
          script: s.script,
          action: s.action,
          dialogue: s.dialogue,
          series_id: projectId,
          owner_id: ctx.userId,
          location_id: locId,
          // biome-ignore lint/suspicious/noExplicitAny: episode_id pending gen-types
          episode_id: episodeId,
          order_index: i + 1,
          opening_beat_seconds: s.openingBeatSeconds,
          closing_beat_seconds: s.closingBeatSeconds,
        } as any;
      });
      const { error: scenesErr } = await supabase.from('scenes').insert(rows);
      if (scenesErr) throw new Error(scenesErr.message);
    }

    revalidatePath('/projects');
    revalidatePath(`/projects/${projectId}`);
    return { projectId };
  });

// ---------------------------------------------------------------------------
// Append — insert NEW scenes / characters / locations into an existing project
// without touching what's already there. Used by the "Continue the story" flow.
// ---------------------------------------------------------------------------

const appendSchema = z.object({
  projectId: z.string().uuid(),
  scenes: z.array(sceneDraftSchema),
  newCharacters: z.array(suggestionSchema),
  newLocations: z.array(suggestionSchema),
  /** Optional: append this chunk to series.story so the source stays complete. */
  appendStory: z.string().optional(),
  /**
   * Where to attach the new scenes:
   *   - 'lastEpisode' : append to the project's most recent episode.
   *   - 'newEpisode'  : create a brand new episode (next order_index).
   *   - { episodeId } : explicit target.
   * Defaults to 'lastEpisode'.
   */
  target: z
    .union([
      z.object({ kind: z.literal('lastEpisode') }),
      z.object({ kind: z.literal('newEpisode'), title: z.string().optional() }),
      z.object({ kind: z.literal('episode'), episodeId: z.string().uuid() }),
    ])
    .optional(),
});

export const appendToProjectAction = authActionClient
  .schema(appendSchema)
  .action(async ({ parsedInput, ctx }) => {
    const supabase = await createSupabaseClient();

    // 1. Insert only NEW catalog entries (the LLM should already have filtered
    //    to "not in existing"). We still de-dupe by (project_id, name) to be safe.
    const charNameToId = await insertNewCatalog(
      supabase,
      'characters',
      parsedInput.projectId,
      ctx.userId,
      parsedInput.newCharacters,
    );
    const locNameToId = await insertNewCatalog(
      supabase,
      'locations',
      parsedInput.projectId,
      ctx.userId,
      parsedInput.newLocations,
    );

    // 2. Resolve location names against the FULL catalog (existing + new).
    const { data: allLocs } = await supabase
      .from('locations')
      .select('id, name')
      .eq('series_id', parsedInput.projectId);
    const allLocByName = new Map<string, string>();
    for (const l of allLocs ?? []) allLocByName.set(l.name, l.id);
    for (const [name, id] of locNameToId) allLocByName.set(name, id);

    // 3. Resolve target episode (create one if needed).
    const targetEpisodeId = await resolveTargetEpisode(
      supabase,
      parsedInput.projectId,
      ctx.userId,
      parsedInput.target ?? { kind: 'lastEpisode' },
    );

    // 4. Append scenes attached to that episode. We compute the next
    //    order_index from the current max so the new scenes land AFTER
    //    every existing one (1-based, monotonic).
    if (parsedInput.scenes.length > 0) {
      const { data: maxRow } = await supabase
        .from('scenes')
        // biome-ignore lint/suspicious/noExplicitAny: order_index pending sync
        .select('order_index' as any)
        // biome-ignore lint/suspicious/noExplicitAny: episode_id pending sync
        .eq('episode_id' as any, targetEpisodeId)
        .order('order_index' as any, { ascending: false })
        .limit(1)
        .maybeSingle();
      // biome-ignore lint/suspicious/noExplicitAny: untyped row
      const startIndex = ((maxRow as any)?.order_index ?? 0) + 1;

      const rows = parsedInput.scenes.map((s, i) => {
        const firstLocName = s.locationNames[0];
        const locId = firstLocName ? allLocByName.get(firstLocName) ?? null : null;
        return {
          title: s.title,
          script: s.script,
          action: s.action,
          dialogue: s.dialogue,
          series_id: parsedInput.projectId,
          owner_id: ctx.userId,
          location_id: locId,
          // biome-ignore lint/suspicious/noExplicitAny: episode_id pending gen-types
          episode_id: targetEpisodeId,
          order_index: startIndex + i,
          opening_beat_seconds: s.openingBeatSeconds,
          closing_beat_seconds: s.closingBeatSeconds,
        } as any;
      });
      const { error } = await supabase.from('scenes').insert(rows);
      if (error) throw new Error(`scenes: ${error.message}`);
    }

    // 4. Optionally append the new chunk to series.story for archival.
    if (parsedInput.appendStory && parsedInput.appendStory.trim().length > 0) {
      const { data: series } = await supabase
        .from('series')
        // biome-ignore lint/suspicious/noExplicitAny: story column
        .select('story' as any)
        .eq('id', parsedInput.projectId)
        .maybeSingle();
      // biome-ignore lint/suspicious/noExplicitAny: untyped row
      const current = (series as any)?.story ?? '';
      const next = current
        ? `${current}\n\n${parsedInput.appendStory.trim()}`
        : parsedInput.appendStory.trim();
      await supabase
        .from('series')
        // biome-ignore lint/suspicious/noExplicitAny: story column
        .update({ story: next } as any)
        .eq('id', parsedInput.projectId);
    }

    revalidatePath(`/projects/${parsedInput.projectId}`);
    return { projectId: parsedInput.projectId };
  });

/**
 * Resolve the episode the new scenes should be attached to.
 * Creates an episode on demand for the 'newEpisode' branch, picks the
 * highest-order one for 'lastEpisode'.
 */
async function resolveTargetEpisode(
  supabase: Awaited<ReturnType<typeof createSupabaseClient>>,
  projectId: string,
  ownerId: string,
  target:
    | { kind: 'lastEpisode' }
    | { kind: 'newEpisode'; title?: string }
    | { kind: 'episode'; episodeId: string },
): Promise<string> {
  if (target.kind === 'episode') return target.episodeId;

  if (target.kind === 'lastEpisode') {
    const { data, error } = await supabase
      .from('episodes')
      .select('id')
      .eq('series_id', projectId)
      .order('order_index', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(`episodes: ${error.message}`);
    if (data) return data.id;
    // Project has no episodes (shouldn't happen post-backfill) — fall through
    // to creating one.
  }

  // newEpisode (or recovery): pick the next order_index.
  const { data: maxRow } = await supabase
    .from('episodes')
    .select('order_index')
    .eq('series_id', projectId)
    .order('order_index', { ascending: false })
    .limit(1)
    .maybeSingle();
  const nextOrder = (maxRow?.order_index ?? 0) + 1;
  const title =
    target.kind === 'newEpisode' && target.title
      ? target.title
      : `Épisode ${nextOrder}`;
  const { data: created, error: createErr } = await supabase
    .from('episodes')
    .insert({
      series_id: projectId,
      owner_id: ownerId,
      title,
      order_index: nextOrder,
    })
    .select('id')
    .single();
  if (createErr) throw new Error(`episodes: ${createErr.message}`);
  return created.id;
}

async function insertNewCatalog(
  supabase: Awaited<ReturnType<typeof createSupabaseClient>>,
  table: 'characters' | 'locations',
  projectId: string,
  ownerId: string,
  entries: Array<{ name: string; description: string }>,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (entries.length === 0) return out;

  // De-dupe against what's already in DB to avoid name clashes.
  const { data: existing } = await supabase
    .from(table)
    .select('id, name')
    .eq('series_id', projectId);
  const existingNames = new Set((existing ?? []).map((e) => e.name));
  const fresh = entries.filter((e) => !existingNames.has(e.name));
  if (fresh.length === 0) return out;

  const { data: inserted, error } = await supabase
    .from(table)
    .insert(
      fresh.map((e) => ({
        name: e.name,
        description: e.description,
        series_id: projectId,
        owner_id: ownerId,
      })),
    )
    .select('id, name');
  if (error) throw new Error(`${table}: ${error.message}`);
  for (const r of inserted ?? []) out.set(r.name, r.id);
  return out;
}

// ---------------------------------------------------------------------------
// Episodes — direct CRUD (used by the hub UI)
// ---------------------------------------------------------------------------

export const createEpisodeAction = authActionClient
  .schema(
    z.object({
      projectId: z.string().uuid(),
      title: z.string().min(1).max(200).optional(),
    }),
  )
  .action(async ({ parsedInput, ctx }) => {
    const supabase = await createSupabaseClient();
    const id = await resolveTargetEpisode(
      supabase,
      parsedInput.projectId,
      ctx.userId,
      { kind: 'newEpisode', title: parsedInput.title },
    );
    revalidatePath(`/projects/${parsedInput.projectId}`);
    return { id };
  });

export const updateEpisodeAction = authActionClient
  .schema(
    z.object({
      id: z.string().uuid(),
      projectId: z.string().uuid(),
      title: z.string().min(1).max(200).optional(),
      recap: z.string().optional(),
    }),
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    const patch: Record<string, string> = {};
    if (parsedInput.title !== undefined) patch.title = parsedInput.title;
    if (parsedInput.recap !== undefined) patch.recap = parsedInput.recap;
    const { error } = await supabase
      .from('episodes')
      .update(patch)
      .eq('id', parsedInput.id);
    if (error) throw new Error(error.message);
    revalidatePath(`/projects/${parsedInput.projectId}`);
    return { id: parsedInput.id };
  });

export const deleteEpisodeAction = authActionClient
  .schema(z.object({ id: z.string().uuid(), projectId: z.string().uuid() }))
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    const { error } = await supabase
      .from('episodes')
      .delete()
      .eq('id', parsedInput.id);
    if (error) throw new Error(error.message);
    revalidatePath(`/projects/${parsedInput.projectId}`);
    return { id: parsedInput.id };
  });

// ---------------------------------------------------------------------------
// Update (title + story)
// ---------------------------------------------------------------------------

export const updateProjectAction = authActionClient
  .schema(
    z.object({
      id: z.string().uuid(),
      title: z.string().min(1).max(200).optional(),
      story: z.string().optional(),
    }),
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    // biome-ignore lint/suspicious/noExplicitAny: story column pending gen-types
    const patch: any = {};
    if (parsedInput.title !== undefined) patch.title = parsedInput.title;
    if (parsedInput.story !== undefined) patch.story = parsedInput.story;
    const { error } = await supabase
      .from('series')
      .update(patch)
      .eq('id', parsedInput.id);
    if (error) throw new Error(error.message);
    revalidatePath('/projects');
    revalidatePath(`/projects/${parsedInput.id}`);
    return { id: parsedInput.id };
  });

// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Character / Location patch (used by the project hub to save image_url + desc)
// ---------------------------------------------------------------------------

const catalogPatchSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  name: z.string().min(1).max(200).optional(),
  description: z.string().optional(),
  imageUrl: z.string().nullable().optional(),
  visualDescriptor: z.string().nullable().optional(),
});

// ---------------------------------------------------------------------------
// AI-generated reference photo (portrait / landscape) for a missing asset.
// Reuses Nano Banana Pro; tighter prompt than a scene compose so we get a
// neutral-background portrait or location plate suitable for re-use.
// ---------------------------------------------------------------------------

const generateAssetRefSchema = z.object({
  kind: z.enum(['character', 'location']),
  name: z.string().min(1).max(120),
  description: z.string().default(''),
  count: z.number().int().min(1).max(4).default(2),
});

export const generateAssetReferenceAction = authActionClient
  .schema(generateAssetRefSchema)
  .action(async ({ parsedInput }) => {
    const { GoogleGenAI } = await import('@google/genai');
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('GEMINI_API_KEY manquant.');
    const ai = new GoogleGenAI({ apiKey });

    const prompt =
      parsedInput.kind === 'character'
        ? buildCharacterPortraitPrompt(parsedInput.name, parsedInput.description)
        : buildLocationPlatePrompt(parsedInput.name, parsedInput.description);

    const variants = await Promise.all(
      Array.from({ length: parsedInput.count }, () =>
        ai.models
          .generateContent({
            model: 'gemini-3-pro-image-preview',
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
          })
          .then((response) => {
            const candidate = response.candidates?.[0];
            const parts = candidate?.content?.parts ?? [];
            for (const part of parts) {
              // biome-ignore lint/suspicious/noExplicitAny: SDK casing varies
              const p = part as any;
              const inline = p.inlineData ?? p.inline_data;
              if (inline?.data) {
                const mime: string =
                  inline.mimeType ?? inline.mime_type ?? 'image/png';
                return `data:${mime};base64,${inline.data}`;
              }
            }
            throw new Error('Pas d\'image retournée.');
          }),
      ),
    );

    return { variants };
  });

function buildCharacterPortraitPrompt(name: string, description: string): string {
  return [
    `Portrait photographique d'un personnage nommé "${name}".`,
    description ? `Description : ${description}` : '',
    'Cadrage : poitrine + visage, 9:16 vertical.',
    'Fond neutre uniforme (gris clair ou studio).',
    'Éclairage doux et flatteur, type studio.',
    'Photoréaliste, qualité haute définition.',
    'Le personnage regarde légèrement la caméra, expression neutre.',
    'AUCUN texte, AUCUN logo, AUCUN watermark sur l\'image.',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildLocationPlatePrompt(name: string, description: string): string {
  return [
    `Photographie d'un lieu nommé "${name}".`,
    description ? `Description : ${description}` : '',
    'Cadrage : plan large 9:16 vertical.',
    'Aucun personnage dans le cadre — uniquement le décor.',
    'Photoréaliste, lumière naturelle, qualité haute définition.',
    'AUCUN texte, AUCUN logo, AUCUN watermark.',
  ]
    .filter(Boolean)
    .join('\n');
}

export const updateCharacterAction = authActionClient
  .schema(catalogPatchSchema)
  .action(async ({ parsedInput, ctx }) => {
    const supabase = await createSupabaseClient();
    // biome-ignore lint/suspicious/noExplicitAny: image_url column pending gen-types
    const patch: any = {};
    if (parsedInput.name !== undefined) patch.name = parsedInput.name;
    if (parsedInput.description !== undefined) patch.description = parsedInput.description;
    if (parsedInput.imageUrl !== undefined) {
      patch.image_url = await persistCatalogImageUrl(
        parsedInput.imageUrl,
        ctx.userId,
        `char-${parsedInput.id}`,
      );
    }
    if (parsedInput.visualDescriptor !== undefined) {
      patch.visual_descriptor = parsedInput.visualDescriptor;
    }
    const { error } = await supabase
      .from('characters')
      .update(patch)
      .eq('id', parsedInput.id);
    if (error) throw new Error(error.message);
    revalidatePath(`/projects/${parsedInput.projectId}`);
    return { id: parsedInput.id };
  });

export const updateLocationAction = authActionClient
  .schema(catalogPatchSchema)
  .action(async ({ parsedInput, ctx }) => {
    const supabase = await createSupabaseClient();
    // biome-ignore lint/suspicious/noExplicitAny: image_url column pending gen-types
    const patch: any = {};
    if (parsedInput.name !== undefined) patch.name = parsedInput.name;
    if (parsedInput.description !== undefined) patch.description = parsedInput.description;
    if (parsedInput.imageUrl !== undefined) {
      patch.image_url = await persistCatalogImageUrl(
        parsedInput.imageUrl,
        ctx.userId,
        `loc-${parsedInput.id}`,
      );
    }
    if (parsedInput.visualDescriptor !== undefined) {
      patch.visual_descriptor = parsedInput.visualDescriptor;
    }
    const { error } = await supabase
      .from('locations')
      .update(patch)
      .eq('id', parsedInput.id);
    if (error) throw new Error(error.message);
    revalidatePath(`/projects/${parsedInput.projectId}`);
    return { id: parsedInput.id };
  });

/**
 * Catalog images used to land in the DB as raw multi-MB base64 data URLs.
 * That blew up the RSC flight payload once we exposed the whole library
 * to the UI. Now we upload data URLs to the `transient-uploads` bucket and
 * store a relative `<bucket>/<path>` ref — resolved to an absolute URL at
 * render time via `resolveStorageUrl`. Storing refs (not absolute URLs)
 * keeps existing rows working when the dev tunnel rotates or we switch
 * between local and remote Supabase.
 *
 * Passthrough rules :
 *   - `data:` URLs → uploaded, ref returned.
 *   - existing refs / http(s) URLs → returned as-is (backwards compat).
 */
async function persistCatalogImageUrl(
  value: string | null,
  userId: string,
  filenameHint: string,
): Promise<string | null> {
  if (value == null || value === '') return null;
  if (value.startsWith('data:')) {
    const { uploadToStorage } = await import('@/lib/storage/upload-to-storage');
    return uploadToStorage(value, { ownerId: userId, filenameHint });
  }
  // Absolute URL coming back from the client (after a previous generation,
  // or pasted from a library): convert to a ref if it points at our storage,
  // otherwise keep as-is (third-party hot-linked images).
  const { toStorageRef } = await import('@/lib/storage/storage-ref');
  return toStorageRef(value) ?? value;
}

export const describeCharacterAction = authActionClient
  .schema(
    z.object({
      id: z.string().uuid(),
      kind: z.enum(['character', 'location']),
      imageUrl: z.string(),
      name: z.string(),
    }),
  )
  .action(async ({ parsedInput, ctx }) => {
    const { GeminiCharacterDescriber } = await import(
      '../../app/(app-pages)/projects/_domain/providers/gemini-character-describer'
    );
    // Gateway-only: mint the user's virtual key so the call lands on
    // their credit ledger via the webhook. No SDK fallback.
    const { ensureLiteLlmKey } = await import('@/lib/credits/litellm-keys');
    const { litellm_key } = await ensureLiteLlmKey(ctx.userId);
    const { logger, newTraceId } = await import('@/lib/logging/logger');
    const describeTraceId = newTraceId();
    logger.info({
      source: 'action',
      event: 'action.describe_character.started',
      user_id: ctx.userId,
      trace_id: describeTraceId,
      status: 'started',
      metadata: {
        target_id: parsedInput.id,
        target_kind: parsedInput.kind,
      },
    });
    const describer = new GeminiCharacterDescriber({
      litellmKey: litellm_key,
      userId: ctx.userId,
      targetId: parsedInput.id,
      traceId: describeTraceId,
    });
    const { descriptor } = await describer.describe({
      imageUrl: parsedInput.imageUrl,
      name: parsedInput.name,
      kind: parsedInput.kind,
    });

    return { descriptor };
  });

const catalogCreateSchema = z.object({
  projectId: z.string().uuid(),
  name: z.string().min(1).max(200),
  description: z.string().default(''),
});

export const createCharacterAction = authActionClient
  .schema(catalogCreateSchema)
  .action(async ({ parsedInput, ctx }) => {
    const supabase = await createSupabaseClient();
    const { data, error } = await supabase
      .from('characters')
      .insert({
        series_id: parsedInput.projectId,
        owner_id: ctx.userId,
        name: parsedInput.name,
        description: parsedInput.description,
      })
      .select('id, name, description')
      .single();
    if (error) throw new Error(error.message);
    revalidatePath(`/projects/${parsedInput.projectId}`);
    return { id: data.id, name: data.name, description: data.description ?? '' };
  });

export const createLocationAction = authActionClient
  .schema(catalogCreateSchema)
  .action(async ({ parsedInput, ctx }) => {
    const supabase = await createSupabaseClient();
    const { data, error } = await supabase
      .from('locations')
      .insert({
        series_id: parsedInput.projectId,
        owner_id: ctx.userId,
        name: parsedInput.name,
        description: parsedInput.description,
      })
      .select('id, name, description')
      .single();
    if (error) throw new Error(error.message);
    revalidatePath(`/projects/${parsedInput.projectId}`);
    return { id: data.id, name: data.name, description: data.description ?? '' };
  });

// ---------------------------------------------------------------------------
// Catalog: generate image from references + visual descriptor
// ---------------------------------------------------------------------------

export const generateCatalogImageAction = authActionClient
  .schema(
    z.object({
      projectId: z.string().uuid(),
      kind: z.enum(['character', 'location']),
      name: z.string().min(1).max(200),
      visualDescriptor: z.string().default(''),
      // Free-form per-generation extra instructions ("plus sombre",
      // "vue de nuit"…). Not persisted — appended to the prompt only.
      hint: z.string().max(2000).default(''),
      // data URLs or http(s) URLs — both supported by the provider.
      referenceImages: z.array(z.string()).max(8).default([]),
    }),
  )
  .action(async ({ parsedInput, ctx }) => {
    const { NanoBananaSceneImageGenerator } = await import(
      '../../app/(app-pages)/projects/_domain/providers/nano-banana-scene-generator'
    );
    const { newTraceId } = await import('@/lib/logging/logger');
    const traceId = newTraceId();

    const subject =
      parsedInput.kind === 'character'
        ? `un personnage nommé "${parsedInput.name}"`
        : `un lieu nommé "${parsedInput.name}"`;
    const descriptor = parsedInput.visualDescriptor.trim();
    const hint = parsedInput.hint.trim();
    const refLine = parsedInput.referenceImages.length
      ? `Utilise les ${parsedInput.referenceImages.length} image(s) de référence ci-jointes pour préserver l'identité visuelle (traits, palette, ambiance).`
      : '';
    const portraitLine =
      parsedInput.kind === 'character'
        ? 'Cadrage portrait américain, fond neutre légèrement contextualisé, éclairage cinématographique doux.'
        : 'Plan large établissant le lieu, lumière naturelle cohérente, sans personnages au premier plan.';

    const prompt = [
      `Génère une image de référence pour ${subject}.`,
      descriptor ? `Description : ${descriptor}.` : '',
      hint ? `Précisions pour cette génération : ${hint}.` : '',
      refLine,
      portraitLine,
      'Format vertical 9:16, qualité photographique, sans texte ni filigrane.',
    ]
      .filter(Boolean)
      .join('\n');

    // Credit accounting: Nano Banana Pro charges flat per image. We don't
    // route through litellm here (image gen is direct-SDK), so we mirror the
    // scene-image flow: hold up-front, refund on failure, commit + record on
    // success. Without this the catalog generator would burn credits silently.
    const { holdCredits, commitHold, refundHold, InsufficientCreditsError } =
      await import('@/lib/credits/credit-service');
    const { estimateImageCost } = await import('@/lib/inngest/pricing');
    const { recordUsage } = await import('@/lib/inngest/usage-tracker');

    const imageModel = 'gemini-3-pro-image-preview';
    const costUsd = Number((estimateImageCost(imageModel) ?? 0).toFixed(6));

    let holdTxId: string | undefined;
    try {
      const hold = await holdCredits({
        user_id: ctx.userId,
        operation: 'image_gen',
        provider_cost_usd: costUsd,
        provider: imageModel,
        model: imageModel,
        ref_kind: parsedInput.kind,
        ref_id: parsedInput.projectId,
        description: `Generate catalog ${parsedInput.kind} image (${imageModel})`,
        metadata: {
          kind: parsedInput.kind,
          name: parsedInput.name,
          reference_count: parsedInput.referenceImages.length,
        },
      });
      holdTxId = hold.tx_id;
    } catch (err) {
      if (err instanceof InsufficientCreditsError) {
        throw new Error(err.message);
      }
      throw err;
    }

    const generator = new NanoBananaSceneImageGenerator({
      userId: ctx.userId,
      seriesId: parsedInput.projectId,
      traceId,
    });

    // Refs arrive as short HTTPS URLs (uploaded client-side via the
    // /api/catalog/upload-image route, or picked from the library which
    // already serves HTTPS). No data-URL conversion needed here.
    let imageUrl: string;
    try {
      const out = await generator.generate({
        prompt,
        aspectRatio: '9:16',
        references: parsedInput.referenceImages.map((url, i) => ({
          imageUrl: url,
          label: `ref-${i + 1}`,
          description: '',
          kind: parsedInput.kind,
        })),
      });
      // Materialise the generated image as a storage ref before shipping
      // it back (a multi-MB data URL would trip React's _arraySizeLimit).
      // The client receives an absolute URL for immediate render; if it
      // patches the entity later, persistCatalogImageUrl re-derives the
      // ref before writing to DB.
      const persistedRef = await persistCatalogImageUrl(
        out.imageUrl,
        ctx.userId,
        `catalog-${parsedInput.kind}`,
      );
      const { resolveStorageUrl } = await import('@/lib/storage/storage-ref');
      imageUrl = resolveStorageUrl(persistedRef) ?? out.imageUrl;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur inconnue';
      if (holdTxId) {
        await refundHold({
          user_id: ctx.userId,
          hold_tx_id: holdTxId,
          reason: `Refund: catalog image gen failed (${msg.slice(0, 200)})`,
          metadata: { project_id: parsedInput.projectId, model: imageModel },
        }).catch((e) => console.error('[refund-hold] catalog-image', e));
      }
      await recordUsage({
        user_id: ctx.userId,
        series_id: parsedInput.projectId,
        provider: imageModel,
        model: imageModel,
        operation: 'image_gen',
        status: 'error',
        error_message: msg,
        metadata: { kind: parsedInput.kind, name: parsedInput.name },
      });
      throw new Error(msg);
    }

    await recordUsage({
      user_id: ctx.userId,
      series_id: parsedInput.projectId,
      provider: imageModel,
      model: imageModel,
      operation: 'image_gen',
      cost_usd: costUsd,
      status: 'success',
      metadata: { kind: parsedInput.kind, name: parsedInput.name },
    });

    if (holdTxId) {
      await commitHold({
        user_id: ctx.userId,
        hold_tx_id: holdTxId,
        actual_usd_cost: costUsd,
        operation: 'image_gen',
        description: `Settle catalog image gen ${parsedInput.projectId}`,
        metadata: {
          project_id: parsedInput.projectId,
          kind: parsedInput.kind,
          model: imageModel,
        },
      }).catch((e) => console.error('[commit-hold] catalog-image', e));
    }

    return { imageUrl };
  });

// ---------------------------------------------------------------------------
// Delete project
// ---------------------------------------------------------------------------

export const deleteProjectAction = authActionClient
  .schema(z.object({ id: z.string().uuid() }))
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    const { error } = await supabase
      .from('series')
      .delete()
      .eq('id', parsedInput.id);
    if (error) throw new Error(error.message);
    revalidatePath('/projects');
    return { id: parsedInput.id };
  });

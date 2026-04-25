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
  ProjectLocation,
  ProjectScene,
} from '@/app/(app-pages)/projects/_domain/types';

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------

export async function listProjects(): Promise<Project[]> {
  const supabase = await createSupabaseClient();
  const { data, error } = await supabase
    .from('series')
    .select(
      `id, title, description, created_at, updated_at,
       scenes:scenes(count),
       characters:characters(count),
       locations:locations(count)`,
    )
    .order('updated_at', { ascending: false });
  if (error) throw new Error(error.message);

  // story column may or may not be selected via typed client until gen-types
  // is run — fetch it via a second pass with a narrow select.
  const ids = (data ?? []).map((r) => r.id);
  const storyById = new Map<string, string>();
  if (ids.length > 0) {
    const { data: storyRows } = await supabase
      .from('series')
      // biome-ignore lint/suspicious/noExplicitAny: story column pending gen-types
      .select('id, story' as any)
      .in('id', ids);
    // biome-ignore lint/suspicious/noExplicitAny: untyped until gen-types
    for (const r of (storyRows ?? []) as any[]) {
      storyById.set(r.id, r.story ?? '');
    }
  }

  return (data ?? []).map((r) => ({
    id: r.id,
    title: r.title,
    story: storyById.get(r.id) ?? '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    // biome-ignore lint/suspicious/noExplicitAny: count aggregate from supabase
    sceneCount: (r.scenes as any)?.[0]?.count ?? 0,
    // biome-ignore lint/suspicious/noExplicitAny: count aggregate from supabase
    characterCount: (r.characters as any)?.[0]?.count ?? 0,
    // biome-ignore lint/suspicious/noExplicitAny: count aggregate from supabase
    locationCount: (r.locations as any)?.[0]?.count ?? 0,
  }));
}

// ---------------------------------------------------------------------------
// Get one (with scenes + catalog)
// ---------------------------------------------------------------------------

export async function getProject(id: string): Promise<ProjectDetail | null> {
  const supabase = await createSupabaseClient();

  const { data: series, error: seriesErr } = await supabase
    .from('series')
    // biome-ignore lint/suspicious/noExplicitAny: story column pending gen-types
    .select('id, title, description, story, created_at, updated_at' as any)
    .eq('id', id)
    .maybeSingle();
  if (seriesErr) throw new Error(seriesErr.message);
  if (!series) return null;

  const [scenesRes, charsRes, locsRes] = await Promise.all([
    supabase
      .from('scenes')
      .select('id, title, script, created_at, shots:shots(count)')
      .eq('series_id', id)
      .order('created_at', { ascending: true }),
    supabase
      .from('characters')
      // biome-ignore lint/suspicious/noExplicitAny: image_url pending gen-types
      .select('id, name, description, image_url' as any)
      .eq('series_id', id)
      .order('created_at', { ascending: true }),
    supabase
      .from('locations')
      // biome-ignore lint/suspicious/noExplicitAny: image_url pending gen-types
      .select('id, name, description, image_url' as any)
      .eq('series_id', id)
      .order('created_at', { ascending: true }),
  ]);

  if (scenesRes.error) throw new Error(scenesRes.error.message);
  if (charsRes.error) throw new Error(charsRes.error.message);
  if (locsRes.error) throw new Error(locsRes.error.message);

  const scenes: ProjectScene[] = (scenesRes.data ?? []).map((s, i) => ({
    id: s.id,
    title: s.title,
    script: s.script ?? '',
    order: i + 1,
    // biome-ignore lint/suspicious/noExplicitAny: count aggregate
    shotCount: (s.shots as any)?.[0]?.count ?? 0,
  }));

  // biome-ignore lint/suspicious/noExplicitAny: untyped rows
  const characters: ProjectCharacter[] = ((charsRes.data ?? []) as any[]).map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description ?? '',
    imageUrl: c.image_url ?? null,
  }));

  // biome-ignore lint/suspicious/noExplicitAny: untyped rows
  const locations: ProjectLocation[] = ((locsRes.data ?? []) as any[]).map((l) => ({
    id: l.id,
    name: l.name,
    description: l.description ?? '',
    imageUrl: l.image_url ?? null,
  }));

  // biome-ignore lint/suspicious/noExplicitAny: untyped series row
  const row = series as any;
  return {
    project: {
      id: row.id,
      title: row.title,
      story: row.story ?? '',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      sceneCount: scenes.length,
      characterCount: characters.length,
      locationCount: locations.length,
    },
    scenes,
    characters,
    locations,
  };
}

// ---------------------------------------------------------------------------
// Create (with scene drafts + suggested catalog)
// ---------------------------------------------------------------------------

const sceneDraftSchema = z.object({
  title: z.string(),
  script: z.string(),
  characterNames: z.array(z.string()).default([]),
  locationNames: z.array(z.string()).default([]),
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

    // 3. Insert scenes. We use the first matched location as scenes.location_id
    //    so the existing scene builder has a location hint right away.
    if (parsedInput.scenes.length > 0) {
      const rows = parsedInput.scenes.map((s) => {
        const firstLocName = s.locationNames[0];
        const locId = firstLocName ? locNameToId.get(firstLocName) ?? null : null;
        return {
          title: s.title,
          script: s.script,
          series_id: projectId,
          owner_id: ctx.userId,
          location_id: locId,
        };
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

    // 3. Append scenes.
    if (parsedInput.scenes.length > 0) {
      const rows = parsedInput.scenes.map((s) => {
        const firstLocName = s.locationNames[0];
        const locId = firstLocName ? allLocByName.get(firstLocName) ?? null : null;
        return {
          title: s.title,
          script: s.script,
          series_id: parsedInput.projectId,
          owner_id: ctx.userId,
          location_id: locId,
        };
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
});

export const updateCharacterAction = authActionClient
  .schema(catalogPatchSchema)
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    // biome-ignore lint/suspicious/noExplicitAny: image_url column pending gen-types
    const patch: any = {};
    if (parsedInput.name !== undefined) patch.name = parsedInput.name;
    if (parsedInput.description !== undefined) patch.description = parsedInput.description;
    if (parsedInput.imageUrl !== undefined) patch.image_url = parsedInput.imageUrl;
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
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    // biome-ignore lint/suspicious/noExplicitAny: image_url column pending gen-types
    const patch: any = {};
    if (parsedInput.name !== undefined) patch.name = parsedInput.name;
    if (parsedInput.description !== undefined) patch.description = parsedInput.description;
    if (parsedInput.imageUrl !== undefined) patch.image_url = parsedInput.imageUrl;
    const { error } = await supabase
      .from('locations')
      .update(patch)
      .eq('id', parsedInput.id);
    if (error) throw new Error(error.message);
    revalidatePath(`/projects/${parsedInput.projectId}`);
    return { id: parsedInput.id };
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

'use server';

/**
 * Scene-level server actions for the Projects feature.
 *
 * - getSceneEditView : load one scene's editable fields + project context.
 * - updateSceneAction : save action + dialogue + title.
 * - enrichSceneAction : LLM rewrites action+dialogue under the project's style.
 * - sequenceSceneAction : LLM aligns each dialogue line with an action beat.
 * - updateProjectStyleAction : project-level style picker.
 */

import { authActionClient } from '@/lib/safe-action';
import { createSupabaseClient } from '@/supabase-clients/server';
import { GoogleGenAI, Type } from '@google/genai';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  getVideoProvider,
  type VideoProviderId,
} from '@/app/(app-pages)/storyboards/_domain/ai-registry';
import { compileSceneToOmni } from '@/app/(app-pages)/projects/_domain/omni-compiler';
import { NanoBananaSceneImageGenerator } from '@/app/(app-pages)/projects/_domain/providers/nano-banana-scene-generator';
import type {
  SceneImageGenerator,
  SceneKeyframeReference,
} from '@/app/(app-pages)/projects/_domain/scene-image-generator';
import { stylePresetById } from '@/app/(app-pages)/projects/_domain/style-presets';

const MODEL = 'gemini-2.5-flash';

// ---------------------------------------------------------------------------
// Scene loader (used by /projects/[id]/scenes/[sceneId])
// ---------------------------------------------------------------------------

export interface SceneEditViewCharacter {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
}

export interface SceneEditViewLocation {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
}

export type SceneVideoStatus =
  | 'idle'
  | 'queued'
  | 'processing'
  | 'ready'
  | 'error';

export interface SceneEditViewVideoState {
  status: SceneVideoStatus;
  url: string | null;
  provider: string | null;
  jobId: string | null;
  error: string | null;
  /** Duration in seconds the user picked at submit time. Drives the
   *  subtitle (SRT/VTT) timeline so the cues align with the audio. */
  durationSeconds: number | null;
}

export type SceneImageStatus = 'idle' | 'generating' | 'ready' | 'error';

export interface SceneImageVariant {
  url: string;
  createdAt: number;
}

export interface SceneEditViewImageState {
  status: SceneImageStatus;
  selectedUrl: string | null;
  variants: SceneImageVariant[];
  error: string | null;
  /** Free-form visual hints the user wants the IA to apply on top of
   *  the action / dialogue. Persisted per scene to survive re-rolls. */
  hint: string;
}

export interface EpisodeSceneRef {
  id: string;
  title: string;
  /** 1-based ordinal in the episode. */
  order: number;
  /** Selected keyframe URL (Phase 1) — used as the sidebar thumbnail. */
  imageUrl: string | null;
  /** True when Phase 2 has produced a video for this scene. */
  hasVideo: boolean;
}

export interface SceneEditView {
  projectId: string;
  projectStyle: string;
  episodeTitle: string;
  scene: {
    id: string;
    title: string;
    action: string;
    dialogue: string;
  };
  /** All scenes of the same episode, in order. Drives prev/next nav. */
  episodeScenes: EpisodeSceneRef[];
  /** Project-level cast available for Omni element/image slot allocation. */
  characters: SceneEditViewCharacter[];
  /** Project-level locations available as visual references. */
  locations: SceneEditViewLocation[];
  /** Keyframe state — drives the Image-clé panel. */
  image: SceneEditViewImageState;
  /** Video state — drives the Vidéo panel (Phase 2 / Kling). */
  video: SceneEditViewVideoState;
}

export async function getSceneEditView(
  sceneId: string,
): Promise<SceneEditView | null> {
  const supabase = await createSupabaseClient();
  const { data, error } = await supabase
    .from('scenes')
    // biome-ignore lint/suspicious/noExplicitAny: action/dialogue/image/video cols
    .select(
      `id, title, action, dialogue, series_id, episode_id,
       image_url, image_status, image_variants, image_error, image_hint,
       video_url, video_status, video_provider, video_job_id, video_error, video_duration_seconds,
       series:series(style),
       episode:episodes(title)` as any,
    )
    .eq('id', sceneId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  // biome-ignore lint/suspicious/noExplicitAny: untyped row
  const row = data as any;

  // Fetch the project's character + location catalogs so the editor can
  // surface them via @-mention autocomplete and the library panel.
  // Also fetch sibling scenes in the same episode for prev/next navigation.
  const [charsRes, locsRes, episodeScenesRes] = await Promise.all([
    supabase
      .from('characters')
      // biome-ignore lint/suspicious/noExplicitAny: image_url not yet in narrow type
      .select('id, name, description, image_url' as any)
      .eq('series_id', row.series_id)
      .order('created_at', { ascending: true }),
    supabase
      .from('locations')
      // biome-ignore lint/suspicious/noExplicitAny: image_url not yet in narrow type
      .select('id, name, description, image_url' as any)
      .eq('series_id', row.series_id)
      .order('created_at', { ascending: true }),
    // Sibling scenes of the same episode — feed the prev/next nav AND the
    // left-side scene-nav sidebar (thumbnails per scene).
    supabase
      .from('scenes')
      // biome-ignore lint/suspicious/noExplicitAny: image_url + video_url + order_index pending sync
      .select(
        'id, title, created_at, image_url, video_url, order_index' as any,
      )
      // biome-ignore lint/suspicious/noExplicitAny: episode_id pending sync
      .eq('episode_id' as any, row.episode_id)
      // biome-ignore lint/suspicious/noExplicitAny: order_index pending sync
      .order('order_index' as any, { ascending: true })
      .order('created_at', { ascending: true }),
  ]);

  // biome-ignore lint/suspicious/noExplicitAny: untyped row mapping
  const episodeScenes: EpisodeSceneRef[] = ((episodeScenesRes?.data ?? []) as any[]).map(
    (s, i) => ({
      id: s.id as string,
      title: (s.title as string) ?? `Scène ${i + 1}`,
      order: i + 1,
      imageUrl: (s.image_url as string | null | undefined) ?? null,
      hasVideo: Boolean(s.video_url),
    }),
  );

  // biome-ignore lint/suspicious/noExplicitAny: untyped row mapping
  const characters: SceneEditViewCharacter[] = ((charsRes.data ?? []) as any[]).map(
    (c) => ({
      id: c.id,
      name: c.name,
      description: c.description ?? '',
      imageUrl: c.image_url ?? null,
    }),
  );

  // biome-ignore lint/suspicious/noExplicitAny: untyped row mapping
  const locations: SceneEditViewLocation[] = ((locsRes.data ?? []) as any[]).map(
    (l) => ({
      id: l.id,
      name: l.name,
      description: l.description ?? '',
      imageUrl: l.image_url ?? null,
    }),
  );

  // biome-ignore lint/suspicious/noExplicitAny: untyped jsonb
  const rawVariants: any[] = Array.isArray(row.image_variants)
    ? row.image_variants
    : [];
  const variants: SceneImageVariant[] = rawVariants
    .filter((v) => typeof v?.url === 'string')
    .map((v) => ({
      url: v.url,
      createdAt: typeof v.createdAt === 'number' ? v.createdAt : Date.now(),
    }));

  return {
    projectId: row.series_id,
    projectStyle: row.series?.style ?? 'natural',
    episodeTitle: row.episode?.title ?? '',
    scene: {
      id: row.id,
      title: row.title ?? '',
      action: row.action ?? '',
      dialogue: row.dialogue ?? '',
    },
    episodeScenes,
    characters,
    locations,
    image: {
      status: (row.image_status ?? 'idle') as SceneImageStatus,
      selectedUrl: row.image_url ?? null,
      variants,
      error: row.image_error ?? null,
      hint: typeof row.image_hint === 'string' ? row.image_hint : '',
    },
    video: {
      status: (row.video_status ?? 'idle') as SceneVideoStatus,
      url: row.video_url ?? null,
      provider: row.video_provider ?? null,
      jobId: row.video_job_id ?? null,
      error: row.video_error ?? null,
      durationSeconds:
        typeof row.video_duration_seconds === 'number'
          ? row.video_duration_seconds
          : null,
    },
  };
}

// ---------------------------------------------------------------------------
// Update scene
// ---------------------------------------------------------------------------

export const updateSceneAction = authActionClient
  .schema(
    z.object({
      id: z.string().uuid(),
      projectId: z.string().uuid(),
      title: z.string().min(1).max(200).optional(),
      action: z.string().optional(),
      dialogue: z.string().optional(),
    }),
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    const patch: Record<string, string> = {};
    if (parsedInput.title !== undefined) patch.title = parsedInput.title;
    if (parsedInput.action !== undefined) patch.action = parsedInput.action;
    if (parsedInput.dialogue !== undefined) patch.dialogue = parsedInput.dialogue;
    const { error } = await supabase
      .from('scenes')
      // biome-ignore lint/suspicious/noExplicitAny: column types pending sync
      .update(patch as any)
      .eq('id', parsedInput.id);
    if (error) throw new Error(error.message);
    revalidatePath(`/projects/${parsedInput.projectId}`);
    revalidatePath(`/projects/${parsedInput.projectId}/scenes/${parsedInput.id}`);
    return { id: parsedInput.id };
  });

// ---------------------------------------------------------------------------
// Update project style
// ---------------------------------------------------------------------------

export const updateProjectStyleAction = authActionClient
  .schema(z.object({ projectId: z.string().uuid(), style: z.string() }))
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    const { error } = await supabase
      .from('series')
      // biome-ignore lint/suspicious/noExplicitAny: style column pending types
      .update({ style: parsedInput.style } as any)
      .eq('id', parsedInput.projectId);
    if (error) throw new Error(error.message);
    revalidatePath(`/projects/${parsedInput.projectId}`);
    return { id: parsedInput.projectId };
  });

// ---------------------------------------------------------------------------
// Enrich scene with style — rewrites action+dialogue keeping the substance.
// ---------------------------------------------------------------------------

export const enrichSceneAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      action: z.string(),
      dialogue: z.string(),
      styleId: z.string(),
    }),
  )
  .action(async ({ parsedInput }) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('GEMINI_API_KEY manquant.');

    const style = stylePresetById(parsedInput.styleId);
    if (!style) throw new Error(`Style inconnu : ${parsedInput.styleId}`);

    const ai = new GoogleGenAI({ apiKey });

    const systemInstruction = [
      'Tu es script-doctor. Tu reçois l\'action et le dialogue d\'une scène et tu les RÉÉCRIS dans le style imposé.',
      '',
      '=== Règle de fidélité ===',
      'Tu dois préserver STRICTEMENT le contenu narratif fourni :',
      '  - Mêmes personnages présents.',
      '  - Mêmes événements (qui fait quoi, dans quel ordre).',
      '  - Mêmes répliques en termes de SENS — tu peux reformuler le ton, jamais inverser le propos.',
      '  - Si un détail n\'est pas fourni, ne l\'invente pas.',
      '',
      '=== Style à appliquer ===',
      style.prompt,
      '',
      'Retourne un objet JSON avec deux champs : "action" (le bloc d\'action réécrit) et "dialogue" (les répliques réécrites, format "Nom — réplique" une par ligne).',
    ].join('\n');

    const userMessage = [
      'Action actuelle :',
      parsedInput.action || '(vide)',
      '',
      'Dialogue actuel :',
      parsedInput.dialogue || '(vide)',
    ].join('\n');

    try {
      const response = await ai.models.generateContent({
        model: MODEL,
        contents: [{ role: 'user', parts: [{ text: userMessage }] }],
        config: {
          systemInstruction,
          temperature: 0.3,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              action: { type: Type.STRING },
              dialogue: { type: Type.STRING },
            },
            required: ['action', 'dialogue'],
          },
        },
      });
      const text = response.text;
      if (!text) throw new Error('Réponse vide.');
      const parsed = JSON.parse(text) as { action: string; dialogue: string };
      return parsed;
    } catch (err) {
      throw new Error(
        `Enrichissement échoué : ${err instanceof Error ? err.message : 'erreur'}`,
      );
    }
  });

// ---------------------------------------------------------------------------
// Move scene — swap with the immediate sibling above ("up") or below ("down")
// in the same episode. Used by the sidebar reorder buttons.
// ---------------------------------------------------------------------------

export const moveSceneAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      direction: z.enum(['up', 'down']),
    }),
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();

    // Load the source scene + its order_index in the episode.
    const { data: srcRow, error: srcErr } = await supabase
      .from('scenes')
      // biome-ignore lint/suspicious/noExplicitAny: cols pending sync
      .select('id, episode_id, order_index, series_id' as any)
      .eq('id', parsedInput.sceneId)
      .maybeSingle();
    if (srcErr) throw new Error(srcErr.message);
    if (!srcRow) throw new Error('Scène introuvable.');
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const src = srcRow as any;
    const srcOrder = (src.order_index as number) ?? 0;

    // Find the sibling we'll swap with — strictly the next neighbour in
    // the requested direction so a single click moves by 1 step.
    const { data: siblingRow } = await supabase
      .from('scenes')
      // biome-ignore lint/suspicious/noExplicitAny: cols pending sync
      .select('id, order_index' as any)
      // biome-ignore lint/suspicious/noExplicitAny: episode_id pending sync
      .eq('episode_id' as any, src.episode_id)
      [parsedInput.direction === 'up' ? 'lt' : 'gt'](
        'order_index' as any,
        srcOrder,
      )
      // biome-ignore lint/suspicious/noExplicitAny: order_index pending sync
      .order('order_index' as any, {
        ascending: parsedInput.direction === 'down',
      })
      .limit(1)
      .maybeSingle();
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const sibling = siblingRow as any;
    if (!sibling) {
      // Already at the edge — silent no-op so the UI doesn't error out.
      return { sceneId: parsedInput.sceneId, moved: false };
    }
    const siblingOrder = sibling.order_index as number;

    // Swap. Two-step to avoid colliding on a future unique index.
    await supabase
      .from('scenes')
      // biome-ignore lint/suspicious/noExplicitAny: cols
      .update({ order_index: -1 } as any)
      .eq('id', parsedInput.sceneId);
    await supabase
      .from('scenes')
      // biome-ignore lint/suspicious/noExplicitAny: cols
      .update({ order_index: srcOrder } as any)
      .eq('id', sibling.id);
    await supabase
      .from('scenes')
      // biome-ignore lint/suspicious/noExplicitAny: cols
      .update({ order_index: siblingOrder } as any)
      .eq('id', parsedInput.sceneId);

    revalidatePath(`/projects/${src.series_id}/scenes/${parsedInput.sceneId}`);
    revalidatePath(`/projects/${src.series_id}`);
    return { sceneId: parsedInput.sceneId, moved: true };
  });

// ---------------------------------------------------------------------------
// Split scene — when dialogue overflows Kling's 15s ceiling, cut at a line
// boundary and create a continuation scene right after this one in the same
// episode. Action stays on the first scene (it describes the same beat); the
// continuation scene starts with empty action and keeps the leftover dialogue.
// ---------------------------------------------------------------------------

export const splitSceneAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      /** Default: 70 syllables (~15s). UI may pass less for tighter cuts. */
      syllableBudget: z.number().int().min(10).max(200).optional(),
    }),
  )
  .action(async ({ parsedInput, ctx }) => {
    const { findSplitPoint, SYLLABLE_BUDGET } = await import(
      '@/app/(app-pages)/projects/_domain/dialogue-split'
    );
    const supabase = await createSupabaseClient();

    const { data: row, error } = await supabase
      .from('scenes')
      // biome-ignore lint/suspicious/noExplicitAny: cols
      .select(
        'id, title, action, dialogue, series_id, episode_id, location_id, order_index' as any,
      )
      .eq('id', parsedInput.sceneId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error('Scène introuvable.');
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const scene = row as any;

    const split = findSplitPoint(
      scene.dialogue ?? '',
      parsedInput.syllableBudget ?? SYLLABLE_BUDGET[15],
    );
    if (!split) {
      throw new Error(
        'Le dialogue tient déjà dans une scène — pas besoin de découper.',
      );
    }

    // 1. Trim the source scene's dialogue to the first segment.
    const trimmedDialogue = split.firstLines.join('\n');
    {
      const { error: updateErr } = await supabase
        .from('scenes')
        // biome-ignore lint/suspicious/noExplicitAny: cols
        .update({ dialogue: trimmedDialogue } as any)
        .eq('id', parsedInput.sceneId);
      if (updateErr) throw new Error(`update source scene: ${updateErr.message}`);
    }

    // 2. Insert the continuation scene in the same episode. To preserve
    //    chronology, we shift every scene whose order_index is greater than
    //    the source's by +1, then insert the new scene at source.order + 1.
    const sourceOrder = (scene.order_index as number) ?? 0;
    if (sourceOrder > 0) {
      // Increment downstream scenes (highest first to avoid unique-index
      // collisions if we ever add one). Plain UPDATE in a single statement.
      const { data: downstream } = await supabase
        .from('scenes')
        // biome-ignore lint/suspicious/noExplicitAny: cols pending sync
        .select('id, order_index' as any)
        // biome-ignore lint/suspicious/noExplicitAny: episode_id pending sync
        .eq('episode_id' as any, scene.episode_id)
        .gt('order_index' as any, sourceOrder)
        .order('order_index' as any, { ascending: false });
      // biome-ignore lint/suspicious/noExplicitAny: untyped rows
      for (const s of (downstream ?? []) as any[]) {
        await supabase
          .from('scenes')
          // biome-ignore lint/suspicious/noExplicitAny: cols
          .update({ order_index: s.order_index + 1 } as any)
          .eq('id', s.id);
      }
    }

    const continuationTitle =
      typeof scene.title === 'string' && scene.title.trim().length > 0
        ? `${scene.title.trim()} — suite`
        : 'Suite de scène';
    const { data: inserted, error: insertErr } = await supabase
      .from('scenes')
      .insert({
        title: continuationTitle,
        action: '',
        dialogue: split.rest.join('\n'),
        script: '',
        series_id: scene.series_id,
        owner_id: ctx.userId,
        location_id: scene.location_id,
        // biome-ignore lint/suspicious/noExplicitAny: episode_id col
        episode_id: scene.episode_id,
        order_index: sourceOrder + 1,
      } as any)
      .select('id')
      .single();
    if (insertErr) throw new Error(`insert continuation: ${insertErr.message}`);

    revalidatePath(
      `/projects/${scene.series_id}/scenes/${parsedInput.sceneId}`,
    );
    revalidatePath(`/projects/${scene.series_id}`);
    return {
      sourceSceneId: parsedInput.sceneId,
      continuationSceneId: inserted.id,
      firstSyllables: split.firstSyllables,
      restSyllables: split.restSyllables,
    };
  });

// ---------------------------------------------------------------------------
// Generate scene keyframe — Nano Banana Pro composes a still per scene from
// the Omni-compiled prompt + project reference photos. The user picks which
// variant becomes the canonical keyframe (later fed to Kling for video).
// ---------------------------------------------------------------------------

const sceneImageGenerator: SceneImageGenerator = new NanoBananaSceneImageGenerator();

export const generateSceneImagesAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      count: z.number().int().min(1).max(4).default(2),
      /** Optional iteration hint. When provided we persist it on the scene
       *  and feed it to the generator on top of the action / style. */
      hint: z.string().optional(),
    }),
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();

    // 1. Load scene + project context for the compiler.
    const { data: row, error } = await supabase
      .from('scenes')
      // biome-ignore lint/suspicious/noExplicitAny: action/dialogue/image_hint cols
      .select(
        `id, title, action, dialogue, image_hint, series_id,
         series:series(style)` as any,
      )
      .eq('id', parsedInput.sceneId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error('Scène introuvable.');
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const scene = row as any;
    const projectId: string = scene.series_id;
    const styleId: string = scene.series?.style ?? 'natural';

    // 2. Load characters + locations with their reference photos.
    const [charsRes, locsRes] = await Promise.all([
      supabase
        .from('characters')
        // biome-ignore lint/suspicious/noExplicitAny: image_url
        .select('id, name, description, image_url' as any)
        .eq('series_id', projectId),
      supabase
        .from('locations')
        // biome-ignore lint/suspicious/noExplicitAny: image_url
        .select('id, name, description, image_url' as any)
        .eq('series_id', projectId),
    ]);
    if (charsRes.error) throw new Error(charsRes.error.message);
    if (locsRes.error) throw new Error(locsRes.error.message);

    // biome-ignore lint/suspicious/noExplicitAny: untyped rows
    const characters = ((charsRes.data ?? []) as any[]).map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description ?? '',
      imageUrl: c.image_url ?? null,
    }));

    // 3. Compile Omni prompt for the LLM (same compiler the UI uses live).
    const omni = compileSceneToOmni({
      action: scene.action ?? '',
      dialogue: scene.dialogue ?? '',
      characters: characters.map((c) => ({
        id: c.id,
        name: c.name,
        description: c.description,
        imageUrl: c.imageUrl,
      })),
      style: stylePresetById(styleId) ?? null,
    });

    if (!omni.prompt) {
      throw new Error(
        'La scène est vide — écris au moins l\'action avant de générer.',
      );
    }

    // 4. Build the reference list. Only characters/locations actually
    //    mentioned in the scene get their photos attached, in order of
    //    first appearance, to keep the multimodal payload focused.
    const haystack = `${scene.action ?? ''}\n${scene.dialogue ?? ''}`.toLowerCase();
    const usedRefs: SceneKeyframeReference[] = [];
    const charsByOrder = [...characters]
      .filter((c) => c.imageUrl && haystack.includes(c.name.toLowerCase()))
      .sort((a, b) => {
        const ia = haystack.indexOf(a.name.toLowerCase());
        const ib = haystack.indexOf(b.name.toLowerCase());
        return ia - ib;
      });
    for (const c of charsByOrder) {
      if (!c.imageUrl) continue;
      usedRefs.push({
        label: c.name,
        description: c.description,
        imageUrl: c.imageUrl,
        kind: 'character',
      });
    }

    // biome-ignore lint/suspicious/noExplicitAny: untyped rows
    const locations = ((locsRes.data ?? []) as any[])
      .filter((l) => l.image_url && haystack.includes(l.name.toLowerCase()));
    for (const l of locations) {
      usedRefs.push({
        label: l.name,
        description: l.description ?? '',
        imageUrl: l.image_url,
        kind: 'location',
      });
    }

    // Lightweight payload audit so we can spot oversize / malformed inputs
    // when the SDK throws "fetch failed".
    console.log('[SceneImage] generating', {
      sceneId: parsedInput.sceneId,
      count: parsedInput.count,
      promptChars: omni.prompt.length,
      refs: usedRefs.map((r) => ({
        kind: r.kind,
        label: r.label,
        urlPrefix: r.imageUrl.slice(0, 30),
        urlLength: r.imageUrl.length,
      })),
    });

    // 5. Mark scene as generating BEFORE the call so the UI can poll/show.
    await updateSceneImage(supabase, parsedInput.sceneId, {
      image_status: 'generating',
      image_error: null,
    });

    // 6. Fan out N parallel calls, one per requested variant.
    // Resolve the hint: prefer what the user just typed in this submit
    // (parsedInput.hint), else fall back to the persisted image_hint.
    const effectiveHint =
      typeof parsedInput.hint === 'string'
        ? parsedInput.hint
        // biome-ignore lint/suspicious/noExplicitAny: untyped row
        : ((scene as any).image_hint ?? '');

    let outputs;
    try {
      outputs = await Promise.all(
        Array.from({ length: parsedInput.count }, () =>
          sceneImageGenerator.generate({
            prompt: omni.prompt,
            references: usedRefs,
            aspectRatio: '9:16',
            hint: effectiveHint,
          }),
        ),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur inconnue';
      await updateSceneImage(supabase, parsedInput.sceneId, {
        image_status: 'error',
        image_error: msg,
      });
      throw new Error(msg);
    }

    // 7. Persist variants. We append to existing list rather than replacing
    //    so the user can keep older drafts as they iterate.
    const { data: existingRow } = await supabase
      .from('scenes')
      // biome-ignore lint/suspicious/noExplicitAny: image_variants
      .select('image_variants' as any)
      .eq('id', parsedInput.sceneId)
      .maybeSingle();
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const prior: any[] = Array.isArray((existingRow as any)?.image_variants)
      ? (existingRow as any).image_variants
      : [];
    const now = Date.now();
    const newVariants = outputs.map((o, i) => ({
      url: o.imageUrl,
      createdAt: now + i,
    }));
    const merged = [...newVariants, ...prior].slice(0, 12); // cap to keep jsonb light

    // Persist the hint that drove this generation so it survives reloads
    // and the next "Re-générer" round picks the same baseline.
    // biome-ignore lint/suspicious/noExplicitAny: column types
    const finalPatch: any = {
      image_status: 'ready',
      image_variants: merged,
      image_error: null,
    };
    if (parsedInput.hint !== undefined) {
      finalPatch.image_hint = parsedInput.hint;
    }
    await updateSceneImage(supabase, parsedInput.sceneId, finalPatch);

    revalidatePath(
      `/projects/${projectId}/scenes/${parsedInput.sceneId}`,
    );
    return { variants: newVariants };
  });

/**
 * Internal helper: generate Phase 1 keyframes for a single scene without the
 * action client wrapper, so bulk actions can call it directly.
 * Returns null when the scene can't generate (no action / dialogue, etc.).
 */
async function generateSceneImagesCore(
  supabase: Awaited<ReturnType<typeof createSupabaseClient>>,
  sceneId: string,
  count: number,
): Promise<{ sceneId: string; variants: SceneImageVariant[] } | null> {
  const { data: row, error } = await supabase
    .from('scenes')
    // biome-ignore lint/suspicious/noExplicitAny: action/dialogue/image_hint cols
    .select(
      `id, action, dialogue, image_hint, series_id,
       series:series(style)` as any,
    )
    .eq('id', sceneId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) return null;
  // biome-ignore lint/suspicious/noExplicitAny: untyped row
  const scene = row as any;
  const projectId: string = scene.series_id;
  const styleId: string = scene.series?.style ?? 'natural';

  const [charsRes, locsRes] = await Promise.all([
    supabase
      .from('characters')
      // biome-ignore lint/suspicious/noExplicitAny: image_url
      .select('id, name, description, image_url' as any)
      .eq('series_id', projectId),
    supabase
      .from('locations')
      // biome-ignore lint/suspicious/noExplicitAny: image_url
      .select('id, name, description, image_url' as any)
      .eq('series_id', projectId),
  ]);
  if (charsRes.error) throw new Error(charsRes.error.message);
  if (locsRes.error) throw new Error(locsRes.error.message);

  // biome-ignore lint/suspicious/noExplicitAny: untyped rows
  const characters = ((charsRes.data ?? []) as any[]).map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description ?? '',
    imageUrl: c.image_url ?? null,
  }));

  const omni = compileSceneToOmni({
    action: scene.action ?? '',
    dialogue: scene.dialogue ?? '',
    characters,
    style: stylePresetById(styleId) ?? null,
  });
  if (!omni.prompt) return null;

  const haystack = `${scene.action ?? ''}\n${scene.dialogue ?? ''}`.toLowerCase();
  const usedRefs: SceneKeyframeReference[] = [];
  const charsByOrder = [...characters]
    .filter((c) => c.imageUrl && haystack.includes(c.name.toLowerCase()))
    .sort((a, b) => {
      const ia = haystack.indexOf(a.name.toLowerCase());
      const ib = haystack.indexOf(b.name.toLowerCase());
      return ia - ib;
    });
  for (const c of charsByOrder) {
    if (!c.imageUrl) continue;
    usedRefs.push({
      label: c.name,
      description: c.description,
      imageUrl: c.imageUrl,
      kind: 'character',
    });
  }
  // biome-ignore lint/suspicious/noExplicitAny: untyped rows
  const locations = ((locsRes.data ?? []) as any[])
    .filter((l) => l.image_url && haystack.includes(l.name.toLowerCase()));
  for (const l of locations) {
    usedRefs.push({
      label: l.name,
      description: l.description ?? '',
      imageUrl: l.image_url,
      kind: 'location',
    });
  }

  await updateSceneImage(supabase, sceneId, {
    image_status: 'generating',
    image_error: null,
  });

  // biome-ignore lint/suspicious/noExplicitAny: untyped row
  const persistedHint =
    typeof (scene as any).image_hint === 'string'
      ? (scene as any).image_hint
      : '';

  let outputs;
  try {
    outputs = await Promise.all(
      Array.from({ length: count }, () =>
        sceneImageGenerator.generate({
          prompt: omni.prompt,
          references: usedRefs,
          aspectRatio: '9:16',
          hint: persistedHint,
        }),
      ),
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erreur inconnue';
    await updateSceneImage(supabase, sceneId, {
      image_status: 'error',
      image_error: msg,
    });
    throw err;
  }

  const { data: existingRow } = await supabase
    .from('scenes')
    // biome-ignore lint/suspicious/noExplicitAny: image_variants
    .select('image_variants' as any)
    .eq('id', sceneId)
    .maybeSingle();
  // biome-ignore lint/suspicious/noExplicitAny: untyped row
  const prior: any[] = Array.isArray((existingRow as any)?.image_variants)
    ? (existingRow as any).image_variants
    : [];
  const now = Date.now();
  const newVariants = outputs.map((o, i) => ({
    url: o.imageUrl,
    createdAt: now + i,
  }));
  const merged = [...newVariants, ...prior].slice(0, 12);

  await updateSceneImage(supabase, sceneId, {
    image_status: 'ready',
    image_variants: merged,
    image_error: null,
  });

  return { sceneId, variants: newVariants };
}

/**
 * Bulk Phase 1: generate keyframes for every scene in an episode that has
 * action+dialogue but no validated keyframe yet. Limited concurrency (2)
 * to stay below Gemini's rate limits without dragging the wall clock.
 */
export const generateEpisodeImagesAction = authActionClient
  .schema(
    z.object({
      episodeId: z.string().uuid(),
      count: z.number().int().min(1).max(4).default(2),
      /** When false, scenes that already have a selected keyframe are skipped. */
      includeAlreadyValidated: z.boolean().default(false),
    }),
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();

    const { data: episodeRow, error: epErr } = await supabase
      .from('episodes')
      .select('series_id')
      .eq('id', parsedInput.episodeId)
      .maybeSingle();
    if (epErr) throw new Error(epErr.message);
    if (!episodeRow) throw new Error('Épisode introuvable.');
    const projectId = episodeRow.series_id as string;

    const { data: sceneRows, error: scenesErr } = await supabase
      .from('scenes')
      // biome-ignore lint/suspicious/noExplicitAny: cols pending sync
      .select('id, action, dialogue, image_url, created_at' as any)
      .eq('episode_id', parsedInput.episodeId)
      .order('created_at', { ascending: true });
    if (scenesErr) throw new Error(scenesErr.message);

    // biome-ignore lint/suspicious/noExplicitAny: untyped rows
    const scenes = ((sceneRows ?? []) as any[]).filter((s) => {
      if (!String(s.action ?? '').trim() && !String(s.dialogue ?? '').trim()) {
        return false; // empty scene — nothing to generate
      }
      if (!parsedInput.includeAlreadyValidated && s.image_url) {
        return false; // already validated, skip
      }
      return true;
    });

    const generated: string[] = [];
    const errors: Array<{ sceneId: string; message: string }> = [];

    // Concurrency = 2: enough to amortize, low enough to avoid quota errors.
    const queue = [...scenes];
    const workers = Array.from({ length: Math.min(2, queue.length) }, async () => {
      while (queue.length > 0) {
        const next = queue.shift();
        if (!next) break;
        try {
          await generateSceneImagesCore(supabase, next.id, parsedInput.count);
          generated.push(next.id);
        } catch (err) {
          errors.push({
            sceneId: next.id,
            message: err instanceof Error ? err.message : 'Erreur inconnue',
          });
        }
      }
    });
    await Promise.all(workers);

    revalidatePath(`/projects/${projectId}`);
    return {
      generated: generated.length,
      skipped: (sceneRows?.length ?? 0) - scenes.length,
      errors,
    };
  });

/**
 * Bypass Phase 1 entirely: the user uploads their own image and we set it
 * as the validated keyframe straight away. The image is also pushed onto
 * image_variants[] so it stays selectable later (and re-generations don't
 * lose it). Status flips to 'ready' so the rest of the pipeline (Phase 2)
 * unlocks immediately.
 */
export const importSceneImageAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      projectId: z.string().uuid(),
      /** Data URL or remote URL. Caller resizes via resize-image.ts. */
      imageUrl: z.string().min(1),
    }),
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    const { data: existingRow } = await supabase
      .from('scenes')
      // biome-ignore lint/suspicious/noExplicitAny: image_variants
      .select('image_variants' as any)
      .eq('id', parsedInput.sceneId)
      .maybeSingle();
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const prior: any[] = Array.isArray((existingRow as any)?.image_variants)
      ? (existingRow as any).image_variants
      : [];
    const merged = [
      { url: parsedInput.imageUrl, createdAt: Date.now() },
      ...prior.filter((v) => v?.url !== parsedInput.imageUrl),
    ].slice(0, 12);

    await updateSceneImage(supabase, parsedInput.sceneId, {
      image_status: 'ready',
      image_variants: merged,
      image_url: parsedInput.imageUrl,
      image_error: null,
    });
    revalidatePath(
      `/projects/${parsedInput.projectId}/scenes/${parsedInput.sceneId}`,
    );
    return { url: parsedInput.imageUrl };
  });

export const selectSceneImageAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      projectId: z.string().uuid(),
      url: z.string(),
    }),
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    await updateSceneImage(supabase, parsedInput.sceneId, {
      image_url: parsedInput.url,
    });
    revalidatePath(
      `/projects/${parsedInput.projectId}/scenes/${parsedInput.sceneId}`,
    );
    return { url: parsedInput.url };
  });

async function updateSceneImage(
  supabase: Awaited<ReturnType<typeof createSupabaseClient>>,
  sceneId: string,
  // biome-ignore lint/suspicious/noExplicitAny: column types
  patch: Record<string, any>,
): Promise<void> {
  const { error } = await supabase
    .from('scenes')
    // biome-ignore lint/suspicious/noExplicitAny: column types
    .update(patch as any)
    .eq('id', sceneId);
  if (error) throw new Error(`scenes image update: ${error.message}`);
}

/**
 * Build the prompt fed to Kling so that v3 + sound:on actually speaks the
 * scene's dialogue (and not just emits ambient noise).
 *
 * Format learned by trial: Kling responds best when each line is quoted
 * and prefixed by the speaker, with a final cue making the audio brief
 * explicit ("speaks the dialogue in French, lip-synced…").
 */
async function buildKlingPrompt({
  action,
  dialogue,
  durationSeconds,
}: {
  action: string;
  dialogue: string;
  durationSeconds: number;
}): Promise<string> {
  const { buildDialogueTimeline, renderTimelinePrompt } = await import(
    '@/app/(app-pages)/projects/_domain/dialogue-timeline'
  );

  const parts: string[] = [];
  if (action) {
    parts.push(action);
  } else {
    parts.push('Subtle camera push-in, natural ambient motion.');
  }

  if (dialogue.trim().length > 0) {
    const timeline = buildDialogueTimeline(dialogue, durationSeconds);
    parts.push('');
    if (timeline) {
      // Strict per-turn timeline so Kling doesn't synthesize multiple
      // voices at once. Every line gets its own non-overlapping window.
      parts.push(renderTimelinePrompt(timeline));
      parts.push('');
      parts.push(
        'Audio direction: clear French dialogue, lip-synced to the speaker active in the current window. Strict turn-taking, never two voices at the same time. Minimal ambient between turns.',
      );
    } else {
      parts.push('Audio: ambient soundscape matching the scene mood.');
    }
  } else {
    parts.push('Audio: ambient soundscape matching the scene mood.');
  }
  return parts.join('\n');
}

// ---------------------------------------------------------------------------
// Phase 2 — Animate the validated scene keyframe via Kling (image-to-video).
// ---------------------------------------------------------------------------

export const animateSceneAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      durationSeconds: z.number().int().min(3).max(15).optional(),
      aspectRatio: z.enum(['9:16', '16:9', '1:1']).optional(),
      provider: z.string().optional(), // route via the AI registry
    }),
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();

    // 1. Load the scene + the validated keyframe URL. The user MUST have
    //    selected a variant first (via Phase 1). If not, surface a clear
    //    error before we burn a Kling credit.
    const { data: row, error } = await supabase
      .from('scenes')
      // biome-ignore lint/suspicious/noExplicitAny: cols
      .select('id, action, dialogue, image_url, series_id' as any)
      .eq('id', parsedInput.sceneId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error('Scène introuvable.');
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const scene = row as any;
    if (!scene.image_url) {
      throw new Error(
        'Aucune image-clé sélectionnée. Génère et sélectionne une variante en Phase 1 avant d\'animer.',
      );
    }

    // 2. Build the motion prompt. Kling-v3 with sound:on can produce
    //    spoken dialogue when the prompt explicitly quotes the lines and
    //    asks for lip-synced French speech. We layer:
    //      - visual: stripped action (shot tags inline)
    //      - audio:  the dialogue lines, one quoted utterance per speaker
    //      - meta:   explicit "lip-synced French" cue + ambient sound
    const motionPrompt = await buildKlingPrompt({
      action: (scene.action ?? '').trim(),
      dialogue: (scene.dialogue ?? '').trim(),
      durationSeconds: parsedInput.durationSeconds ?? 5,
    });

    // 3. Mark scene as queued before the call. We persist the picked
    //    duration so the SRT/VTT subtitle generator can rebuild the
    //    exact same timeline that was fed into the Kling prompt.
    await updateSceneVideo(supabase, parsedInput.sceneId, {
      video_status: 'queued',
      video_provider: parsedInput.provider ?? null,
      video_error: null,
      video_duration_seconds: parsedInput.durationSeconds ?? 5,
    });

    // 4. Dispatch through the AI registry (default: Kling).
    let result;
    try {
      const provider = getVideoProvider(
        parsedInput.provider as VideoProviderId | undefined,
      );
      result = await provider.animate({
        imageUrl: scene.image_url,
        motionPrompt,
        durationSeconds: parsedInput.durationSeconds ?? 5,
        aspectRatio: parsedInput.aspectRatio ?? '9:16',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur inconnue';
      await updateSceneVideo(supabase, parsedInput.sceneId, {
        video_status: 'error',
        video_error: msg,
      });
      throw new Error(msg);
    }

    // 5. Persist whatever state the provider returned. Most async providers
    //    return queued+jobId here; the UI then polls.
    await updateSceneVideo(supabase, parsedInput.sceneId, {
      video_status: result.status,
      video_provider: result.provider,
      video_job_id: result.jobId ?? null,
      video_url: result.videoUrl ?? null,
      video_error: result.error ?? null,
    });

    revalidatePath(
      `/projects/${scene.series_id}/scenes/${parsedInput.sceneId}`,
    );
    return result;
  });

/**
 * Bulk Phase 2: fire Kling submits for every scene in an episode that has
 * a validated keyframe and isn't already animated / processing. The Kling
 * provider returns 'queued' + jobId immediately, so we kick all submits in
 * parallel — the existing per-scene polling UI takes over from there.
 *
 * Concurrency = 2 to keep parallel-task quota errors at bay (Kling 1303).
 */
export const animateEpisodeAction = authActionClient
  .schema(
    z.object({
      episodeId: z.string().uuid(),
      durationSeconds: z.number().int().min(3).max(15).optional(),
      aspectRatio: z.enum(['9:16', '16:9', '1:1']).optional(),
      provider: z.string().optional(),
    }),
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();

    const { data: episodeRow, error: epErr } = await supabase
      .from('episodes')
      .select('series_id')
      .eq('id', parsedInput.episodeId)
      .maybeSingle();
    if (epErr) throw new Error(epErr.message);
    if (!episodeRow) throw new Error('Épisode introuvable.');
    const projectId = episodeRow.series_id as string;

    const { data: sceneRows, error: scenesErr } = await supabase
      .from('scenes')
      // biome-ignore lint/suspicious/noExplicitAny: cols pending sync
      .select(
        'id, action, dialogue, image_url, video_status, series_id, created_at' as any,
      )
      .eq('episode_id', parsedInput.episodeId)
      .order('created_at', { ascending: true });
    if (scenesErr) throw new Error(scenesErr.message);

    // biome-ignore lint/suspicious/noExplicitAny: untyped rows
    const scenes = ((sceneRows ?? []) as any[]).filter((s) => {
      if (!s.image_url) return false; // need a validated keyframe
      // Skip scenes already in flight or done. The user can re-animate one
      // by one if they want a different result.
      if (s.video_status === 'queued' || s.video_status === 'processing') return false;
      if (s.video_status === 'ready') return false;
      return true;
    });

    const queued: Array<{ sceneId: string; jobId: string | null }> = [];
    const errors: Array<{ sceneId: string; message: string }> = [];

    const provider = getVideoProvider(
      parsedInput.provider as VideoProviderId | undefined,
    );
    const aspectRatio = parsedInput.aspectRatio ?? '9:16';
    const duration = parsedInput.durationSeconds ?? 10;

    const queue = [...scenes];
    const workers = Array.from({ length: Math.min(2, queue.length) }, async () => {
      while (queue.length > 0) {
        const scene = queue.shift();
        if (!scene) break;
        try {
          const motionPrompt = await buildKlingPrompt({
            action: String(scene.action ?? '').trim(),
            dialogue: String(scene.dialogue ?? '').trim(),
            durationSeconds: duration,
          });
          await updateSceneVideo(supabase, scene.id, {
            video_status: 'queued',
            video_provider: parsedInput.provider ?? null,
            video_error: null,
            video_duration_seconds: duration,
          });
          const result = await provider.animate({
            imageUrl: scene.image_url,
            motionPrompt,
            durationSeconds: duration,
            aspectRatio,
          });
          await updateSceneVideo(supabase, scene.id, {
            video_status: result.status,
            video_provider: result.provider,
            video_job_id: result.jobId ?? null,
            video_url: result.videoUrl ?? null,
            video_error: result.error ?? null,
          });
          queued.push({ sceneId: scene.id, jobId: result.jobId ?? null });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Erreur inconnue';
          await updateSceneVideo(supabase, scene.id, {
            video_status: 'error',
            video_error: msg,
          });
          errors.push({ sceneId: scene.id, message: msg });
        }
      }
    });
    await Promise.all(workers);

    revalidatePath(`/projects/${projectId}`);
    return {
      queued: queued.length,
      skipped: (sceneRows?.length ?? 0) - scenes.length,
      errors,
    };
  });

export const pollSceneVideoAction = authActionClient
  .schema(z.object({ sceneId: z.string().uuid() }))
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    const { data, error } = await supabase
      .from('scenes')
      // biome-ignore lint/suspicious/noExplicitAny: video cols
      .select(
        'video_provider, video_job_id, video_status, video_url, series_id' as any,
      )
      .eq('id', parsedInput.sceneId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const r = data as any;
    if (!r) throw new Error('Scène introuvable.');

    // Already settled — no provider call needed.
    if (
      r.video_status === 'ready' ||
      r.video_status === 'error' ||
      r.video_status === 'idle'
    ) {
      return {
        provider: r.video_provider ?? 'unknown',
        status: r.video_status as SceneVideoStatus,
        videoUrl: r.video_url ?? undefined,
        jobId: r.video_job_id ?? undefined,
      };
    }

    const provider = getVideoProvider(
      r.video_provider as VideoProviderId | undefined,
    );
    if (!provider.getStatus) {
      return {
        provider: provider.id,
        status: r.video_status as SceneVideoStatus,
        videoUrl: r.video_url ?? undefined,
        jobId: r.video_job_id ?? undefined,
      };
    }

    let result;
    try {
      if (!r.video_job_id) throw new Error('Aucun job_id à interroger.');
      result = await provider.getStatus(r.video_job_id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Polling échoué';
      await updateSceneVideo(supabase, parsedInput.sceneId, {
        video_status: 'error',
        video_error: msg,
      });
      throw new Error(msg);
    }

    await updateSceneVideo(supabase, parsedInput.sceneId, {
      video_status: result.status,
      video_url: result.videoUrl ?? null,
      video_error: result.error ?? null,
    });

    return result;
  });

async function updateSceneVideo(
  supabase: Awaited<ReturnType<typeof createSupabaseClient>>,
  sceneId: string,
  // biome-ignore lint/suspicious/noExplicitAny: column types
  patch: Record<string, any>,
): Promise<void> {
  const { error } = await supabase
    .from('scenes')
    // biome-ignore lint/suspicious/noExplicitAny: column types
    .update(patch as any)
    .eq('id', sceneId);
  if (error) throw new Error(`scenes video update: ${error.message}`);
}

// ---------------------------------------------------------------------------
// Generate dialogue — drafts spoken lines from action + cast + style.
// ---------------------------------------------------------------------------

export const generateDialogueAction = authActionClient
  .schema(
    z.object({
      action: z.string().min(1),
      characters: z.array(
        z.object({ name: z.string(), description: z.string().default('') }),
      ),
      styleId: z.string(),
      sceneTitle: z.string().optional(),
    }),
  )
  .action(async ({ parsedInput }) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('GEMINI_API_KEY manquant.');

    const style = stylePresetById(parsedInput.styleId);
    const ai = new GoogleGenAI({ apiKey });

    const cast = parsedInput.characters
      .map((c) =>
        c.description.trim()
          ? `  • ${c.name} — ${c.description}`
          : `  • ${c.name}`,
      )
      .join('\n');

    const systemInstruction = [
      'Tu es scénariste pour des mini-séries TikTok verticales (9:16).',
      'Tu reçois l\'action visuelle d\'une scène + le cast + un style. Tu écris UNIQUEMENT les dialogues.',
      '',
      '=== Règle de fidélité ===',
      '  • Tu colles à l\'action fournie : les répliques accompagnent ce qui est décrit, sans ajouter d\'événements.',
      '  • Tu utilises EXCLUSIVEMENT les personnages du cast ci-dessous. Si un personnage n\'est pas listé, ne le fais pas parler.',
      '  • Tu ne décris pas l\'action (pas de didascalies). Juste les répliques.',
      '  • Si un moment de l\'action est silencieux, ne force pas de dialogue.',
      '',
      'Cast disponible :',
      cast || '  (aucun — réponds avec un dialogue vide)',
      '',
      style && style.id !== 'natural'
        ? `Style à respecter dans le ton et le rythme :\n${style.prompt}`
        : 'Pas de style imposé : ton naturel, conversationnel.',
      '',
      '=== Format ===',
      '  • Une réplique par ligne, format strict : "Nom — réplique" (avec un tiret cadratin —).',
      '  • Maximum 8 répliques au total, sauf si l\'action est dense.',
      '  • Pas de balises, pas de numérotation, pas de description scénique.',
      '',
      'Retourne un objet JSON avec un seul champ "dialogue" contenant le bloc texte des répliques (lignes séparées par \\n).',
    ].join('\n');

    const userMessage = [
      parsedInput.sceneTitle ? `Titre de la scène : ${parsedInput.sceneTitle}` : '',
      '',
      'Action visuelle :',
      parsedInput.action,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const response = await ai.models.generateContent({
        model: MODEL,
        contents: [{ role: 'user', parts: [{ text: userMessage }] }],
        config: {
          systemInstruction,
          temperature: 0.4,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              dialogue: { type: Type.STRING },
            },
            required: ['dialogue'],
          },
        },
      });
      const text = response.text;
      if (!text) throw new Error('Réponse vide.');
      const parsed = JSON.parse(text) as { dialogue: string };
      return parsed;
    } catch (err) {
      throw new Error(
        `Génération du dialogue échouée : ${err instanceof Error ? err.message : 'erreur'}`,
      );
    }
  });

// ---------------------------------------------------------------------------
// Sequence — "director mode": LLM picks shot type + framed subjects per beat.
// ---------------------------------------------------------------------------

const SHOT_TAG_IDS = [
  'TGP', 'GP', 'PR', 'PM', 'PA', 'PL', 'TPL',
  '2P', 'OTS', 'POV', 'CP', 'PG', 'INC', 'INS', 'AER', 'TRV',
] as const;

export const sequenceSceneAction = authActionClient
  .schema(
    z.object({
      action: z.string(),
      dialogue: z.string(),
      /** Project cast — names the LLM is allowed to put in `subjects`. */
      cast: z.array(z.string()).default([]),
    }),
  )
  .action(async ({ parsedInput }) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('GEMINI_API_KEY manquant.');

    const ai = new GoogleGenAI({ apiKey });

    const systemInstruction = buildDirectorSystemInstruction(parsedInput.cast);
    const userMessage = [
      'Action :',
      parsedInput.action || '(vide)',
      '',
      'Dialogue :',
      parsedInput.dialogue || '(vide)',
      '',
      `Cast disponible : ${parsedInput.cast.join(', ') || '(aucun)'}`,
    ].join('\n');

    try {
      const response = await ai.models.generateContent({
        model: MODEL,
        contents: [{ role: 'user', parts: [{ text: userMessage }] }],
        config: {
          systemInstruction,
          temperature: 0.2,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              beats: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    action: { type: Type.STRING },
                    dialogue: { type: Type.STRING },
                    shotPlan: {
                      type: Type.STRING,
                      enum: [...SHOT_TAG_IDS],
                    },
                    subjects: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                  },
                  required: ['action', 'dialogue', 'shotPlan', 'subjects'],
                },
              },
            },
            required: ['beats'],
          },
        },
      });
      const text = response.text;
      if (!text) throw new Error('Réponse vide.');
      const parsed = JSON.parse(text) as {
        beats: Array<{
          action: string;
          dialogue: string;
          shotPlan: string;
          subjects: string[];
        }>;
      };
      return parsed;
    } catch (err) {
      throw new Error(
        `Séquencage échoué : ${err instanceof Error ? err.message : 'erreur'}`,
      );
    }
  });

function buildDirectorSystemInstruction(cast: string[]): string {
  return [
    'Tu es RÉALISATEUR / chef opérateur expérimenté.',
    'Tu reçois l\'action et le dialogue d\'une scène. Tu produis une SHOT LIST cinématographique : un découpage en plans, chacun avec son cadre choisi selon les conventions classiques du cinéma.',
    '',
    '=== Règles de réalisation à appliquer ===',
    '  • Début de scène : un plan large (PL ou TPL) pour situer le décor et les personnages.',
    '  • Personnage parle : alterner entre OTS (sur l\'épaule de l\'auditeur) et PR/GP (sur le speaker). Évite de garder le même cadre sur 2 répliques consécutives.',
    '  • Réaction émotionnelle, regard appuyé : GP (gros plan) ou TGP (très gros plan).',
    '  • Action physique (entrée, geste) : PM ou PL pour montrer le corps en mouvement.',
    '  • Détail à montrer (objet, main, regard) : INS (insert) ou TGP.',
    '  • Tension, déséquilibre : INC (plan incliné) ou CP (contre-plongée).',
    '  • Domination / vulnérabilité : CP pour dominant, PG pour vulnérable.',
    '  • POV : seulement quand on doit voir littéralement ce que voit le personnage.',
    '  • Variation : ne mets pas le même plan sur 3 beats d\'affilée — on change de cadre pour garder le rythme.',
    '',
    '=== Règle de fidélité ===',
    '  • N\'invente pas de répliques absentes. Reprends le dialogue mot pour mot.',
    '  • N\'invente pas d\'action absente. Reformule éventuellement, mais sans ajouter d\'événement.',
    '  • Si une action n\'a pas de dialogue, mets dialogue: "".',
    '  • Garde l\'ordre chronologique.',
    '',
    '=== Format de sortie ===',
    'Tu retournes un tableau "beats". Chaque beat = un plan filmé. Champs :',
    '  • action : ce que la caméra cadre à ce moment (1 phrase).',
    '  • dialogue : la réplique exacte prononcée pendant ce plan, ou "" si silence.',
    '  • shotPlan : un des codes suivants — TGP, GP, PR, PM, PA, PL, TPL, 2P, OTS, POV, CP, PG, INC, INS, AER, TRV.',
    `  • subjects : les noms des personnages dans le cadre, choisis UNIQUEMENT parmi ce cast : [${cast.join(', ') || 'aucun'}]. Tableau vide si plan d\'insert d\'objet.`,
    '',
    'Vise 4 à 10 beats selon la densité de la scène. Réponds UNIQUEMENT avec le JSON.',
  ].join('\n');
}

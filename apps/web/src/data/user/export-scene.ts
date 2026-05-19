'use server';

/**
 * Server actions for the "Export to platform" feature — fetch the
 * scene + characters, run the shared pipeline, hand the result to the
 * picked platform adapter, return the pack to the UI.
 *
 * Does NOT call any paid API. Translation calls to Gemini happen
 * inside the pipeline (same as the productive path) so the user might
 * want to keep their GEMINI_API_KEY around even for export-only work.
 */

import { z } from 'zod';
import { authActionClient } from '@/lib/safe-action';
import { createSupabaseClient } from '@/supabase-clients/server';
import { buildSceneAnimateInputs } from '@/app/(app-pages)/projects/_domain/scene-animate-pipeline';
import {
  getVideoProvider,
  videoProviders,
  type VideoProviderId,
} from '@/app/(app-pages)/storyboards/_domain/ai-registry';
import {
  getAdapter,
  listAvailablePlatformsForAction,
  type ExportPack,
  type ExportPlatformId,
} from '@/lib/exporters';
// Side-effect imports — guarantee adapters register even when the
// barrel's import gets tree-shaken in the Next.js server bundle. Add
// one line per new adapter.
import '@/lib/exporters/adapters/scene-animate-kling';
import type { SceneAnimateExportInput } from '@/lib/exporters/adapters/scene-animate-kling';

const sceneVideoProviderIds = Object.keys(videoProviders) as [
  VideoProviderId,
  ...VideoProviderId[],
];

const platformIdEnum = z.enum([
  'kling',
  'grok',
  'gemini-studio',
  'runway',
  'sora',
  'midjourney',
]);

/**
 * Build the export pack for animating a scene on the chosen platform.
 * Mirrors the input prep of animateSceneAction without touching credit
 * holds, status updates, Inngest, or the keyframe pre-composition
 * fallback (the platform UI handles refs differently — we expose them
 * raw and let the user upload them).
 */
export const exportSceneAnimateAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      platformId: platformIdEnum,
      durationSeconds: z.number().int().min(1).max(15).optional(),
      aspectRatio: z
        .enum(['9:16', '16:9', '1:1', '4:3', '3:4', '3:2', '2:3'])
        .optional(),
      resolution: z.enum(['480p', '720p', '1080p']).optional(),
      /** Hint provider — used only to decide whether to denormalize the
       *  Omni grammar (Kling Omni keeps it, others drop it). Doesn't
       *  affect what gets exported. */
      providerHint: z.enum(sceneVideoProviderIds).optional(),
    }),
  )
  .action(async ({ parsedInput, ctx }): Promise<ExportPack> => {
    const supabase = await createSupabaseClient();

    const { data: row, error } = await supabase
      .from('scenes')
      // biome-ignore lint/suspicious/noExplicitAny: cols pending types
      .select(
        'id, action, dialogue, action_plan, start_image_url, end_image_url, series_id, opening_beat_seconds, closing_beat_seconds, video_language, episode_id, series:series(style), episode:episodes(title)' as any,
      )
      .eq('id', parsedInput.sceneId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error('Scène introuvable.');
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const scene = row as any;

    const { data: charsRows } = await supabase
      .from('characters')
      // biome-ignore lint/suspicious/noExplicitAny: cols pending types
      .select(
        'id, name, description, image_url, kling_element_id, visual_descriptor' as any,
      )
      .eq('series_id', scene.series_id);

    // biome-ignore lint/suspicious/noExplicitAny: untyped rows
    const characters = ((charsRows ?? []) as any[]).map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description ?? '',
      imageUrl: c.image_url ?? null,
      visualDescriptor: c.visual_descriptor ?? null,
      klingElementId: c.kling_element_id ? String(c.kling_element_id) : null,
    }));

    const provider = getVideoProvider(
      parsedInput.providerHint as VideoProviderId | undefined,
    );
    const durationSeconds = parsedInput.durationSeconds ?? 5;
    const aspectRatio = parsedInput.aspectRatio ?? '9:16';

    const pipelineOutput = await buildSceneAnimateInputs({
      userId: ctx.userId,
      scene: {
        action: scene.action ?? null,
        action_plan: scene.action_plan ?? null,
        dialogue: scene.dialogue ?? null,
        start_image_url: scene.start_image_url ?? null,
        end_image_url: scene.end_image_url ?? null,
        video_language: scene.video_language ?? null,
        series_id: scene.series_id ?? null,
        opening_beat_seconds: scene.opening_beat_seconds ?? null,
        closing_beat_seconds: scene.closing_beat_seconds ?? null,
        series: scene.series ?? null,
      },
      characters,
      provider: {
        id: provider.id,
        supportsOmniGrammar: provider.capabilities.supportsOmniGrammar ?? false,
      },
      durationSeconds,
      aspectRatio,
      resolution: parsedInput.resolution,
    });

    const adapter = getAdapter<SceneAnimateExportInput>(
      'scene_animate',
      parsedInput.platformId as ExportPlatformId,
    );
    if (!adapter) {
      throw new Error(
        `Aucun adapter d'export pour scene_animate × ${parsedInput.platformId}.`,
      );
    }

    // Short label for filenames: episode + scene short id.
    const epTitle =
      typeof scene.episode?.title === 'string' ? scene.episode.title : '';
    const sceneLabel = `${epTitle.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'ep'}_${parsedInput.sceneId.slice(0, 8)}`;

    const pack = await adapter.build({
      pipelineOutput,
      durationSeconds,
      aspectRatio,
      resolution: parsedInput.resolution,
      sceneLabel,
    });

    return pack;
  });

/**
 * Lists the platforms the user can pick from for a given action. Used
 * by the dropdown in the export dialog. Pure read — no auth needed in
 * principle, but we keep it behind authActionClient for consistency.
 */
export const listSceneAnimatePlatformsAction = authActionClient
  .schema(z.object({}).optional())
  .action(async () => {
    return listAvailablePlatformsForAction('scene_animate');
  });

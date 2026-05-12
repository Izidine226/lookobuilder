'use server';

/**
 * Image-to-video animation server actions.
 *
 * The caller owns a shot row whose selected variant holds the still image.
 * We route the animate() call through the AI registry, persist provider /
 * job_id / status on the shot, and return the current state. The client
 * then polls pollShotAnimationAction until status === 'ready'.
 */

import {
  getVideoProvider,
  listConfiguredVideoProviders,
  type VideoProviderDescriptor,
  type VideoProviderId,
  videoProviders,
} from '@/app/(app-pages)/storyboards/_domain/ai-registry';
import { authActionClient } from '@/lib/safe-action';
import { createSupabaseClient } from '@/supabase-clients/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

const providerIds = Object.keys(videoProviders) as [VideoProviderId, ...VideoProviderId[]];

const animateSchema = z.object({
  shotId: z.string().uuid(),
  motionPrompt: z.string().min(1).max(2000),
  durationSeconds: z.number().int().min(1).max(15).optional(),
  aspectRatio: z
    .enum(['9:16', '16:9', '1:1', '4:3', '3:4', '3:2', '2:3'])
    .optional(),
  resolution: z.enum(['480p', '720p', '1080p']).optional(),
  provider: z.enum(providerIds).optional(),
});

export const animateShotAction = authActionClient
  .schema(animateSchema)
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();

    // 1. Load shot + its selected variant's image URL + the parent series_id for character lookup.
    const { data: shot, error: shotErr } = await supabase
      .from('shots')
      .select(
        `id, scene_id, scenes(series_id), shot_variants(id, image_url, is_selected)`,
      )
      .eq('id', parsedInput.shotId)
      .maybeSingle();
    if (shotErr) throw new Error(shotErr.message);
    if (!shot) throw new Error('Shot introuvable.');

    // biome-ignore lint/suspicious/noExplicitAny: untyped nested select
    const seriesId = (shot as any).scenes?.series_id;
    const { data: characters } = await supabase
      .from('characters')
      .select('name, visual_descriptor, image_url')
      .eq('series_id', seriesId);

    // biome-ignore lint/suspicious/noExplicitAny: untyped nested select
    const variants: any[] = (shot as any).shot_variants ?? [];
    const selected = variants.find((v) => v.is_selected) ?? variants[0];
    if (!selected?.image_url) {
      throw new Error(
        'Aucune variante sélectionnée. Choisis une image avant d\'animer.',
      );
    }

    // 2. Mark shot as queued before calling the provider.
    await updateShotVideo(supabase, parsedInput.shotId, {
      video_status: 'queued',
      video_provider: parsedInput.provider ?? null,
      video_error: null,
    });

    // 3. Dispatch through the registry.
    let result;
    try {
      const provider = getVideoProvider(
        parsedInput.provider as VideoProviderId | undefined,
      );
      result = await provider.animate({
        imageUrl: selected.image_url,
        motionPrompt: parsedInput.motionPrompt,
        durationSeconds: parsedInput.durationSeconds,
        aspectRatio: parsedInput.aspectRatio,
        resolution: parsedInput.resolution,
        references: (characters ?? []).map((c) => ({
          label: c.name,
          visualDescriptor: c.visual_descriptor,
          url: c.image_url ?? '',
        })),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur inconnue';
      await updateShotVideo(supabase, parsedInput.shotId, {
        video_status: 'error',
        video_error: msg,
      });
      throw new Error(msg);
    }

    // 4. Persist whatever state the provider returned.
    await updateShotVideo(supabase, parsedInput.shotId, {
      video_status: result.status,
      video_provider: result.provider,
      video_job_id: result.jobId ?? null,
      video_url: result.videoUrl ?? null,
      video_error: result.error ?? null,
    });

    revalidatePath(`/projects`);
    return result;
  });

/**
 * Returns the list of video providers the current deployment can actually
 * use (credentials present) along with their capabilities. Used by the UI
 * to render a provider picker and gate input fields per provider.
 */
export const listVideoProvidersAction = authActionClient
  .schema(z.object({}).optional())
  .action(async (): Promise<VideoProviderDescriptor[]> => {
    return listConfiguredVideoProviders();
  });

export const pollShotAnimationAction = authActionClient
  .schema(z.object({ shotId: z.string().uuid() }))
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();

    // Read current state.
    const { data, error } = await supabase
      .from('shots')
      // biome-ignore lint/suspicious/noExplicitAny: video columns pending gen-types
      .select('video_provider, video_job_id, video_status, video_url' as any)
      .eq('id', parsedInput.shotId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    // biome-ignore lint/suspicious/noExplicitAny: untyped row
    const row = data as any;
    if (!row) throw new Error('Shot introuvable.');

    // Already settled — no external call needed.
    if (row.video_status === 'ready' || row.video_status === 'error' || row.video_status === 'idle') {
      return {
        provider: row.video_provider ?? 'unknown',
        status: row.video_status,
        videoUrl: row.video_url ?? undefined,
        jobId: row.video_job_id ?? undefined,
      };
    }

    // Poll the provider.
    const provider = getVideoProvider(
      row.video_provider as VideoProviderId | undefined,
    );
    if (!provider.getStatus) {
      // Provider doesn't support polling — leave as-is.
      return {
        provider: provider.id,
        status: row.video_status as
          | 'idle' | 'queued' | 'processing' | 'ready' | 'error',
        videoUrl: row.video_url ?? undefined,
        jobId: row.video_job_id ?? undefined,
      };
    }

    let result;
    try {
      if (!row.video_job_id) {
        throw new Error('Aucun job_id à interroger.');
      }
      result = await provider.getStatus(row.video_job_id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Polling échoué';
      await updateShotVideo(supabase, parsedInput.shotId, {
        video_status: 'error',
        video_error: msg,
      });
      throw new Error(msg);
    }

    await updateShotVideo(supabase, parsedInput.shotId, {
      video_status: result.status,
      video_url: result.videoUrl ?? null,
      video_error: result.error ?? null,
    });

    return result;
  });

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function updateShotVideo(
  supabase: Awaited<ReturnType<typeof createSupabaseClient>>,
  shotId: string,
  // biome-ignore lint/suspicious/noExplicitAny: video columns pending gen-types
  patch: Record<string, any>,
): Promise<void> {
  const { error } = await supabase
    .from('shots')
    // biome-ignore lint/suspicious/noExplicitAny: video columns pending gen-types
    .update(patch as any)
    .eq('id', shotId);
  if (error) throw new Error(`shot video update: ${error.message}`);
}

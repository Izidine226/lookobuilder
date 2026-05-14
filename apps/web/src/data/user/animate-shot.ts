'use server';

/**
 * Image-to-video animation server actions.
 *
 * The caller owns a shot row whose selected variant holds the still image.
 * The action holds credits + dispatches an Inngest event; the worker
 * (`generate-shot-video`) runs the provider, polls, and persists the
 * final state on the shot row. UI listens via Realtime.
 */

import {
  getVideoProvider,
  listConfiguredVideoProviders,
  type VideoProviderDescriptor,
  type VideoProviderId,
  videoProviders,
} from '@/app/(app-pages)/storyboards/_domain/ai-registry';
import {
  holdCredits,
  InsufficientCreditsError,
} from '@/lib/credits/credit-service';
import { inngest } from '@/lib/inngest/client';
import { estimateVideoCost } from '@/lib/inngest/pricing';
import { logger, newTraceId } from '@/lib/logging/logger';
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
  .action(async ({ parsedInput, ctx }) => {
    const supabase = await createSupabaseClient();

    // 1. Load shot + variant image + series_id for character refs.
    const { data: shot, error: shotErr } = await supabase
      .from('shots')
      .select(
        // biome-ignore lint/suspicious/noExplicitAny: nested join not in types
        `id, scene_id, scenes:scenes(series_id), shot_variants(id, image_url, is_selected)` as any,
      )
      .eq('id', parsedInput.shotId)
      .maybeSingle();
    if (shotErr) throw new Error(shotErr.message);
    if (!shot) throw new Error('Shot introuvable.');

    // biome-ignore lint/suspicious/noExplicitAny: untyped nested join
    const seriesId: string | undefined = (shot as any).scenes?.series_id;

    // biome-ignore lint/suspicious/noExplicitAny: untyped nested select
    const variants: any[] = (shot as any).shot_variants ?? [];
    const selected = variants.find((v) => v.is_selected) ?? variants[0];
    if (!selected?.image_url) {
      throw new Error(
        'Aucune variante sélectionnée. Choisis une image avant d\'animer.',
      );
    }

    // Character references for the provider (preserved from the
    // overhaul — passed through the Inngest event payload).
    const { data: characters } = seriesId
      ? await supabase
          .from('characters')
          .select('name, visual_descriptor, image_url')
          .eq('series_id', seriesId)
      : { data: [] as Array<{ name: string; visual_descriptor: string | null; image_url: string | null }> };

    const references = (characters ?? []).map((c) => ({
      url: c.image_url ?? '',
      label: c.name,
      kind: 'character' as const,
      visualDescriptor: c.visual_descriptor,
    }));

    const provider = getVideoProvider(
      parsedInput.provider as VideoProviderId | undefined,
    );

    // 2. Mark shot as queued. The worker takes it from here.
    await updateShotVideo(supabase, parsedInput.shotId, {
      video_status: 'queued',
      video_provider: provider.id,
      video_error: null,
    });

    // 3. Pre-flight credit check + hold. Refuse upfront when balance is
    //    too low — much better than failing mid-pipeline.
    const durationForCost = parsedInput.durationSeconds ?? 5;
    const providerUsd = estimateVideoCost(provider.id, durationForCost) ?? 0;
    const traceId = newTraceId();
    logger.info({
      source: 'action',
      event: 'action.animate_shot.started',
      user_id: ctx.userId,
      shot_id: parsedInput.shotId,
      provider: provider.id,
      trace_id: traceId,
      status: 'started',
      metadata: {
        duration_seconds: durationForCost,
        aspect_ratio: parsedInput.aspectRatio,
      },
    });
    let creditHoldTxId: string | undefined;
    try {
      const hold = await holdCredits({
        user_id: ctx.userId,
        operation: 'video_gen',
        provider_cost_usd: providerUsd,
        provider: provider.id,
        model: provider.id,
        ref_kind: 'shot',
        ref_id: parsedInput.shotId,
        description: `Animate shot (${provider.id}, ${durationForCost}s)`,
        metadata: {
          aspect_ratio: parsedInput.aspectRatio,
          resolution: parsedInput.resolution,
          trace_id: traceId,
        },
      });
      creditHoldTxId = hold.tx_id;
    } catch (err) {
      if (err instanceof InsufficientCreditsError) {
        await updateShotVideo(supabase, parsedInput.shotId, {
          video_status: 'idle',
          video_error: err.message,
        });
        throw new Error(err.message);
      }
      throw err;
    }

    await inngest.send({
      name: 'shot/video.requested',
      data: {
        user_id: ctx.userId,
        shot_id: parsedInput.shotId,
        // biome-ignore lint/suspicious/noExplicitAny: untyped row
        scene_id: (shot as any).scene_id,
        series_id: seriesId,
        provider: provider.id,
        motion_prompt: parsedInput.motionPrompt,
        start_image_url: selected.image_url,
        references,
        duration_seconds: durationForCost,
        aspect_ratio: parsedInput.aspectRatio,
        resolution: parsedInput.resolution,
        credit_hold_tx_id: creditHoldTxId,
        trace_id: traceId,
      },
    });

    revalidatePath(`/projects`);
    // Backwards-compatible return shape — UI reads jobId / videoUrl /
    // error from this object even though they only land on the row later
    // via the Inngest worker.
    const queued: {
      provider: string;
      status: 'idle' | 'queued' | 'processing' | 'ready' | 'error';
      shotId: string;
      jobId: string | undefined;
      videoUrl: string | undefined;
      error: string | undefined;
    } = {
      provider: provider.id,
      status: 'queued',
      shotId: parsedInput.shotId,
      jobId: undefined,
      videoUrl: undefined,
      error: undefined,
    };
    return queued;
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

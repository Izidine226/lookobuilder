/**
 * Inngest worker — animate a shot's start frame into a video clip.
 *
 * Mirror of `generate-scene-video` for the per-shot pipeline. The two
 * exist as separate functions (rather than one with a polymorphic target)
 * so concurrency, retries and observability are tracked independently in
 * the Inngest dashboard.
 */

import { NonRetriableError } from "inngest";
import { inngest } from "@/lib/inngest/client";
import { commitHold, refundHold } from "@/lib/credits/credit-service";
import { shotVideoRequested } from "@/lib/inngest/events";
import { estimateVideoCost } from "@/lib/inngest/pricing";
import { recordUsage } from "@/lib/inngest/usage-tracker";
import { getSupabaseServiceClient } from "@/lib/inngest/supabase-service";
import { runVideoGeneration } from "@/lib/inngest/video-polling";
import { logger } from "@/lib/logging/logger";
import {
  getVideoProvider,
  type VideoProviderId,
} from "@/app/(app-pages)/storyboards/_domain/ai-registry";

export const generateShotVideo = inngest.createFunction(
  {
    id: "generate-shot-video",
    name: "Generate shot video clip",
    triggers: [shotVideoRequested],
    concurrency: { key: "event.data.user_id", limit: 2 },
    retries: 1,
  },
  async ({ event, step, runId }) => {
    const data = event.data;
    const provider = getVideoProvider(data.provider as VideoProviderId);
    const logCtx = {
      source: "inngest" as const,
      user_id: data.user_id,
      series_id: data.series_id ?? null,
      scene_id: data.scene_id,
      shot_id: data.shot_id,
      provider: provider.id,
      model: provider.id,
      inngest_run_id: runId,
      inngest_event_id: event.id,
      trace_id: data.trace_id ?? null,
    };
    const startedAt = Date.now();
    logger.info({
      ...logCtx,
      event: "inngest.shot_video.started",
      status: "started",
      metadata: {
        duration_seconds: data.duration_seconds,
        has_credit_hold: Boolean(data.credit_hold_tx_id),
      },
    });

    await step.run("mark-processing", async () => {
      const supabase = getSupabaseServiceClient();
      // biome-ignore lint/suspicious/noExplicitAny: typed columns vary per migration
      await (supabase.from("shots") as any)
        .update({
          video_status: "processing",
          video_provider: provider.id,
          video_error: null,
        })
        .eq("id", data.shot_id);
    });

    try {
      const result = await runVideoGeneration({
        provider,
        input: {
          imageUrl: data.start_image_url,
          endImageUrl: data.end_image_url,
          references: data.references,
          motionPrompt: data.motion_prompt,
          durationSeconds: data.duration_seconds,
          aspectRatio: data.aspect_ratio,
          resolution: data.resolution,
        },
        step,
      });

      await step.run("save-video", async () => {
        const supabase = getSupabaseServiceClient();
        // biome-ignore lint/suspicious/noExplicitAny: typed columns vary per migration
        await (supabase.from("shots") as any)
          .update({
            video_status: "ready",
            video_url: result.videoUrl ?? null,
            video_job_id: result.jobId ?? null,
            video_provider: result.provider,
            video_error: null,
          })
          .eq("id", data.shot_id);
      });

      await step.run("record-usage", () =>
        recordUsage({
          user_id: data.user_id,
          series_id: data.series_id ?? null,
          scene_id: data.scene_id,
          shot_id: data.shot_id,
          provider: provider.id,
          model: provider.id,
          operation: "video_gen",
          cost_usd: data.duration_seconds
            ? estimateVideoCost(provider.id, data.duration_seconds)
            : null,
          duration_seconds: data.duration_seconds ?? null,
          inngest_run_id: runId,
          inngest_event_id: event.id,
          metadata: {
            job_id: result.jobId,
            aspect_ratio: data.aspect_ratio,
            resolution: data.resolution,
          },
        }),
      );

      if (data.credit_hold_tx_id) {
        await step.run("commit-hold", () =>
          commitHold({
            user_id: data.user_id,
            hold_tx_id: data.credit_hold_tx_id as string,
            actual_usd_cost: data.duration_seconds
              ? estimateVideoCost(provider.id, data.duration_seconds) ?? undefined
              : undefined,
            operation: "video_gen",
            description: `Settle hold for shot ${data.shot_id}`,
            metadata: { shot_id: data.shot_id, provider: provider.id },
          }),
        );
      }

      logger.info({
        ...logCtx,
        event: "inngest.shot_video.ok",
        status: "ok",
        duration_ms: Date.now() - startedAt,
        metadata: { video_url: result.videoUrl, job_id: result.jobId },
      });
      return {
        shot_id: data.shot_id,
        video_url: result.videoUrl,
        provider: result.provider,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      logger.error({
        ...logCtx,
        event: "inngest.shot_video.error",
        status: "error",
        duration_ms: Date.now() - startedAt,
        error_message: message,
      });

      await step.run("mark-error", async () => {
        const supabase = getSupabaseServiceClient();
        // biome-ignore lint/suspicious/noExplicitAny: typed columns vary per migration
        await (supabase.from("shots") as any)
          .update({
            video_status: "error",
            video_error: message,
          })
          .eq("id", data.shot_id);
      });

      await step.run("record-error-usage", () =>
        recordUsage({
          user_id: data.user_id,
          series_id: data.series_id ?? null,
          scene_id: data.scene_id,
          shot_id: data.shot_id,
          provider: provider.id,
          model: provider.id,
          operation: "video_gen",
          duration_seconds: data.duration_seconds ?? null,
          status: "error",
          error_message: message,
          inngest_run_id: runId,
          inngest_event_id: event.id,
        }),
      );

      if (data.credit_hold_tx_id) {
        await step.run("refund-hold", () =>
          refundHold({
            user_id: data.user_id,
            hold_tx_id: data.credit_hold_tx_id as string,
            reason: `Refund: shot video failed (${message.slice(0, 200)})`,
            metadata: { shot_id: data.shot_id, provider: provider.id },
          }),
        );
      }

      if (err instanceof NonRetriableError) throw err;
      throw new NonRetriableError(message);
    }
  },
);

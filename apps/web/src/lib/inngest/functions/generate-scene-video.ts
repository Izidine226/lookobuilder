/**
 * Inngest worker — animate a scene's start frame into a video clip.
 *
 * Provider-agnostic: dispatches to whatever VideoGenerator the registry
 * resolves for `event.data.provider`. Today: Kling (v3 / v1.6 / omni),
 * Grok Imagine, Seedance.
 *
 * Persists status transitions on the `scenes` row so the UI can react via
 * Realtime. Cost is recorded on success and on error.
 */

import { NonRetriableError } from "inngest";
import { inngest } from "@/lib/inngest/client";
import { commitHold, refundHold } from "@/lib/credits/credit-service";
import { sceneVideoRequested } from "@/lib/inngest/events";
import { estimateVideoCost } from "@/lib/inngest/pricing";
import { recordUsage } from "@/lib/inngest/usage-tracker";
import { getSupabaseServiceClient } from "@/lib/inngest/supabase-service";
import { runVideoGeneration } from "@/lib/inngest/video-polling";
import { logger } from "@/lib/logging/logger";
import {
  getVideoProvider,
  type VideoProviderId,
} from "@/app/(app-pages)/storyboards/_domain/ai-registry";

export const generateSceneVideo = inngest.createFunction(
  {
    id: "generate-scene-video",
    name: "Generate scene video clip",
    triggers: [sceneVideoRequested],
    concurrency: { key: "event.data.user_id", limit: 2 },
    retries: 1,
  },
  async ({ event, step, runId }) => {
    const data = event.data;
    const provider = getVideoProvider(data.provider as VideoProviderId);
    const logCtx = {
      source: "inngest" as const,
      user_id: data.user_id,
      series_id: data.series_id,
      scene_id: data.scene_id,
      provider: provider.id,
      model: provider.id,
      inngest_run_id: runId,
      inngest_event_id: event.id,
      trace_id: data.trace_id ?? null,
    };
    const startedAt = Date.now();
    logger.info({
      ...logCtx,
      event: "inngest.scene_video.started",
      status: "started",
      metadata: {
        duration_seconds: data.duration_seconds,
        aspect_ratio: data.aspect_ratio,
        resolution: data.resolution,
        has_credit_hold: Boolean(data.credit_hold_tx_id),
      },
    });

    // Mark the scene as processing right away so the UI can show a spinner.
    await step.run("mark-processing", async () => {
      const supabase = getSupabaseServiceClient();
      // biome-ignore lint/suspicious/noExplicitAny: typed columns vary per migration
      await (supabase.from("scenes") as any)
        .update({
          video_status: "processing",
          video_provider: provider.id,
          video_error: null,
        })
        .eq("id", data.scene_id);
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
        await (supabase.from("scenes") as any)
          .update({
            video_status: "ready",
            video_url: result.videoUrl ?? null,
            video_job_id: result.jobId ?? null,
            video_provider: result.provider,
            video_error: null,
            video_duration_seconds: data.duration_seconds ?? null,
          })
          .eq("id", data.scene_id);
      });

      // Persist a row in `scene_video_generations` so the project's
      // video catalog/history panel can list every successful render
      // per scene (feature added on branch 21aa832).
      if (result.videoUrl) {
        await step.run("record-catalog-entry", async () => {
          const supabase = getSupabaseServiceClient();
          // owner_id is set explicitly: the trigger
          // `set_owner_id_from_auth` only fills it when `auth.uid()`
          // is non-null, which doesn't hold for service-role workers
          // — the row would be invisible to the user via RLS.
          // biome-ignore lint/suspicious/noExplicitAny: table not in types yet
          await (supabase.from("scene_video_generations") as any).insert({
            scene_id: data.scene_id,
            series_id: data.series_id,
            owner_id: data.user_id,
            video_url: result.videoUrl,
            video_provider: result.provider,
            video_job_id: result.jobId ?? null,
            duration_seconds: data.duration_seconds ?? null,
          });
        });
      }

      await step.run("record-usage", () =>
        recordUsage({
          user_id: data.user_id,
          series_id: data.series_id,
          scene_id: data.scene_id,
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
            language: data.language,
          },
        }),
      );

      // Settle the credit hold reserved by the action.
      if (data.credit_hold_tx_id) {
        await step.run("commit-hold", () =>
          commitHold({
            user_id: data.user_id,
            hold_tx_id: data.credit_hold_tx_id as string,
            actual_usd_cost: data.duration_seconds
              ? estimateVideoCost(provider.id, data.duration_seconds) ?? undefined
              : undefined,
            operation: "video_gen",
            description: `Settle hold for scene ${data.scene_id}`,
            metadata: { scene_id: data.scene_id, provider: provider.id },
          }),
        );
      }

      logger.info({
        ...logCtx,
        event: "inngest.scene_video.ok",
        status: "ok",
        duration_ms: Date.now() - startedAt,
        metadata: { video_url: result.videoUrl, job_id: result.jobId },
      });
      return {
        scene_id: data.scene_id,
        video_url: result.videoUrl,
        provider: result.provider,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      logger.error({
        ...logCtx,
        event: "inngest.scene_video.error",
        status: "error",
        duration_ms: Date.now() - startedAt,
        error_message: message,
      });

      await step.run("mark-error", async () => {
        const supabase = getSupabaseServiceClient();
        // biome-ignore lint/suspicious/noExplicitAny: typed columns vary per migration
        await (supabase.from("scenes") as any)
          .update({
            video_status: "error",
            video_error: message,
          })
          .eq("id", data.scene_id);
      });

      await step.run("record-error-usage", () =>
        recordUsage({
          user_id: data.user_id,
          series_id: data.series_id,
          scene_id: data.scene_id,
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

      // Refund the credit hold — the user shouldn't pay for a failed
      // generation. Provider-side errors (moderation, invalid input)
      // already burned a tiny amount with the provider, but our policy
      // is to refund 100% on error for now.
      if (data.credit_hold_tx_id) {
        await step.run("refund-hold", () =>
          refundHold({
            user_id: data.user_id,
            hold_tx_id: data.credit_hold_tx_id as string,
            reason: `Refund: scene video failed (${message.slice(0, 200)})`,
            metadata: { scene_id: data.scene_id, provider: provider.id },
          }),
        );
      }

      // Non-retryable failures bubble up so Inngest marks the run as failed
      // (no infinite retries on permanent provider errors).
      if (err instanceof NonRetriableError) throw err;
      throw new NonRetriableError(message);
    }
  },
);

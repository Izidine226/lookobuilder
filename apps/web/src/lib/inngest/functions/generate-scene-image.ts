/**
 * Inngest worker — generate ONE scene keyframe variant via Nano Banana Pro.
 *
 * Caller fires N events (one per variant) so each generation is its own
 * retryable unit. Concurrency is gated per user_id (default: 3 in flight).
 *
 * The merging of the resulting image into the scene's `variants` array is
 * delegated to the orchestrating action (Phase 4) — this worker only emits
 * the result and tracks the cost.
 */

import { NonRetriableError } from "inngest";
import { inngest } from "@/lib/inngest/client";
import { sceneImageRequested } from "@/lib/inngest/events";
import { estimateImageCost } from "@/lib/inngest/pricing";
import { recordUsage } from "@/lib/inngest/usage-tracker";
import { NanoBananaSceneImageGenerator } from "@/app/(app-pages)/projects/_domain/providers/nano-banana-scene-generator";

const MODEL = "gemini-3-pro-image-preview";
const PROVIDER = "gemini";
const MAX_VARIANTS_IN_FLIGHT_PER_USER = 3;

export const generateSceneImage = inngest.createFunction(
  {
    id: "generate-scene-image",
    name: "Generate scene keyframe (Nano Banana Pro)",
    triggers: [sceneImageRequested],
    concurrency: {
      key: "event.data.user_id",
      limit: MAX_VARIANTS_IN_FLIGHT_PER_USER,
    },
    retries: 2,
  },
  async ({ event, step, runId }) => {
    const data = event.data;

    if (!process.env.GEMINI_API_KEY) {
      throw new NonRetriableError("GEMINI_API_KEY missing");
    }

    const result = await step.run("nano-banana-generate", async () => {
      const generator = new NanoBananaSceneImageGenerator();
      return generator.generate({
        prompt: data.prompt,
        references: data.references,
        aspectRatio: data.aspect_ratio ?? "9:16",
        hint: data.hint,
      });
    });

    await step.run("record-usage", () =>
      recordUsage({
        user_id: data.user_id,
        series_id: data.series_id,
        scene_id: data.scene_id,
        provider: PROVIDER,
        model: MODEL,
        operation: "image_gen",
        cost_usd: estimateImageCost(MODEL),
        inngest_run_id: runId,
        inngest_event_id: event.id,
        metadata: {
          frame: data.frame,
          variant_index: data.variant_index,
          aspect_ratio: data.aspect_ratio ?? "9:16",
          reference_count: data.references.length,
        },
      }),
    );

    return {
      scene_id: data.scene_id,
      frame: data.frame,
      variant_index: data.variant_index,
      image_url: result.imageUrl,
      provider: result.provider,
    };
  },
);

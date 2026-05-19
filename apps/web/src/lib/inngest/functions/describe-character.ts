/**
 * Inngest worker — generate the visual_descriptor for a character or
 * location from its catalog photo.
 *
 * Truly async: the user uploads a photo, sees the character row appear
 * immediately, and the descriptor populates seconds later via Realtime.
 */

import { NonRetriableError } from "inngest";
import { inngest } from "@/lib/inngest/client";
import { characterDescribeRequested } from "@/lib/inngest/events";
import { estimateTextCost } from "@/lib/inngest/pricing";
import { recordUsage } from "@/lib/inngest/usage-tracker";
import { getSupabaseServiceClient } from "@/lib/inngest/supabase-service";
import { GeminiCharacterDescriber } from "@/app/(app-pages)/projects/_domain/providers/gemini-character-describer";

const MODEL = "gemini-2.5-flash";
const PROVIDER = "gemini";

export const describeCharacter = inngest.createFunction(
  {
    id: "describe-character",
    name: "Describe character/location (Gemini Flash)",
    triggers: [characterDescribeRequested],
    concurrency: { key: "event.data.user_id", limit: 5 },
    retries: 2,
  },
  async ({ event, step, runId }) => {
    const data = event.data;

    const result = await step.run("gemini-describe", async () => {
      // Gateway-only: mint the user's virtual key so the call lands on
      // their credit ledger via the webhook. No SDK fallback.
      const { ensureLiteLlmKey } = await import("@/lib/credits/litellm-keys");
      let litellmKey: string;
      try {
        const provisioned = await ensureLiteLlmKey(data.user_id);
        litellmKey = provisioned.litellm_key;
      } catch (err) {
        throw new NonRetriableError(
          `LiteLLM key provisioning failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      const describer = new GeminiCharacterDescriber({
        litellmKey,
        userId: data.user_id,
      });
      return describer.describe({
        imageUrl: data.image_url,
        name: data.name,
        kind: data.target_kind,
      });
    });

    await step.run("save-descriptor", async () => {
      const supabase = getSupabaseServiceClient();
      const table = data.target_kind === "location" ? "locations" : "characters";
      // biome-ignore lint/suspicious/noExplicitAny: dynamic table name
      const { error } = await (supabase.from(table as any) as any)
        .update({ visual_descriptor: result.descriptor })
        .eq("id", data.target_id);
      if (error) {
        throw new Error(`Failed to save descriptor: ${error.message}`);
      }
    });

    // Token estimate: descriptor + small image. Pricing module will return
    // undefined if the model isn't priced — that's fine, cost stays null.
    const tokensInput = 200;
    const tokensOutput = 30;

    await step.run("record-usage", () =>
      recordUsage({
        user_id: data.user_id,
        series_id: data.series_id ?? null,
        provider: PROVIDER,
        model: MODEL,
        operation: "describe",
        cost_usd: estimateTextCost(MODEL, tokensInput, tokensOutput),
        tokens_input: tokensInput,
        tokens_output: tokensOutput,
        inngest_run_id: runId,
        inngest_event_id: event.id,
        metadata: {
          target_id: data.target_id,
          target_kind: data.target_kind,
        },
      }),
    );

    return {
      target_id: data.target_id,
      target_kind: data.target_kind,
      descriptor: result.descriptor,
    };
  },
);

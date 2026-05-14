/**
 * Insert one row into `llm_usage` per provider call.
 *
 * Workers call this AFTER the provider returned (success or error). Keep the
 * insert non-fatal: a tracking failure must not bubble up and trigger an
 * Inngest retry — the actual generation already succeeded.
 */

import "server-only";

import { getSupabaseServiceClient } from "./supabase-service";

export type UsageRecord = {
  user_id: string;
  series_id?: string | null;
  scene_id?: string | null;
  shot_id?: string | null;
  provider: string;
  model: string;
  operation: "image_gen" | "video_gen" | "text_gen" | "describe";
  cost_usd?: number | null;
  tokens_input?: number | null;
  tokens_output?: number | null;
  duration_seconds?: number | null;
  inngest_run_id?: string | null;
  inngest_event_id?: string | null;
  litellm_request_id?: string | null;
  status?: "success" | "error";
  error_message?: string | null;
  metadata?: Record<string, unknown>;
};

export async function recordUsage(record: UsageRecord): Promise<void> {
  try {
    const supabase = getSupabaseServiceClient();
    // biome-ignore lint/suspicious/noExplicitAny: llm_usage not yet in generated types
    const { error } = await (supabase.from("llm_usage" as any) as any).insert({
      user_id: record.user_id,
      series_id: record.series_id ?? null,
      scene_id: record.scene_id ?? null,
      shot_id: record.shot_id ?? null,
      provider: record.provider,
      model: record.model,
      operation: record.operation,
      cost_usd: record.cost_usd ?? null,
      tokens_input: record.tokens_input ?? null,
      tokens_output: record.tokens_output ?? null,
      duration_seconds: record.duration_seconds ?? null,
      inngest_run_id: record.inngest_run_id ?? null,
      inngest_event_id: record.inngest_event_id ?? null,
      litellm_request_id: record.litellm_request_id ?? null,
      status: record.status ?? "success",
      error_message: record.error_message ?? null,
      metadata: record.metadata ?? {},
    });
    if (error) {
      console.error("[usage-tracker] insert failed", error);
    }
  } catch (err) {
    console.error("[usage-tracker] unexpected error", err);
  }
}

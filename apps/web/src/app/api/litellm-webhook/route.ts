/**
 * LiteLLM proxy generic_api callback webhook.
 *
 * The gateway POSTs here after every LLM call (config.yaml:
 *   success_callback: ["generic_api"]
 *   failure_callback: ["generic_api"]
 * with GENERIC_LOGGER_ENDPOINT pointing to this route). We translate the
 * StandardLoggingPayload into a `debit` transaction in our ledger so the
 * Supabase user balance stays the source of truth — LiteLLM is the meter,
 * not the wallet.
 *
 * Payload shape:
 *   - generic_api batches calls (default json_array). We accept both a
 *     single StandardLoggingPayload object AND an array of them, plus the
 *     legacy v1 shape (litellm_call_id / response_cost top-level) for
 *     forward-compat with older proxy releases.
 *
 * User attribution:
 *   - Per-call `metadata.requester_metadata.looko_user_id` (set by
 *     callGatewayChatForUser).
 *   - Falls back to deriving the userId from `metadata.user_api_key_alias`
 *     which is always `looko-<uuid>` (see ensureLiteLlmKey).
 *
 * Security:
 *   - We require a shared secret in `x-litellm-webhook-secret`. LiteLLM
 *     reads it from GENERIC_LOGGER_HEADERS env var on the proxy side.
 *
 * Idempotency:
 *   - Each StandardLoggingPayload has an `id`. We dedupe on that field via
 *     the ledger's `litellm_request_id` index.
 */

import { NextResponse, type NextRequest } from "next/server";
import { debitCredits } from "@/lib/credits/credit-service";
import { getSupabaseServiceClient } from "@/lib/inngest/supabase-service";

/**
 * Defensive superset of `StandardLoggingPayload` plus the legacy v1
 * fields. We only read what we need.
 */
type StandardLoggingPayload = {
  id?: string;
  litellm_call_id?: string;        // legacy v1
  call_type?: string;
  model?: string;
  response_cost?: number;
  total_tokens?: number;
  prompt_tokens?: number;
  completion_tokens?: number;
  status?: string;                 // "success" / "failure"
  startTime?: number | string;
  endTime?: number | string;
  metadata?: {
    user_api_key_alias?: string;
    user_api_key_user_id?: string;
    spend_logs_metadata?: Record<string, unknown>;
    requester_metadata?: Record<string, unknown>;
    // v1-shape compat:
    looko_user_id?: string;
  };
};

const ALIAS_PREFIX = "looko-";

function inferOperation(callType: string | undefined): string {
  switch (callType) {
    case "image_generation":
      return "image_gen";
    case "embedding":
      return "text_gen";
    case "completion":
    case "acompletion":
    default:
      return "text_gen";
  }
}

function extractUserId(payload: StandardLoggingPayload): string | null {
  const meta = payload.metadata ?? {};
  const requester = (meta.requester_metadata ?? {}) as Record<string, unknown>;
  const spend = (meta.spend_logs_metadata ?? {}) as Record<string, unknown>;
  const direct =
    (requester.looko_user_id as string | undefined) ??
    (spend.looko_user_id as string | undefined) ??
    meta.looko_user_id;
  if (direct) return direct;
  const alias = meta.user_api_key_alias;
  if (alias && alias.startsWith(ALIAS_PREFIX)) {
    return alias.slice(ALIAS_PREFIX.length);
  }
  return null;
}

function extractFeature(payload: StandardLoggingPayload): string | null {
  const meta = payload.metadata ?? {};
  const requester = (meta.requester_metadata ?? {}) as Record<string, unknown>;
  const spend = (meta.spend_logs_metadata ?? {}) as Record<string, unknown>;
  return (
    (requester.feature as string | undefined) ??
    (spend.feature as string | undefined) ??
    null
  );
}

async function processEntry(entry: StandardLoggingPayload): Promise<{
  status: "ok" | "skipped" | "deduped";
  reason?: string;
}> {
  if (entry.status && entry.status !== "success") {
    return { status: "skipped", reason: "non_success" };
  }

  const userId = extractUserId(entry);
  if (!userId) {
    console.warn("[litellm-webhook] payload without resolvable user id", {
      id: entry.id ?? entry.litellm_call_id,
      key_alias: entry.metadata?.user_api_key_alias,
    });
    return { status: "skipped", reason: "no_user_id" };
  }

  const cost = Number(entry.response_cost ?? 0);
  if (!cost || Number.isNaN(cost)) {
    return { status: "skipped", reason: "zero_cost" };
  }

  const callId = entry.id ?? entry.litellm_call_id;
  if (callId) {
    const supabase = getSupabaseServiceClient();
    const { data: existing } = await supabase
      // biome-ignore lint/suspicious/noExplicitAny: ledger not yet in types
      .from("credit_transactions" as any)
      .select("id")
      .eq("litellm_request_id", callId)
      .maybeSingle();
    if (existing) {
      return { status: "deduped" };
    }
  }

  const operation = inferOperation(entry.call_type);
  const feature = extractFeature(entry);

  await debitCredits({
    user_id: userId,
    operation,
    provider_cost_usd: cost,
    provider: "litellm",
    model: entry.model ?? "unknown",
    litellm_request_id: callId,
    litellm_key_alias: entry.metadata?.user_api_key_alias,
    ref_kind: "manual",
    ref_id: null,
    description: `LiteLLM ${operation} (${entry.model ?? "?"})${feature ? ` — ${feature}` : ""}`,
    metadata: {
      total_tokens: entry.total_tokens,
      prompt_tokens: entry.prompt_tokens,
      completion_tokens: entry.completion_tokens,
      call_type: entry.call_type,
      feature,
    },
  });

  return { status: "ok" };
}

export async function POST(request: NextRequest) {
  const expected = process.env.LITELLM_WEBHOOK_SECRET;
  if (!expected) {
    console.error("[litellm-webhook] LITELLM_WEBHOOK_SECRET not set — refusing");
    return NextResponse.json({ error: "not_configured" }, { status: 503 });
  }
  const provided = request.headers.get("x-litellm-webhook-secret");
  if (provided !== expected) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const entries = Array.isArray(raw)
    ? (raw as StandardLoggingPayload[])
    : [raw as StandardLoggingPayload];

  const results = await Promise.all(
    entries.map(async (entry) => {
      try {
        return await processEntry(entry);
      } catch (err) {
        console.error("[litellm-webhook] entry failed", err);
        return { status: "skipped" as const, reason: "error" };
      }
    }),
  );

  return NextResponse.json({
    ok: true,
    processed: results.length,
    debited: results.filter((r) => r.status === "ok").length,
    deduped: results.filter((r) => r.status === "deduped").length,
    skipped: results.filter((r) => r.status === "skipped").length,
  });
}

/**
 * LiteLLM proxy success-callback webhook.
 *
 * The gateway POSTs here after every LLM call (config.yaml: `success_callback:
 * ["webhook"]`). We translate the payload into a `debit` transaction in our
 * ledger so the Supabase user balance stays the source of truth — LiteLLM is
 * the meter, not the wallet.
 *
 * Security:
 *   - We require a shared secret in `x-litellm-webhook-secret` (LITELLM_WEBHOOK_SECRET).
 *     LiteLLM doesn't sign payloads natively; rotating this secret cycles trust.
 *   - The webhook MUST run server-side; never expose this token client-side.
 *
 * Idempotency:
 *   - LiteLLM may retry on transient failures. Each event carries a
 *     `litellm_call_id`; we dedupe on that field via the ledger's
 *     `litellm_request_id` index.
 */

import { NextResponse, type NextRequest } from "next/server";
import { debitCredits } from "@/lib/credits/credit-service";
import { getSupabaseServiceClient } from "@/lib/inngest/supabase-service";

type LiteLlmCallbackPayload = {
  // Whatever LiteLLM sends in `success_callback: ["webhook"]` mode. Field
  // names follow their proxy schema. We're defensive: read what we need,
  // fall back gracefully.
  litellm_call_id?: string;
  call_type?: string;             // "completion" / "embedding" / "image_generation"
  model?: string;
  response_cost?: number;         // USD cost computed by LiteLLM
  total_tokens?: number;
  prompt_tokens?: number;
  completion_tokens?: number;
  user?: string;                  // bearer key alias if set on the key
  metadata?: Record<string, unknown> & {
    looko_user_id?: string;       // we set this when minting the key
    user_api_key_alias?: string;
  };
  status?: string;                // "success" / "failure"
  startTime?: string;
  endTime?: string;
};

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

  let payload: LiteLlmCallbackPayload;
  try {
    payload = (await request.json()) as LiteLlmCallbackPayload;
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  // Only debit on success — failures aren't billed by LiteLLM either.
  if (payload.status && payload.status !== "success") {
    return NextResponse.json({ ok: true, skipped: "non_success" });
  }

  const userId = payload.metadata?.looko_user_id;
  if (!userId) {
    console.warn("[litellm-webhook] payload without looko_user_id — skipping", {
      call_id: payload.litellm_call_id,
      key_alias: payload.metadata?.user_api_key_alias,
    });
    return NextResponse.json({ ok: true, skipped: "no_user_id" });
  }

  const cost = Number(payload.response_cost ?? 0);
  if (!cost || Number.isNaN(cost)) {
    return NextResponse.json({ ok: true, skipped: "zero_cost" });
  }

  // Idempotency: bail if we already have a row for this litellm_call_id.
  if (payload.litellm_call_id) {
    const supabase = getSupabaseServiceClient();
    const { data: existing } = await supabase
      // biome-ignore lint/suspicious/noExplicitAny: ledger not yet in types
      .from("credit_transactions" as any)
      .select("id")
      .eq("litellm_request_id", payload.litellm_call_id)
      .maybeSingle();
    if (existing) {
      return NextResponse.json({ ok: true, deduped: true });
    }
  }

  const operation = inferOperation(payload.call_type);

  await debitCredits({
    user_id: userId,
    operation,
    provider_cost_usd: cost,
    provider: "litellm",
    model: payload.model ?? "unknown",
    litellm_request_id: payload.litellm_call_id,
    litellm_key_alias: payload.metadata?.user_api_key_alias,
    ref_kind: "manual",
    ref_id: null,
    description: `LiteLLM ${operation} (${payload.model ?? "?"})`,
    metadata: {
      total_tokens: payload.total_tokens,
      prompt_tokens: payload.prompt_tokens,
      completion_tokens: payload.completion_tokens,
      call_type: payload.call_type,
    },
  });

  return NextResponse.json({ ok: true });
}

/**
 * Integration test — LiteLLM webhook (/api/litellm-webhook).
 *
 * The webhook is the entry point for "wallet" debits triggered by LLM
 * calls routed through the gateway. Tests cover the security boundary
 * (shared secret), payload validation, dedupe, and the happy path that
 * ultimately calls `debitCredits` with the right fields.
 *
 * Everything DB-facing is mocked; no real Supabase, no real env, no
 * network.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const debitCredits = vi.fn();
vi.mock("@/lib/credits/credit-service", () => ({
  debitCredits: (...args: unknown[]) => debitCredits(...args),
}));

const existingMaybeSingle = vi.fn();
vi.mock("@/lib/inngest/supabase-service", () => ({
  getSupabaseServiceClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: existingMaybeSingle }),
      }),
    }),
  }),
}));

import { POST } from "./route";

// Minimal NextRequest-compatible double. The route only uses
// `headers.get`, `json()`. No need to pull in `next/server`.
function makeReq(body: unknown, headers: Record<string, string> = {}): {
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
} {
  return {
    headers: { get: (n: string) => headers[n.toLowerCase()] ?? null },
    json: async () => body,
  };
}

const ORIGINAL_SECRET = process.env.LITELLM_WEBHOOK_SECRET;

beforeEach(() => {
  vi.clearAllMocks();
  process.env.LITELLM_WEBHOOK_SECRET = "shh";
  existingMaybeSingle.mockResolvedValue({ data: null });
});

afterEach(() => {
  process.env.LITELLM_WEBHOOK_SECRET = ORIGINAL_SECRET;
});

describe("LiteLLM webhook — security", () => {
  it("503 when LITELLM_WEBHOOK_SECRET is not configured", async () => {
    process.env.LITELLM_WEBHOOK_SECRET = "";
    // biome-ignore lint/suspicious/noExplicitAny: minimal req double
    const res = await POST(makeReq({}, {}) as any);
    expect(res.status).toBe(503);
    expect(debitCredits).not.toHaveBeenCalled();
  });

  it("401 when the secret header is missing or wrong", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: minimal req double
    const res1 = await POST(makeReq({}, {}) as any);
    expect(res1.status).toBe(401);
    const res2 = await POST(
      // biome-ignore lint/suspicious/noExplicitAny: minimal req double
      makeReq({}, { "x-litellm-webhook-secret": "wrong" }) as any,
    );
    expect(res2.status).toBe(401);
    expect(debitCredits).not.toHaveBeenCalled();
  });
});

describe("LiteLLM webhook — payload guards", () => {
  it("400 on invalid JSON body", async () => {
    const req = {
      headers: { get: () => "shh" },
      json: async () => {
        throw new Error("not json");
      },
    };
    // biome-ignore lint/suspicious/noExplicitAny: minimal req double
    const res = await POST(req as any);
    expect(res.status).toBe(400);
    expect(debitCredits).not.toHaveBeenCalled();
  });

  it("skips non-success events (no debit)", async () => {
    const res = await POST(
      makeReq(
        { status: "failure", response_cost: 0.01 },
        { "x-litellm-webhook-secret": "shh" },
        // biome-ignore lint/suspicious/noExplicitAny: minimal req double
      ) as any,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, skipped: 1, debited: 0 });
    expect(debitCredits).not.toHaveBeenCalled();
  });

  it("skips when looko_user_id is missing from metadata", async () => {
    const res = await POST(
      makeReq(
        { response_cost: 0.01, metadata: {} },
        { "x-litellm-webhook-secret": "shh" },
        // biome-ignore lint/suspicious/noExplicitAny: minimal req double
      ) as any,
    );
    expect(await res.json()).toMatchObject({ ok: true, skipped: 1 });
    expect(debitCredits).not.toHaveBeenCalled();
  });

  it("skips zero / missing cost", async () => {
    const res = await POST(
      makeReq(
        { response_cost: 0, metadata: { looko_user_id: "u1" } },
        { "x-litellm-webhook-secret": "shh" },
        // biome-ignore lint/suspicious/noExplicitAny: minimal req double
      ) as any,
    );
    expect(await res.json()).toMatchObject({ ok: true, skipped: 1 });
    expect(debitCredits).not.toHaveBeenCalled();
  });
});

describe("LiteLLM webhook — idempotency", () => {
  it("dedupes when a row already exists for litellm_call_id", async () => {
    existingMaybeSingle.mockResolvedValueOnce({ data: { id: "tx-old" } });
    const res = await POST(
      makeReq(
        {
          litellm_call_id: "call-xyz",
          response_cost: 0.001,
          metadata: { looko_user_id: "u1" },
        },
        { "x-litellm-webhook-secret": "shh" },
        // biome-ignore lint/suspicious/noExplicitAny: minimal req double
      ) as any,
    );
    expect(await res.json()).toMatchObject({ ok: true, deduped: 1, debited: 0 });
    expect(debitCredits).not.toHaveBeenCalled();
  });
});

describe("LiteLLM webhook — happy path", () => {
  it("calls debitCredits with the right fields for a completion event", async () => {
    const res = await POST(
      makeReq(
        {
          litellm_call_id: "call-1",
          call_type: "completion",
          model: "gemini-2.5-pro",
          response_cost: 0.005,
          total_tokens: 1500,
          prompt_tokens: 1000,
          completion_tokens: 500,
          status: "success",
          metadata: {
            looko_user_id: "u1",
            user_api_key_alias: "alias-foo",
          },
        },
        { "x-litellm-webhook-secret": "shh" },
        // biome-ignore lint/suspicious/noExplicitAny: minimal req double
      ) as any,
    );
    expect(res.status).toBe(200);
    expect(debitCredits).toHaveBeenCalledTimes(1);
    const payload = debitCredits.mock.calls[0][0];
    expect(payload.user_id).toBe("u1");
    expect(payload.operation).toBe("text_gen");
    expect(payload.provider_cost_usd).toBe(0.005);
    expect(payload.model).toBe("gemini-2.5-pro");
    expect(payload.litellm_request_id).toBe("call-1");
    expect(payload.litellm_key_alias).toBe("alias-foo");
  });

  it("infers image_gen operation from call_type=image_generation", async () => {
    await POST(
      makeReq(
        {
          litellm_call_id: "call-img",
          call_type: "image_generation",
          model: "gemini-3-pro-image-preview",
          response_cost: 0.04,
          metadata: { looko_user_id: "u1" },
        },
        { "x-litellm-webhook-secret": "shh" },
        // biome-ignore lint/suspicious/noExplicitAny: minimal req double
      ) as any,
    );
    expect(debitCredits.mock.calls[0][0].operation).toBe("image_gen");
  });
});

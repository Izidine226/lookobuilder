/**
 * credit-service unit tests.
 *
 * Mocks the service-role Supabase client + the logger. No DB, no network.
 * The goal: nail down the financial contract:
 *   - hold refuses when balance is insufficient
 *   - hold consumes credits and returns a tx id
 *   - commit settles a hold (audit row + optional delta)
 *   - refund reverses a hold (positive amount)
 *   - debit one-shot (no prior hold)
 *   - grantCredits + ensureSignupGrant idempotency
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

// ---- Mocks ----------------------------------------------------------------
// We mock the supabase service client. Each test wires the return values of
// `rpc(get_credit_balance, ...)` and the chained `.from(...).insert(...).select().single()` builder.

// biome-ignore lint/suspicious/noExplicitAny: vi mocks for chainable supabase builder
const insertSelectSingle: any = vi.fn();
// biome-ignore lint/suspicious/noExplicitAny: mock with dynamic shape per test
const fromInsertOnly: any = vi.fn(); // for plain insert (no .select chain)

// biome-ignore lint/suspicious/noExplicitAny: maybeSingle/.then variants per test
const selectMaybeSingle: any = vi.fn();
// biome-ignore lint/suspicious/noExplicitAny: overridable per test for richer chains
const eqChain: any = vi.fn(() => ({ maybeSingle: selectMaybeSingle }));
// biome-ignore lint/suspicious/noExplicitAny: select chain stub
const selectChain: any = vi.fn(() => ({ eq: eqChain }));

// biome-ignore lint/suspicious/noExplicitAny: top-level supabase from() returns dynamic builders
const fromMock: any = vi.fn(() => ({
  insert: (payload: Record<string, unknown>) => {
    fromInsertOnly(payload);
    return {
      select: () => ({ single: () => insertSelectSingle(payload) }),
      then: (
        resolve: (v: { data: null; error: null }) => unknown,
      ) =>
        resolve(
          insertSelectSingle.mock.results[0]?.value ?? {
            data: null,
            error: null,
          },
        ),
    };
  },
  select: selectChain,
}));

// biome-ignore lint/suspicious/noExplicitAny: rpc accepts (name, args)
const rpcMock: any = vi.fn();

vi.mock("@/lib/inngest/supabase-service", () => ({
  getSupabaseServiceClient: () => ({
    from: (table: string) => fromMock(table),
    rpc: (name: string, args: unknown) => rpcMock(name, args),
  }),
}));

vi.mock("@/lib/logging/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
  InsufficientCreditsError,
  commitHold,
  debitCredits,
  ensureSignupGrant,
  grantCredits,
  holdCredits,
  refundHold,
} from "./credit-service";

beforeEach(() => {
  vi.clearAllMocks();
});

// ---- holdCredits ----------------------------------------------------------
describe("holdCredits", () => {
  it("throws InsufficientCreditsError when balance < required", async () => {
    rpcMock.mockResolvedValueOnce({
      data: { balance: 5, lifetime_granted: 100, lifetime_spent: 95, pending_holds: 0 },
      error: null,
    });
    await expect(
      holdCredits({
        user_id: "u1",
        operation: "video_gen",
        provider_cost_usd: 0.5, // → 125 credits, way above 5
        ref_kind: "scene",
        ref_id: "s1",
      }),
    ).rejects.toThrow(InsufficientCreditsError);
    expect(fromInsertOnly).not.toHaveBeenCalled();
  });

  it("inserts a hold row with negative amount when balance is sufficient", async () => {
    rpcMock.mockResolvedValueOnce({
      data: { balance: 1000, lifetime_granted: 1000, lifetime_spent: 0, pending_holds: 0 },
      error: null,
    });
    insertSelectSingle.mockResolvedValueOnce({
      data: { id: "tx-hold-1" },
      error: null,
    });

    const { tx_id, breakdown } = await holdCredits({
      user_id: "u1",
      operation: "video_gen",
      provider_cost_usd: 0.1,
      provider: "kling-v3",
      ref_kind: "scene",
      ref_id: "s1",
    });

    expect(tx_id).toBe("tx-hold-1");
    expect(breakdown.credits).toBe(25); // 0.1 × 2.5 × 100
    expect(fromInsertOnly).toHaveBeenCalledTimes(1);
    const payload = fromInsertOnly.mock.calls[0][0];
    expect(payload.kind).toBe("hold");
    expect(payload.amount_credits).toBe(-25);
    expect(payload.user_id).toBe("u1");
    expect(payload.provider).toBe("kling-v3");
  });
});

// ---- commitHold -----------------------------------------------------------
describe("commitHold", () => {
  it("reads the original hold then inserts a commit marker", async () => {
    selectMaybeSingle.mockResolvedValueOnce({
      data: { amount_credits: -25, provider_cost_usd: 0.1 },
      error: null,
    });
    insertSelectSingle.mockResolvedValueOnce({ data: null, error: null });

    await commitHold({
      user_id: "u1",
      hold_tx_id: "tx-hold-1",
      operation: "video_gen",
    });

    expect(selectChain).toHaveBeenCalled();
    expect(fromInsertOnly).toHaveBeenCalledTimes(1);
    const payload = fromInsertOnly.mock.calls[0][0];
    expect(payload.kind).toBe("commit");
    expect(payload.amount_credits).toBe(0);
    expect(payload.parent_tx_id).toBe("tx-hold-1");
  });

  it("throws when the hold tx is not found", async () => {
    selectMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
    await expect(
      commitHold({ user_id: "u1", hold_tx_id: "ghost", operation: "video_gen" }),
    ).rejects.toThrow(/hold tx not found/);
  });

  it("emits a delta adjustment when actual cost diverges from the hold", async () => {
    // Hold was 25 credits for $0.10. Actual ends up costing $0.20 → 50 cr.
    // Delta = 50 - 25 = +25 → extra debit of -25 credits.
    selectMaybeSingle.mockResolvedValueOnce({
      data: { amount_credits: -25, provider_cost_usd: 0.1 },
      error: null,
    });
    insertSelectSingle.mockResolvedValueOnce({ data: null, error: null }); // commit row
    insertSelectSingle.mockResolvedValueOnce({ data: null, error: null }); // delta row

    await commitHold({
      user_id: "u1",
      hold_tx_id: "tx-hold-1",
      actual_usd_cost: 0.2,
      operation: "video_gen",
    });

    // Two inserts: commit + delta
    expect(fromInsertOnly).toHaveBeenCalledTimes(2);
    const deltaPayload = fromInsertOnly.mock.calls[1][0];
    expect(deltaPayload.kind).toBe("debit");
    expect(deltaPayload.amount_credits).toBe(-25);
    expect(deltaPayload.parent_tx_id).toBe("tx-hold-1");
  });
});

// ---- refundHold -----------------------------------------------------------
describe("refundHold", () => {
  it("inserts a positive refund equal to the hold's absolute amount", async () => {
    selectMaybeSingle.mockResolvedValueOnce({
      data: { amount_credits: -25, provider: "kling-v3", model: "kling-v3" },
      error: null,
    });
    insertSelectSingle.mockResolvedValueOnce({ data: null, error: null });

    await refundHold({
      user_id: "u1",
      hold_tx_id: "tx-hold-1",
      reason: "Provider error",
    });

    expect(fromInsertOnly).toHaveBeenCalledTimes(1);
    const payload = fromInsertOnly.mock.calls[0][0];
    expect(payload.kind).toBe("refund");
    expect(payload.amount_credits).toBe(25); // positive
    expect(payload.parent_tx_id).toBe("tx-hold-1");
    expect(payload.description).toBe("Provider error");
  });

  it("throws if the hold tx does not exist", async () => {
    selectMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
    await expect(
      refundHold({ user_id: "u1", hold_tx_id: "ghost", reason: "test" }),
    ).rejects.toThrow(/hold tx not found/);
  });
});

// ---- debitCredits ---------------------------------------------------------
describe("debitCredits", () => {
  it("inserts a one-shot debit row with negative amount (no prior hold)", async () => {
    insertSelectSingle.mockResolvedValueOnce({ data: null, error: null });

    await debitCredits({
      user_id: "u1",
      operation: "text_gen",
      provider_cost_usd: 0.001,
      ref_kind: "manual",
    });

    expect(fromInsertOnly).toHaveBeenCalledTimes(1);
    const payload = fromInsertOnly.mock.calls[0][0];
    expect(payload.kind).toBe("debit");
    expect(payload.amount_credits).toBeLessThan(0);
  });
});

// ---- grantCredits ---------------------------------------------------------
describe("grantCredits", () => {
  it("inserts a positive grant", async () => {
    insertSelectSingle.mockResolvedValueOnce({ data: null, error: null });
    await grantCredits({ user_id: "u1", credits: 500, reason: "Welcome" });
    const payload = fromInsertOnly.mock.calls[0][0];
    expect(payload.kind).toBe("grant");
    expect(payload.amount_credits).toBe(500);
  });

  it("refuses non-positive amounts", async () => {
    await expect(
      grantCredits({ user_id: "u1", credits: 0, reason: "x" }),
    ).rejects.toThrow(/positive/);
    await expect(
      grantCredits({ user_id: "u1", credits: -5, reason: "x" }),
    ).rejects.toThrow(/positive/);
  });
});

// ---- ensureSignupGrant ----------------------------------------------------
describe("ensureSignupGrant", () => {
  it("inserts a grant the first time", async () => {
    // First read: no prior grant
    selectMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
    // The grant insert
    insertSelectSingle.mockResolvedValueOnce({ data: null, error: null });

    // ensureSignupGrant chains .from().select().eq().eq().filter().limit().maybeSingle()
    // Our minimal mock only supports .from().select().eq().maybeSingle(). Need a
    // richer chain to satisfy filter/limit — we add those here on the eqChain.
    eqChain.mockImplementationOnce(() => ({
      eq: vi.fn(() => ({
        filter: vi.fn(() => ({
          limit: vi.fn(() => ({ maybeSingle: selectMaybeSingle })),
        })),
      })),
    }));

    const inserted = await ensureSignupGrant({
      user_id: "u1",
      credits: 500,
    });
    expect(inserted).toBe(true);
  });

  it("is idempotent: returns false when a tagged grant already exists", async () => {
    selectMaybeSingle.mockResolvedValueOnce({
      data: { id: "tx-grant-1" },
      error: null,
    });
    eqChain.mockImplementationOnce(() => ({
      eq: vi.fn(() => ({
        filter: vi.fn(() => ({
          limit: vi.fn(() => ({ maybeSingle: selectMaybeSingle })),
        })),
      })),
    }));

    const inserted = await ensureSignupGrant({ user_id: "u1", credits: 500 });
    expect(inserted).toBe(false);
    expect(fromInsertOnly).not.toHaveBeenCalled();
  });
});

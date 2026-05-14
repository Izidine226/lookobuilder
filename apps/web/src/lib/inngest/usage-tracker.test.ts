/**
 * usage-tracker unit tests.
 *
 * Verifies that recordUsage writes to `llm_usage` with the expected fields,
 * and that an internal failure NEVER throws (the contract: tracking must
 * not surface to the caller).
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const insertMock = vi.fn();
const fromMock = vi.fn(() => ({ insert: insertMock }));

vi.mock("./supabase-service", () => ({
  getSupabaseServiceClient: () => ({ from: fromMock }),
}));

import { recordUsage } from "./usage-tracker";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("recordUsage", () => {
  it("inserts into llm_usage with all the provided fields", async () => {
    insertMock.mockResolvedValueOnce({ error: null });

    await recordUsage({
      user_id: "u1",
      series_id: "se1",
      scene_id: "sc1",
      provider: "kling-v3",
      model: "kling-v3",
      operation: "video_gen",
      cost_usd: 0.5,
      duration_seconds: 5,
      status: "success",
      inngest_run_id: "run-1",
      metadata: { foo: "bar" },
    });

    expect(fromMock).toHaveBeenCalledWith("llm_usage");
    expect(insertMock).toHaveBeenCalledTimes(1);
    const payload = insertMock.mock.calls[0][0];
    expect(payload.user_id).toBe("u1");
    expect(payload.scene_id).toBe("sc1");
    expect(payload.operation).toBe("video_gen");
    expect(payload.cost_usd).toBe(0.5);
    expect(payload.status).toBe("success");
    expect(payload.metadata).toEqual({ foo: "bar" });
  });

  it("defaults optional fields to null / 'success' / {}", async () => {
    insertMock.mockResolvedValueOnce({ error: null });
    await recordUsage({
      user_id: "u1",
      provider: "p",
      model: "m",
      operation: "describe",
    });
    const payload = insertMock.mock.calls[0][0];
    expect(payload.scene_id).toBeNull();
    expect(payload.series_id).toBeNull();
    expect(payload.shot_id).toBeNull();
    expect(payload.status).toBe("success");
    expect(payload.metadata).toEqual({});
  });

  it("does NOT throw when the insert returns an error", async () => {
    insertMock.mockResolvedValueOnce({ error: { message: "db down" } });
    await expect(
      recordUsage({
        user_id: "u1",
        provider: "p",
        model: "m",
        operation: "text_gen",
      }),
    ).resolves.toBeUndefined();
  });

  it("does NOT throw when the supabase client itself blows up", async () => {
    insertMock.mockImplementationOnce(() => {
      throw new Error("connection refused");
    });
    await expect(
      recordUsage({
        user_id: "u1",
        provider: "p",
        model: "m",
        operation: "image_gen",
      }),
    ).resolves.toBeUndefined();
  });
});

/**
 * Worker integration test — generate-scene-video.
 *
 * Mocks: the AI provider registry, the supabase service client, the credit
 * service, runVideoGeneration, and inngest.createFunction (so we can grab
 * the handler and invoke it directly with a fake step + event).
 *
 * Goal: exercise the full happy path AND the error path end-to-end, with
 * no I/O. Checks that:
 *   - scene status transitions queued → processing → ready
 *   - scene_video_generations row is inserted with owner_id explicit
 *   - recordUsage is called with cost_usd
 *   - commitHold runs on success, refundHold on failure
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

// ---- Mock supabase service client ----------------------------------------
const sceneUpdates: Array<{ patch: Record<string, unknown>; sceneId: string }> = [];
const catalogInserts: Array<Record<string, unknown>> = [];

const scenesUpdateBuilder = (patch: Record<string, unknown>) => ({
  eq: (_col: string, sceneId: string) => {
    sceneUpdates.push({ patch, sceneId });
    return Promise.resolve({ error: null });
  },
});

const supabaseMock = {
  from: vi.fn((table: string) => {
    if (table === "scenes") {
      return { update: scenesUpdateBuilder };
    }
    if (table === "scene_video_generations") {
      return {
        insert: (payload: Record<string, unknown>) => {
          catalogInserts.push(payload);
          return Promise.resolve({ error: null });
        },
      };
    }
    return {};
  }),
};

vi.mock("@/lib/inngest/supabase-service", () => ({
  getSupabaseServiceClient: () => supabaseMock,
}));

// ---- Mock credit service --------------------------------------------------
const commitHold = vi.fn();
const refundHold = vi.fn();
vi.mock("@/lib/credits/credit-service", () => ({
  commitHold: (...args: unknown[]) => commitHold(...args),
  refundHold: (...args: unknown[]) => refundHold(...args),
}));

// ---- Mock usage tracker ---------------------------------------------------
const recordUsage = vi.fn();
vi.mock("@/lib/inngest/usage-tracker", () => ({
  recordUsage: (...args: unknown[]) => recordUsage(...args),
}));

// ---- Mock logger ----------------------------------------------------------
vi.mock("@/lib/logging/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

// ---- Mock provider registry -----------------------------------------------
const fakeProvider = {
  id: "kling-v3",
  capabilities: { supportsOmniGrammar: false, supportsReferenceImages: true },
  animate: vi.fn(),
  getStatus: vi.fn(),
};
vi.mock("@/app/(app-pages)/storyboards/_domain/ai-registry", () => ({
  getVideoProvider: () => fakeProvider,
}));

// ---- Mock video-polling — single dispatch point used by the worker --------
const runVideoGeneration = vi.fn();
vi.mock("@/lib/inngest/video-polling", () => ({
  runVideoGeneration: (...args: unknown[]) => runVideoGeneration(...args),
}));

// ---- Mock inngest.createFunction to capture the handler -------------------
type StepFn = <T>(_name: string, cb: () => Promise<T> | T) => Promise<T>;
type WorkerHandler = (ctx: {
  event: { id: string; data: Record<string, unknown> };
  step: { run: StepFn };
  runId: string;
}) => Promise<unknown>;

// vi.hoisted runs before any vi.mock factory — the captured handler must
// be allocated there to dodge the temporal dead zone.
const captured = vi.hoisted(() => ({ handler: null as WorkerHandler | null }));

vi.mock("@/lib/inngest/client", () => ({
  inngest: {
    createFunction: (_config: unknown, handler: WorkerHandler) => {
      captured.handler = handler;
      return { id: "generate-scene-video" };
    },
  },
}));

// IMPORTANT: import AFTER mocks are declared so the mocked client/registry
// are bound during the worker's createFunction call.
import "./generate-scene-video";

// step.run helper for tests — runs the callback inline, immediately.
function makeStep(): { run: StepFn } {
  return {
    run: async <T,>(_name: string, cb: () => Promise<T> | T): Promise<T> => {
      return await cb();
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  sceneUpdates.length = 0;
  catalogInserts.length = 0;
  runVideoGeneration.mockReset();
  commitHold.mockReset();
  refundHold.mockReset();
  recordUsage.mockReset();
});

const baseEvent = {
  id: "evt-1",
  data: {
    user_id: "user-1",
    scene_id: "scene-1",
    series_id: "series-1",
    provider: "kling-v3",
    motion_prompt: "Slow push-in",
    start_image_url: "https://example.com/keyframe.png",
    duration_seconds: 5,
    aspect_ratio: "9:16" as const,
    credit_hold_tx_id: "tx-hold-1",
    trace_id: "trace-1",
  },
};

describe("generate-scene-video worker — happy path", () => {
  it("marks scene processing → ready, records usage, commits hold, inserts catalog entry", async () => {
    if (!captured.handler) throw new Error("worker handler not captured");

    runVideoGeneration.mockResolvedValueOnce({
      videoUrl: "https://cdn.example/clip.mp4",
      jobId: "job-42",
      provider: "kling-v3",
      status: "ready",
    });

    const result = await captured.handler({
      event: baseEvent,
      step: makeStep(),
      runId: "run-1",
    });

    // 1. mark-processing then save-video → 2 updates
    expect(sceneUpdates.length).toBe(2);
    expect(sceneUpdates[0].patch.video_status).toBe("processing");
    expect(sceneUpdates[1].patch.video_status).toBe("ready");
    expect(sceneUpdates[1].patch.video_url).toBe("https://cdn.example/clip.mp4");

    // 2. catalog entry inserted with owner_id (critical RLS fix)
    expect(catalogInserts.length).toBe(1);
    expect(catalogInserts[0].owner_id).toBe("user-1");
    expect(catalogInserts[0].scene_id).toBe("scene-1");
    expect(catalogInserts[0].video_url).toBe("https://cdn.example/clip.mp4");

    // 3. usage tracked with cost_usd
    expect(recordUsage).toHaveBeenCalledTimes(1);
    const usagePayload = recordUsage.mock.calls[0][0];
    expect(usagePayload.user_id).toBe("user-1");
    expect(usagePayload.operation).toBe("video_gen");
    expect(usagePayload.cost_usd).toBeGreaterThan(0);

    // 4. hold committed
    expect(commitHold).toHaveBeenCalledTimes(1);
    expect(refundHold).not.toHaveBeenCalled();
    expect(commitHold.mock.calls[0][0].hold_tx_id).toBe("tx-hold-1");

    expect(result).toEqual({
      scene_id: "scene-1",
      video_url: "https://cdn.example/clip.mp4",
      provider: "kling-v3",
    });
  });

  it("does not insert a catalog row when the provider returned no video url", async () => {
    if (!captured.handler) throw new Error("worker handler not captured");
    runVideoGeneration.mockResolvedValueOnce({
      videoUrl: null,
      jobId: "job-43",
      provider: "kling-v3",
      status: "ready",
    });

    await captured.handler({
      event: baseEvent,
      step: makeStep(),
      runId: "run-2",
    });

    expect(catalogInserts.length).toBe(0);
  });

  it("skips commitHold when no credit_hold_tx_id was passed", async () => {
    if (!captured.handler) throw new Error("worker handler not captured");
    runVideoGeneration.mockResolvedValueOnce({
      videoUrl: "https://cdn/clip.mp4",
      jobId: "job-44",
      provider: "kling-v3",
      status: "ready",
    });

    await captured.handler({
      event: { ...baseEvent, data: { ...baseEvent.data, credit_hold_tx_id: undefined } },
      step: makeStep(),
      runId: "run-3",
    });

    expect(commitHold).not.toHaveBeenCalled();
  });
});

describe("generate-scene-video worker — error path", () => {
  it("marks scene errored, records error usage, refunds the hold", async () => {
    if (!captured.handler) throw new Error("worker handler not captured");

    runVideoGeneration.mockRejectedValueOnce(new Error("Kling 1303: quota exceeded"));

    await expect(
      captured.handler({
        event: baseEvent,
        step: makeStep(),
        runId: "run-err-1",
      }),
    ).rejects.toThrow(/quota exceeded/);

    // scene marked error
    const errorUpdate = sceneUpdates.find((u) => u.patch.video_status === "error");
    expect(errorUpdate).toBeDefined();
    expect(errorUpdate?.patch.video_error).toMatch(/quota exceeded/);

    // usage row inserted with status=error
    expect(recordUsage).toHaveBeenCalled();
    const usagePayload = recordUsage.mock.calls[0][0];
    expect(usagePayload.status).toBe("error");
    expect(usagePayload.error_message).toMatch(/quota exceeded/);

    // hold refunded, not committed
    expect(commitHold).not.toHaveBeenCalled();
    expect(refundHold).toHaveBeenCalledTimes(1);
    expect(refundHold.mock.calls[0][0].hold_tx_id).toBe("tx-hold-1");

    // no catalog entry on failure
    expect(catalogInserts.length).toBe(0);
  });

  it("does not call refundHold when no credit_hold_tx_id was passed", async () => {
    if (!captured.handler) throw new Error("worker handler not captured");
    runVideoGeneration.mockRejectedValueOnce(new Error("boom"));
    await expect(
      captured.handler({
        event: { ...baseEvent, data: { ...baseEvent.data, credit_hold_tx_id: undefined } },
        step: makeStep(),
        runId: "run-err-2",
      }),
    ).rejects.toThrow();
    expect(refundHold).not.toHaveBeenCalled();
  });
});

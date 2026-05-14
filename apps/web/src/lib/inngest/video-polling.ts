/**
 * Shared video generation pipeline used by scene/video and shot/video
 * Inngest functions.
 *
 * Pattern:
 *   1. Submit to provider via `animate()` — synchronous if provider returns
 *      `ready`; otherwise we get a `jobId` and poll.
 *   2. `step.sleep` between polls — Inngest pauses the run, no CPU is held,
 *      no cost during the wait.
 *   3. On `ready` / `error` we resolve. On timeout (10 min default) we mark
 *      the run as a non-retryable failure.
 *
 * SOLID: takes a `VideoGenerator` from the registry — does not know any
 * concrete provider. Adding a new provider only means registering it in
 * ai-registry; no change here.
 */

import { NonRetriableError, type GetStepTools } from "inngest";
import type { inngest } from "@/lib/inngest/client";
import type {
  AnimateInput,
  AnimateResult,
  VideoGenerator,
} from "@/app/(app-pages)/storyboards/_domain/video-generator";

export type PollingStep = GetStepTools<typeof inngest>;

export const POLL_INTERVAL = "30s";
export const POLL_MAX_ATTEMPTS = 20; // 20 * 30s = 10 minutes

export type RunVideoGenerationParams = {
  provider: VideoGenerator;
  input: AnimateInput;
  step: PollingStep;
};

/**
 * Drives a video generation through to a terminal state. Throws on
 * provider errors or timeout. Returns the final `AnimateResult` with
 * `videoUrl` populated when status is `ready`.
 */
export async function runVideoGeneration({
  provider,
  input,
  step,
}: RunVideoGenerationParams): Promise<AnimateResult> {
  const submission = await step.run("submit", () => provider.animate(input));

  if (submission.status === "ready") {
    return submission;
  }
  if (submission.status === "error") {
    throw new NonRetriableError(
      submission.error ?? "Video provider returned error on submit",
    );
  }
  if (!submission.jobId) {
    throw new NonRetriableError(
      "Provider did not return a jobId for an async job",
    );
  }
  if (!provider.getStatus) {
    throw new NonRetriableError(
      `Provider ${provider.id} does not implement getStatus()`,
    );
  }

  const jobId = submission.jobId;

  for (let attempt = 0; attempt < POLL_MAX_ATTEMPTS; attempt++) {
    await step.sleep(`wait-${attempt}`, POLL_INTERVAL);

    const polled = await step.run(
      `poll-${attempt}`,
      // biome-ignore lint/style/noNonNullAssertion: guarded above
      () => provider.getStatus!(jobId),
    );

    if (polled.status === "ready") {
      return polled;
    }
    if (polled.status === "error") {
      // Provider-side errors are usually permanent (moderation, invalid
      // input). Don't retry — surface to UI.
      throw new NonRetriableError(
        polled.error ?? `Provider ${provider.id} returned error`,
      );
    }
  }

  throw new NonRetriableError(
    `Video polling timeout after ${POLL_MAX_ATTEMPTS * 30}s (jobId=${jobId})`,
  );
}

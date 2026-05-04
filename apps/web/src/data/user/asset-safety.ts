'use server';

/**
 * Pre-flight safety checker for catalog assets against Seedance moderation.
 *
 * Why : Seedance 2.0 (BytePlus ModelArk) blocks any input image that its
 * "real person" detector flags — even AI-generated photoreal portraits.
 * The user can't know which catalog assets will pass without trying. This
 * action runs a minimal dry-run against the actual Seedance endpoint
 * (4s / 480p / no audio) and reports whether the asset is usable.
 *
 * Cost: ~$0.01 per test (one short generation). The task is queued and
 * runs to completion — we don't try to cancel since the cancel flow on
 * ARK is fragile. If the test passes you get a free (paid-for) sample
 * video as a side benefit.
 *
 * SOLID:
 *   - SRP : this file ONLY runs the pre-flight + classifies the result.
 *   - DIP : the action calls SeedanceVideoGenerator via the registry —
 *     adding another video provider with a "test" mode just means
 *     plugging another tester here, no caller change.
 */

import { authActionClient } from '@/lib/safe-action';
import {
  getVideoProvider,
  type VideoProviderId,
} from '@/app/(app-pages)/storyboards/_domain/ai-registry';
import { z } from 'zod';

export type SeedanceCheckOutcome =
  /** Seedance accepted the input — the asset can be used in animations. */
  | { ok: true; jobId: string }
  /** Seedance rejected the input as containing a real person. The asset
   *  needs to be stylised before it can be used. */
  | { ok: false; reason: 'real-person-detected'; detail: string }
  /** Some other failure (auth, quota, network…). The asset MIGHT still
   *  be usable — the test was inconclusive. */
  | { ok: false; reason: 'inconclusive'; detail: string };

const REAL_PERSON_TAGS = [
  'InputImageSensitiveContentDetected',
  'PrivacyInformation',
  'real person',
  'real human',
];

export const testAssetForSeedanceAction = authActionClient
  .schema(
    z.object({
      /** Public HTTPS URL of the asset to test. Data URLs are accepted —
       *  the Seedance adapter handles the upload to Storage internally. */
      assetUrl: z.string().min(1),
      /** Used in the test prompt and the toast — keep short. */
      label: z.string().min(1).max(120).default('test asset'),
    }),
  )
  .action(async ({ parsedInput }): Promise<SeedanceCheckOutcome> => {
    const provider = getVideoProvider('seedance-2-fast' as VideoProviderId);
    try {
      const result = await provider.animate({
        imageUrl: parsedInput.assetUrl,
        // Minimal prompt — we only need a valid call shape. The model
        // gets enough signal to run its content filter from the image
        // alone; the prompt content doesn't influence moderation here.
        motionPrompt: `${parsedInput.label} stays still, slight breathing motion`,
        durationSeconds: 4,
        aspectRatio: '9:16',
        resolution: '480p',
      });
      if (result.status === 'error') {
        const detail = result.error ?? 'unknown error';
        if (
          REAL_PERSON_TAGS.some((tag) =>
            detail.toLowerCase().includes(tag.toLowerCase()),
          )
        ) {
          return {
            ok: false,
            reason: 'real-person-detected',
            detail,
          };
        }
        return { ok: false, reason: 'inconclusive', detail };
      }
      return { ok: true, jobId: result.jobId ?? '' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'unknown error';
      if (
        REAL_PERSON_TAGS.some((tag) =>
          msg.toLowerCase().includes(tag.toLowerCase()),
        )
      ) {
        return { ok: false, reason: 'real-person-detected', detail: msg };
      }
      return { ok: false, reason: 'inconclusive', detail: msg };
    }
  });

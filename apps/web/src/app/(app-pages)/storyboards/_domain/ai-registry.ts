/**
 * Central registry for AI providers.
 *
 * Goal: one file to swap the default model for any capability. The UI imports
 * the default of each capability — nothing else touches provider modules.
 * Adding a new provider = add an entry here + export a constant.
 *
 * This file runs on the SERVER ONLY because provider implementations that
 * need API keys live here. Client-side code must keep using the existing
 * client adapters (which round-trip through server actions).
 */

import 'server-only';

import { KlingVideoGenerator } from './providers/kling-video-generator';
import type { VideoGenerator } from './video-generator';

// ---------------------------------------------------------------------------
// Video (image-to-video)
// ---------------------------------------------------------------------------

const klingVideoGenerator = new KlingVideoGenerator();

export const videoProviders = {
  kling: klingVideoGenerator,
} as const satisfies Record<string, VideoGenerator>;

export type VideoProviderId = keyof typeof videoProviders;

/** Default provider used when the caller doesn't specify one. */
export const DEFAULT_VIDEO_PROVIDER: VideoProviderId =
  (process.env.DEFAULT_VIDEO_PROVIDER as VideoProviderId) ?? 'kling';

export function getVideoProvider(id?: VideoProviderId): VideoGenerator {
  const key = id ?? DEFAULT_VIDEO_PROVIDER;
  const provider = videoProviders[key];
  if (!provider) {
    throw new Error(`Video provider inconnu: ${key}`);
  }
  return provider;
}

/** Returns whether the default video provider has credentials set. */
export function isDefaultVideoProviderConfigured(): boolean {
  const p = videoProviders[DEFAULT_VIDEO_PROVIDER];
  // Not every provider exposes isConfigured; treat absence as "trust the env".
  // biome-ignore lint/suspicious/noExplicitAny: duck-typed capability check
  const maybe = p as any;
  return typeof maybe.isConfigured === 'function'
    ? Boolean(maybe.isConfigured())
    : true;
}

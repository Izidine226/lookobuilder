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

import type { ImageEditor } from '@/app/(app-pages)/projects/_domain/image-editor';
import { NanoBananaImageEditor } from '@/app/(app-pages)/projects/_domain/providers/nano-banana-image-editor';
import { OpenAIImageEditor } from '@/app/(app-pages)/projects/_domain/providers/openai-image-editor';
import type { VideoElementUploader } from './element-uploader';
import { GrokImagineVideoGenerator } from './providers/grok-imagine-video-generator';
import { KlingOfficialApiClient } from './providers/kling/kling-api-client';
import { KlingElementUploader } from './providers/kling/kling-element-uploader';
import { KlingV16VideoGenerator } from './providers/kling/kling-v1-6-video-generator';
import { KlingV3OmniVideoGenerator } from './providers/kling/kling-v3-omni-video-generator';
import { KlingV3VideoGenerator } from './providers/kling/kling-v3-video-generator';
import { SeedanceVideoGenerator } from './providers/seedance-video-generator';
import type { VideoCapabilities, VideoGenerator } from './video-generator';

// ---------------------------------------------------------------------------
// Video (image-to-video)
// ---------------------------------------------------------------------------

// DIP — each Kling provider depends on the abstract KlingApiClient
// interface, not on fetch. All current providers run on the official
// Kling API (api-singapore.klingai.com, JWT auth):
//   - kling-v3       → /v1/videos/image2video    (single image, model_name=kling-v3)
//   - kling-v3-omni  → /v1/videos/omni-video     (multi-image + Omni grammar + multi-shot)
//   - kling-v1-6     → /v1/videos/multi-image2video (legacy, ≤4 images)
const klingOfficial = new KlingOfficialApiClient();

const klingV3 = new KlingV3VideoGenerator(klingOfficial);
const klingV3Omni = new KlingV3OmniVideoGenerator(klingOfficial);
const klingV16 = new KlingV16VideoGenerator(klingOfficial);
const grokImagineVideoGenerator = new GrokImagineVideoGenerator();
const seedanceVideoGenerator = new SeedanceVideoGenerator();

export const videoProviders = {
  // Back-compat alias for existing rows in `scenes.video_provider`.
  kling: klingV3,
  'kling-v3': klingV3,
  'kling-v3-omni': klingV3Omni,
  'kling-v1-6': klingV16,
  'grok-imagine': grokImagineVideoGenerator,
  'seedance-2-fast': seedanceVideoGenerator,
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

// ---------------------------------------------------------------------------
// Element library uploaders (DIP — caller depends on VideoElementUploader)
// ---------------------------------------------------------------------------

const klingElementUploader = new KlingElementUploader(klingOfficial);

export const elementUploaders = {
  kling: klingElementUploader,
} as const satisfies Record<string, VideoElementUploader>;

export type ElementUploaderId = keyof typeof elementUploaders;

export function getElementUploader(
  id: ElementUploaderId = 'kling',
): VideoElementUploader {
  const u = elementUploaders[id];
  if (!u) throw new Error(`Element uploader inconnu: ${id}`);
  return u;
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

/** Lightweight descriptor exposed to the client (no SDK / secrets). Used by
 *  the UI to render a provider picker and gate input fields per provider. */
export interface VideoProviderDescriptor {
  id: VideoProviderId;
  label: string;
  capabilities: VideoCapabilities;
}

/** Server-side: list providers with their capabilities, safe to ship to the
 *  client. Filters out providers missing credentials so users only see what
 *  actually works in this deployment. */
export function listConfiguredVideoProviders(): VideoProviderDescriptor[] {
  return (Object.entries(videoProviders) as [VideoProviderId, VideoGenerator][])
    .filter(([, p]) => {
      // biome-ignore lint/suspicious/noExplicitAny: duck-typed capability check
      const maybe = p as any;
      return typeof maybe.isConfigured === 'function'
        ? Boolean(maybe.isConfigured())
        : true;
    })
    .map(([id, p]) => ({
      id,
      label: p.label,
      capabilities: p.capabilities,
    }));
}

// ---------------------------------------------------------------------------
// Image editing (image-to-image)
// ---------------------------------------------------------------------------

const nanoBananaImageEditor = new NanoBananaImageEditor();
const openAIImageEditor = new OpenAIImageEditor();

export const imageEditors = {
  'nano-banana-pro': nanoBananaImageEditor,
  'openai-gpt-image-2': openAIImageEditor,
} as const satisfies Record<string, ImageEditor>;

export type ImageEditorId = keyof typeof imageEditors;

export const DEFAULT_IMAGE_EDITOR: ImageEditorId =
  (process.env.DEFAULT_IMAGE_EDITOR as ImageEditorId) ?? 'nano-banana-pro';

export function getImageEditor(id?: ImageEditorId): ImageEditor {
  const key = id ?? DEFAULT_IMAGE_EDITOR;
  const editor = imageEditors[key];
  if (!editor) {
    throw new Error(`Image editor inconnu: ${key}`);
  }
  return editor;
}

export interface ImageEditorDescriptor {
  id: ImageEditorId;
  label: string;
}

/** Server-side: list configured image editors (filters out those missing
 *  credentials). Used by the SceneImageEditDialog to render the picker. */
export function listConfiguredImageEditors(): ImageEditorDescriptor[] {
  return (Object.entries(imageEditors) as [ImageEditorId, ImageEditor][])
    .filter(([, e]) => {
      // biome-ignore lint/suspicious/noExplicitAny: duck-typed
      const maybe = e as any;
      return typeof maybe.isConfigured === 'function'
        ? Boolean(maybe.isConfigured())
        : true;
    })
    .map(([id, e]) => ({ id, label: e.label }));
}

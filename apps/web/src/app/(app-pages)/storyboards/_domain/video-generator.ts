/**
 * Shot animation — pure domain contract.
 *
 * The UI and server actions only ever import VideoGenerator. Any concrete
 * provider (Kling, Grok Imagine, Runway, Pika, Luma, …) is a swappable
 * adapter and lives on the server side (API keys never leave it).
 *
 * SOLID:
 *   - Single Responsibility: this file ONLY defines the animation contract.
 *   - Interface Segregation: animation is its own contract, distinct from
 *     image generation. A provider that does both implements both interfaces.
 *     Optional capabilities (edit / extend) live behind optional methods so
 *     adapters that don't support them stay minimal.
 *   - Liskov Substitution: every adapter must respect AnimateInput as the
 *     superset; unsupported fields MUST be silently dropped, never crash.
 *   - Dependency Inversion: the Storyboard feature depends on this abstract
 *     contract, not on any specific SaaS API.
 */

export type VideoStatus = 'idle' | 'queued' | 'processing' | 'ready' | 'error';

/** Aspect ratios any adapter MAY support. Each adapter advertises its own
 *  subset via `capabilities.supportedAspectRatios`. */
export type AspectRatio =
  | '9:16'
  | '16:9'
  | '1:1'
  | '4:3'
  | '3:4'
  | '3:2'
  | '2:3';

/** Output resolution. Some providers (Grok) accept this; Kling derives it
 *  from the model. Optional everywhere. */
export type VideoResolution = '480p' | '720p' | '1080p';

/** Normalised error codes. Adapters map provider-specific errors to one of
 *  these so the UI stays provider-agnostic. */
export type AnimateErrorCode =
  | 'auth'
  | 'quota'
  | 'invalid_input'
  | 'moderation'
  | 'expired'
  | 'provider_down'
  | 'unknown';

export interface AnimateInput {
  /** Start frame URL — the opening still. Remote HTTPS or data URL. */
  imageUrl: string;
  /** Optional end frame URL. When provided, providers that support tail
   *  frames (e.g. Kling `image_tail`) interpolate from start → end. Adapters
   *  that don't support it silently ignore. */
  endImageUrl?: string;
  /** Optional reference frames (multi-image conditioning, e.g. Grok
   *  `reference_images`). Adapters that don't support it silently ignore. */
  referenceImageUrls?: string[];
  /** Optional labelled references — same images as `referenceImageUrls`,
   *  paired with the named subject they represent. When provided, adapters
   *  that build a per-image legend (Grok's `<IMAGE_N>` syntax) can name
   *  each one explicitly so the model knows whose voice belongs to whom.
   *  When both fields are passed, this one takes precedence. */
  references?: Array<{
    url: string;
    label: string;
    kind?: 'character' | 'location' | 'prop';
    /** Omni grammar binding — e.g. `<<<element_1>>>`. When the chosen
     *  provider declares `supportsOmniGrammar`, the adapter aligns each
     *  reference image with the slot tag the prompt mentions, so the
     *  upstream model knows which face goes with which name. */
    slotTag?: string;
    /** When the catalog row has been uploaded to the provider's library,
     *  this carries the server-side id (e.g. Kling's element_id). The
     *  adapter uses it in `element_list[]` instead of re-uploading the
     *  URL — better identity stability across many generations. */
    libraryElementId?: string;
    /** The identity description (e.g. "bearded man") used by providers like
     *  Grok to help identify the subject in the scene if names are not enough. */
    visualDescriptor?: string | null;
  }>;
  /** What should happen on screen — short English sentence. */
  motionPrompt: string;
  /** Hints the provider may or may not honour. */
  durationSeconds?: number;
  aspectRatio?: AspectRatio;
  resolution?: VideoResolution;
}

export interface AnimateResult {
  provider: string; // 'kling' / 'grok-imagine' / 'stub' / …
  status: VideoStatus;
  /** Final video URL when status === 'ready'. May be ephemeral — callers
   *  that need long-term storage should download + re-upload. */
  videoUrl?: string;
  /** Provider job ID for polling / audit. */
  jobId?: string;
  /** Human-readable error when status === 'error'. */
  error?: string;
  /** Normalised error code — lets the UI react without parsing strings. */
  errorCode?: AnimateErrorCode;
}

/** What a given adapter can handle. Used by the UI to gate inputs (grey out
 *  fields the chosen provider doesn't support) and by tests as a contract
 *  check. All fields are advisory — invalid combinations may still be
 *  rejected by the upstream API. */
export interface VideoCapabilities {
  supportsEndFrame: boolean;
  supportsReferenceImages: boolean;
  /** How many reference images the adapter accepts as raw URLs / base64
   *  (i.e. anything we can pass without prior upload to a provider-side
   *  asset library). Default 0 = no URL refs. */
  maxReferenceImagesByUrl?: number;
  /** How many reference images the adapter accepts as IDs into a
   *  provider-side library (e.g. Kling `element_list[].element_id`). The
   *  references must have been uploaded ahead of time. Default 0. */
  maxReferenceImagesById?: number;
  /** Adapter consumes Omni-grammar prompts (`<<<element_N>>>`,
   *  `<<<image_N>>>`, `<<<voice_N>>>`) verbatim. When false (default),
   *  the caller must denormalise the prompt to plain text first. */
  supportsOmniGrammar?: boolean;
  /** Provider accepts a video reference (e.g. Kling Omni). */
  supportsVideoReference?: boolean;
  /** Provider accepts a multi-shot prompt (one generation → N shots). */
  supportsMultiShot?: boolean;
  /** [min, max] in seconds, inclusive. */
  durationRange: readonly [number, number];
  supportedAspectRatios: readonly AspectRatio[];
  supportedResolutions: readonly VideoResolution[];
  /** Output URLs need to be downloaded + persisted — the provider's CDN
   *  expires links after a short while. */
  ephemeralOutputs: boolean;
}

/**
 * Kicks off (or synchronously returns) an animation for one still image.
 * Providers that are async should either poll internally and resolve when
 * ready, or return status: 'queued' + jobId and let the caller poll via
 * getStatus().
 */
export interface VideoGenerator {
  readonly id: string;
  readonly label: string;
  readonly capabilities: VideoCapabilities;
  animate(input: AnimateInput): Promise<AnimateResult>;
  /** Optional: poll a previously-started job. */
  getStatus?(jobId: string): Promise<AnimateResult>;
}

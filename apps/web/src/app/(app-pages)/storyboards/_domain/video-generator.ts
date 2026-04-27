/**
 * Shot animation — pure domain contract.
 *
 * The UI and server actions only ever import VideoGenerator. Any concrete
 * provider (Kling, Runway, Pika, Luma, …) is a swappable adapter and lives
 * on the server side (API keys never leave it).
 *
 * SOLID:
 *   - Interface Segregation: animation is its own contract, distinct from
 *     image generation. A provider that does both implements both interfaces.
 *   - Dependency Inversion: the Storyboard feature depends on this abstract
 *     contract, not on any specific SaaS API.
 */

export type VideoStatus = 'idle' | 'queued' | 'processing' | 'ready' | 'error';

export interface AnimateInput {
  /** Start frame URL — the opening still. Remote HTTPS or data URL. */
  imageUrl: string;
  /** Optional end frame URL. When provided, providers that support tail
   *  frames (e.g. Kling `image_tail`) interpolate from start → end. */
  endImageUrl?: string;
  /** What should happen on screen — short English sentence. */
  motionPrompt: string;
  /** Optional seed + duration hints the provider may or may not honour. */
  durationSeconds?: number;
  aspectRatio?: '9:16' | '16:9' | '1:1';
}

export interface AnimateResult {
  provider: string; // 'kling' / 'runway' / 'stub' / …
  status: VideoStatus;
  /** Final video URL when status === 'ready'. */
  videoUrl?: string;
  /** Provider job ID for polling / audit. */
  jobId?: string;
  /** Error message when status === 'error'. */
  error?: string;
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
  animate(input: AnimateInput): Promise<AnimateResult>;
  /** Optional: poll a previously-started job. */
  getStatus?(jobId: string): Promise<AnimateResult>;
}

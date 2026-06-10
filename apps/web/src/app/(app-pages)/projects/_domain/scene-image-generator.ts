import type { ImageGenAuditContext } from './image-generation-logger';

/**
 * Scene-level keyframe generator.
 *
 * Produces ONE still per call (caller may invoke N times in parallel for
 * variants). The image is composed from the project's compiled Omni prompt
 * + character/location reference photos so identity stays consistent.
 *
 * SOLID: the UI depends on this contract. Today's implementation is Nano
 * Banana Pro (Gemini 3 Pro Image Preview). Tomorrow we can swap to fal.ai,
 * Replicate, or anything else by adding a sibling adapter.
 */

export interface SceneKeyframeReference {
  /** Stable label injected into the prompt: "Marie", "Café du coin"… */
  label: string;
  /** Free-form description so the model knows what to keep consistent. */
  description: string;
  /** Data URL or remote URL of the reference photo. */
  imageUrl: string;
  /** Whether this is a character, a location, or a continuity anchor.
   *  - 'character' / 'location' : catalog identity — keep facial features,
   *    decor, etc. consistent.
   *  - 'continuity' : a previously-validated frame of the SAME shot (e.g.
   *    the start frame, when generating the end frame). The model must
   *    treat it as a "later moment" rendering, not as a separate subject. */
  kind: 'character' | 'location' | 'continuity';
}

export interface SceneKeyframeInput {
  /** Final compiled prompt from omni-compiler.ts. Keep verbatim. */
  prompt: string;
  /** Photos to anchor identity on. Order determines image_1, image_2, … */
  references: SceneKeyframeReference[];
  /** 9:16 / 16:9 / 1:1. Defaults to 9:16 (vertical TikTok). */
  aspectRatio?: '9:16' | '16:9' | '1:1';
  /**
   * Optional free-form user notes appended to the prompt as additional
   * visual hints ("plus triste", "lumière dorée", "Marie au premier
   * plan", …). Lets the user iterate without rewriting action/dialogue.
   */
  hint?: string;
  /** Optional audit context — written to logs/image-generations/ by the provider. */
  auditContext?: ImageGenAuditContext;
}

export interface SceneKeyframeOutput {
  /** Data URL of the generated image (PNG/JPEG). */
  imageUrl: string;
  /** Provider that generated this image (audit trail). */
  provider: string;
  /** Optional safety / quality notes the provider returned. */
  notes?: string;
}

export interface SceneImageGenerator {
  readonly id: string;
  readonly label: string;
  generate(input: SceneKeyframeInput): Promise<SceneKeyframeOutput>;
}

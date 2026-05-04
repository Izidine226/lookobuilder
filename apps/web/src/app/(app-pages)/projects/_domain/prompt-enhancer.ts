/**
 * Pure domain contract for "improve a scene-image prompt with vision AI".
 *
 * Given an existing reference image (the start frame, or the current
 * selected variant) and a free-text user prompt, the enhancer:
 *   1. Analyses the image (who is where, framing, lighting, decor).
 *   2. Rewrites the user prompt so character positions, blocking and
 *      continuity cues are explicit — the kind of detail Nano Banana needs
 *      to keep the cast in the right place from one frame to the next.
 *
 * SOLID:
 *   - SRP : only defines the enhancement contract.
 *   - DIP : the server action depends on this abstraction; the concrete
 *     Gemini-backed provider is wired at the call site.
 *   - OCP : a future provider (Claude vision, GPT-4o, etc.) can implement
 *     this same interface without changing the action.
 */

export type EnhancePromptFrame = 'start' | 'end';

export interface EnhancePromptInput {
  /** Visual anchor — public HTTPS URL or `data:image/...;base64,...`.
   *  For an "end" frame this should be the selected start image (so the
   *  enhancer knows where the cast already stands). For a "start" frame
   *  this can be any existing variant the user wants to riff on. */
  imageUrl: string;
  /** What the user typed in the prompt textarea. May be empty — in that
   *  case the enhancer drafts a prompt from scratch from the image. */
  userPrompt: string;
  /** Which keyframe we're enhancing the prompt FOR. Drives the tone:
   *  the "start" prompt describes the opening pose; the "end" prompt
   *  describes the final pose / what changes. */
  frame: EnhancePromptFrame;
  /** Names of characters known to the project — lets the enhancer use
   *  `@Name` mentions that resolve downstream instead of hallucinating. */
  knownCharacterNames: string[];
}

export interface EnhancePromptOutput {
  /** The rewritten prompt, ready to drop into the textarea. Must keep
   *  `@Name` mentions for any cast member referenced. */
  enhancedPrompt: string;
  /** Optional structured blocking the model extracted from the image,
   *  surfaced for debug / future UI (e.g. a small "AI saw: @Marie left,
   *  @Paul right" chip under the prompt). Can be empty. */
  blocking?: {
    characters: Array<{
      name: string;
      position: string;
      depth: string;
      pose: string;
    }>;
    framing?: string;
    lighting?: string;
  };
}

export interface PromptEnhancer {
  readonly id: string;
  readonly label: string;
  isConfigured(): boolean;
  enhance(input: EnhancePromptInput): Promise<EnhancePromptOutput>;
}

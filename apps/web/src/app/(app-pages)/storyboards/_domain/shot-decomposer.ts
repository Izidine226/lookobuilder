import type { Character, Location, Prop, ShotDirection } from './types';

/**
 * Decomposes a raw scene script into an ordered list of shot drafts.
 *
 * The UI depends only on this interface (DIP). Swapping Gemini for another
 * LLM is a single adapter change — the reducer and components stay untouched.
 */
export interface ShotDecomposer {
  decompose(input: DecomposeInput): Promise<ShotDraft[]>;
}

export interface DecomposeInput {
  script: string;
  characters: Character[];
  locations: Location[];
  props: Prop[];
  /** Cible de nombre de prises (1-10). Défaut côté serveur si absent. */
  targetShotCount?: number;
}

/**
 * A shot draft — same shape as the editable fields of `Shot`, minus variants
 * and UI transient state. The reducer hydrates this into a full Shot with ids
 * and the default variant count.
 */
export interface ShotDraft {
  dialogue: string;
  /** IDs of characters present in this shot, ORDERED — position N maps to
   *  Kling Omni's <<<element_N>>> slot at export time. */
  characterIds: string[];
  /** Same for props if referenced. */
  propIds: string[];
  direction: ShotDirection;
}

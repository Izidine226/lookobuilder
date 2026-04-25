'use client';

import {
  decomposeStoryAction,
  extendStoryAction,
} from '@/data/user/story-decompose';
import type {
  DecomposeStoryInput,
  ExtendStoryInput,
  StoryDecomposer,
  StoryDecomposition,
} from './story-decomposer';

/**
 * Client adapter. The UI depends on StoryDecomposer — swapping Gemini for
 * another LLM is a one-file change.
 */
export class GeminiStoryDecomposer implements StoryDecomposer {
  async decompose(input: DecomposeStoryInput): Promise<StoryDecomposition> {
    const result = await decomposeStoryAction(input);
    return unwrap(result);
  }

  async extend(input: ExtendStoryInput): Promise<StoryDecomposition> {
    const result = await extendStoryAction(input);
    return unwrap(result);
  }
}

// biome-ignore lint/suspicious/noExplicitAny: thin shim for next-safe-action result envelope
function unwrap(result: any): StoryDecomposition {
  if (result?.serverError) throw new Error(result.serverError);
  if (result?.validationErrors) {
    throw new Error('Paramètres invalides.');
  }
  if (!result?.data) {
    throw new Error('Réponse vide du décomposeur.');
  }
  return result.data;
}

export const geminiStoryDecomposer: StoryDecomposer = new GeminiStoryDecomposer();

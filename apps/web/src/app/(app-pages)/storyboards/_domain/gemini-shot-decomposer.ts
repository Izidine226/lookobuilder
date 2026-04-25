'use client';

import { decomposeShotsAction } from '@/data/user/shots-decompose';
import type {
  DecomposeInput,
  ShotDecomposer,
  ShotDraft,
} from './shot-decomposer';

/**
 * Client-side adapter: fulfills ShotDecomposer by delegating to the server
 * action (Gemini lives behind the server boundary to keep the API key safe).
 */
export class GeminiShotDecomposer implements ShotDecomposer {
  async decompose(input: DecomposeInput): Promise<ShotDraft[]> {
    const result = await decomposeShotsAction({
      script: input.script,
      characters: input.characters.map((c) => ({ id: c.id, name: c.name })),
      locations: input.locations.map((l) => ({ id: l.id, name: l.name })),
      props: input.props.map((p) => ({ id: p.id, name: p.name })),
      targetShotCount: input.targetShotCount,
    });

    if (result?.serverError) throw new Error(result.serverError);
    if (result?.validationErrors) {
      throw new Error('Paramètres invalides pour la décomposition.');
    }
    if (!result?.data?.drafts) {
      throw new Error("Aucune prise n'a été retournée par le modèle.");
    }

    return result.data.drafts;
  }
}

export const geminiShotDecomposer: ShotDecomposer = new GeminiShotDecomposer();

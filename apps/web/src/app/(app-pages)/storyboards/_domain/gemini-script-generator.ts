'use client';

import { generateScriptAction } from '@/data/user/scripts';
import type { ScriptGenerateInput, ScriptGenerator } from './script-generator';

/**
 * Client-side adapter: fulfills the `ScriptGenerator` interface by delegating
 * to the server action, which is the only place allowed to hold GEMINI_API_KEY.
 *
 * DIP: the UI depends only on ScriptGenerator; swapping Gemini for another
 * provider is a one-file change here.
 */
export class GeminiScriptGenerator implements ScriptGenerator {
  async generate(input: ScriptGenerateInput): Promise<string> {
    const result = await generateScriptAction({
      seed: input.seed,
      prompt: input.prompt,
      locationsCount: input.locations.length,
      charactersCount: input.characters.length,
      propsCount: input.props.length,
    });

    if (result?.serverError) {
      throw new Error(result.serverError);
    }
    if (result?.validationErrors) {
      throw new Error('Paramètres invalides pour la génération du script.');
    }
    if (!result?.data) {
      throw new Error("Aucun script n'a été retourné par le modèle.");
    }

    return result.data;
  }
}

export const geminiScriptGenerator: ScriptGenerator = new GeminiScriptGenerator();

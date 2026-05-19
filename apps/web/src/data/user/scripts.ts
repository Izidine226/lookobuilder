'use server';

import { authActionClient } from '@/lib/safe-action';
import { callGatewayChatForUser } from '@/lib/credits/gateway-text';
import { z } from 'zod';

/**
 * Server-side script generator backed by Gemini (text model).
 * Kept separate from the image generator: text prompts are cheaper / faster
 * to iterate on, so we use a Flash model here. Image generation uses
 * Nano Banana Pro (gemini-3-pro-image-preview) via another server action.
 *
 * Routed through the LiteLLM gateway so each call is metered against the
 * caller's credit ledger via the webhook.
 */

const SCRIPT_MODEL = 'gemini-2.5-flash';

const generateScriptSchema = z.object({
  seed: z.string().optional(),
  prompt: z.string().optional(),
  locationsCount: z.number().int().min(0),
  charactersCount: z.number().int().min(0),
  propsCount: z.number().int().min(0),
});

export const generateScriptAction = authActionClient
  .schema(generateScriptSchema)
  .action(async ({ parsedInput, ctx }) => {
    const systemInstruction = buildSystemInstruction(parsedInput);
    const userMessage = buildUserMessage(parsedInput);

    try {
      const response = await callGatewayChatForUser({
        userId: ctx.userId,
        feature: 'generate_script',
        request: {
          model: SCRIPT_MODEL,
          temperature: 0.85,
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: userMessage },
          ],
        },
      });

      const text = response.choices[0]?.message?.content ?? '';
      if (!text.trim()) {
        throw new Error('Réponse vide du modèle.');
      }
      return text.trim();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur inconnue';
      throw new Error(`Génération du script échouée : ${msg}`);
    }
  });

// ---------------------------------------------------------------------------
// Prompt builders
// ---------------------------------------------------------------------------

function buildSystemInstruction(input: z.infer<typeof generateScriptSchema>) {
  const { locationsCount, charactersCount, propsCount } = input;
  return [
    "Tu es scénariste pour des mini-séries TikTok verticales (9:16).",
    "Ton style : sobre, visuel, rythmé, idéal pour un storyboard.",
    '',
    'Contrainte OBLIGATOIRE — Mentions :',
    '  Tu dois référencer les éléments disponibles uniquement via ces mentions littérales :',
    locationsCount > 0
      ? `  • @Lieu 1 à @Lieu ${locationsCount} pour les lieux`
      : '  • Aucun lieu disponible — ne mentionne aucun lieu.',
    charactersCount > 0
      ? `  • @Personnage 1 à @Personnage ${charactersCount} pour les personnages`
      : '  • Aucun personnage disponible — ne mentionne aucun personnage.',
    propsCount > 0
      ? `  • @Objet 1 à @Objet ${propsCount} pour les objets`
      : '  • Aucun objet disponible — ne mentionne aucun objet.',
    '',
    'Règles :',
    '  - Écris en français.',
    '  - Maximum 15 lignes.',
    '  - Un paragraphe = un moment de la scène.',
    '  - Dialogues préfixés par "@Personnage N —" (ex. : "@Personnage 1 — Tu es là ?").',
    "  - Utilise les mentions EXACTEMENT (espace inclus, ex. : @Lieu 1).",
    "  - N'invente pas de mention hors de la plage autorisée.",
    '  - Réponds UNIQUEMENT avec le script, sans préambule ni explication.',
  ].join('\n');
}

function buildUserMessage(input: z.infer<typeof generateScriptSchema>) {
  const bits: string[] = [];
  if (input.seed && input.seed.trim().length > 0) {
    bits.push(
      'Réécris / étends ce script existant en gardant son fil narratif :',
      input.seed.trim(),
    );
  } else {
    bits.push("Écris un script pour une scène courte de mini-série TikTok.");
  }
  if (input.prompt && input.prompt.trim().length > 0) {
    bits.push('', 'Instruction utilisateur :', input.prompt.trim());
  }
  return bits.join('\n');
}

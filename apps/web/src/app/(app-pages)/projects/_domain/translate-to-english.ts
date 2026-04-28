/**
 * Translate French scene/camera-plan text into English for Kling.
 *
 * Why: Kling-v3 follows English cinematic prompts noticeably better than
 * French. We keep the user's French content as-is in the editor (and in
 * Omni's compiled Cast/Style/References blocks), but the action +
 * actionPlan strings that drive the actual motion get translated on the
 * fly before each animate call.
 *
 * SOLID:
 *   - Single Responsibility: pure translator, no Kling concerns leak in.
 *   - Dependency Inversion: caller passes a `GoogleGenAI` instance so the
 *     same client can be reused / swapped / mocked in tests.
 *
 * Critical constraint: Omni element / image / shot tags MUST survive the
 * round-trip untouched. The system prompt is explicit about this and the
 * temperature is pinned low to discourage paraphrasing.
 */

import { GoogleGenAI } from '@google/genai';

const TRANSLATE_MODEL = 'gemini-2.5-flash';

/**
 * Translate a French cinematic-prompt fragment into English. No-op on
 * empty input. Preserves Omni tags (`<<<element_N>>>`, `<<<image_N>>>`)
 * and shot codes ([GP], [PR], [OTS], …) verbatim.
 */
export async function translateToEnglish(
  ai: GoogleGenAI,
  text: string,
): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) return text;

  const systemInstruction = [
    'You are a film-set translator. Translate the French input into clear, idiomatic English suitable for an AI video-generation prompt (Kling).',
    '',
    'STRICT RULES:',
    '  • Preserve every tag verbatim — never translate, paraphrase, or reformat them. This includes:',
    '      <<<element_N>>>, <<<image_N>>>, <<<voice_N>>> (Omni slots)',
    '      [GP], [PR], [PM], [OTS], [POV], [TGP], [TPL], [INC], [INS], [AER], [TRV] etc. (shot codes in square brackets)',
    '  • Use natural English film vocabulary where it fits: "close-up" (gros plan), "over-the-shoulder" (contre-champ sur l\'épaule), "wide shot" (plan large), "two-shot" (plan à deux), "tracking shot" (travelling), etc.',
    '  • Stay faithful: do not add or drop information.',
    '  • Output ONLY the translation. No preamble, no explanation, no quotes.',
  ].join('\n');

  const response = await ai.models.generateContent({
    model: TRANSLATE_MODEL,
    contents: [{ role: 'user', parts: [{ text: trimmed }] }],
    config: {
      systemInstruction,
      temperature: 0.1,
    },
  });

  const translated = response.text?.trim();
  return translated && translated.length > 0 ? translated : text;
}

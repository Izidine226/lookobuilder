/**
 * Translate French scene/camera-plan text into English for Kling.
 *
 * Why: Kling-v3 follows English cinematic prompts noticeably better than
 * French. We keep the user's French content as-is in the editor (and in
 * Omni's compiled Cast/Style/References blocks), but the action +
 * actionPlan strings that drive the actual motion get translated on the
 * fly before each animate call.
 *
 * Routing: goes through the LiteLLM gateway with the caller's user id so
 * the call is metered against their credit ledger (one debit per
 * translate). Inngest workers must pass `userId` explicitly — the
 * pipeline can't infer it from the scene row alone.
 *
 * Critical constraint: Omni element / image / shot tags MUST survive the
 * round-trip untouched. The system prompt is explicit about this and the
 * temperature is pinned low to discourage paraphrasing.
 */

import { callGatewayChatForUser } from '@/lib/credits/gateway-text';

const TRANSLATE_MODEL = 'gemini-2.5-flash';

/**
 * Translate a French cinematic-prompt fragment into English. No-op on
 * empty input. Preserves Omni tags (`<<<element_N>>>`, `<<<image_N>>>`)
 * and shot codes ([GP], [PR], [OTS], …) verbatim.
 */
export async function translateToEnglish(
  userId: string,
  text: string,
): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) return text;

  const systemInstruction = [
    'You are a film-set translator. Translate the French input into clear, BASIC English suitable for an AI video / image generation prompt.',
    '',
    'STRICT RULES (in priority order):',
    '  1. Preserve every tag verbatim — never translate, paraphrase, or reformat them:',
    '      <<<element_N>>>, <<<image_N>>>, <<<voice_N>>> (Omni slots)',
    '      {{ref:UUID}} (scene-compiler reference tokens — keep braces, "ref:" prefix and id intact)',
    '      [GP], [PR], [PM], [OTS], [POV], [TGP], [TPL], [INC], [INS], [AER], [TRV] etc. (shot codes in square brackets)',
    '  2. Repeat character names verbatim every single time — NEVER use pronouns ("he", "she", "they", "him", "her") or synonyms ("the man", "the doctor"). If the input says "Marie", every reference to Marie in the output is still "Marie".',
    '  3. Use BASIC vocabulary only. Choose the simplest, most concrete word. Avoid literary synonyms. Examples:',
    '       "regard exaspéré" → "annoyed look" (NOT "exasperated gaze")',
    '       "se dirige vers"   → "walks to" (NOT "heads towards")',
    '       "saisir"           → "take" (NOT "grasp")',
    '       "magnifique"       → "beautiful" (NOT "magnificent" / "stunning")',
    '  4. Use the present tense and short sentences (≤ 15 words). Split long sentences.',
    '  5. Use natural English film vocabulary where it fits: "close-up" (gros plan), "over-the-shoulder" (contre-champ), "wide shot" (plan large), "two-shot" (plan à deux), "tracking shot" (travelling).',
    '  6. Stay faithful: do not add or drop information.',
    '  7. Output ONLY the translation. No preamble, no explanation, no quotes.',
    '',
    'Why these rules: the downstream model loses identity when names are replaced by pronouns and gets confused by ornate vocabulary. Plain repeated names + simple words = consistent characters across the whole episode.',
  ].join('\n');

  const response = await callGatewayChatForUser({
    userId,
    feature: 'translate_to_english',
    request: {
      model: TRANSLATE_MODEL,
      temperature: 0.1,
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: trimmed },
      ],
    },
  });

  const translated = response.choices[0]?.message?.content?.trim();
  return translated && translated.length > 0 ? translated : text;
}

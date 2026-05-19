/**
 * Gemini-backed PromptEnhancer.
 *
 * Routes through the LiteLLM gateway so the call is metered against the
 * caller's credit ledger. Callers MUST pass a `litellmKey` (mint via
 * `ensureLiteLlmKey(userId)`) — there is no direct-SDK fallback.
 *
 * Single-call vision + reasoning : we feed the source image inline, the
 * user's free-text prompt, the cast and the target frame side, and ask
 * Gemini 2.5 Pro to (a) read the blocking off the image and (b) merge it
 * with the user's intent into one explicit, position-aware prompt.
 */

import 'server-only';

import {
  callGatewayChat,
  toDataUrl,
} from '@/lib/credits/gateway-chat';
import { timed } from '@/lib/logging/logger';
import { estimateTextCost } from '@/lib/inngest/pricing';
import { recordUsage } from '@/lib/inngest/usage-tracker';
import type {
  EnhancePromptInput,
  EnhancePromptOutput,
  PromptEnhancer,
} from '../prompt-enhancer';

const MODEL = 'gemini-2.5-pro';

export type GeminiPromptEnhancerOptions = {
  /** Required: virtual key minted via `ensureLiteLlmKey(userId)`. */
  litellmKey: string;
  userId: string;
  /** Scope for the structured log row — lets the admin tail filter by scene. */
  sceneId?: string | null;
  /** Optional correlation id threaded by the calling action. */
  traceId?: string | null;
};

export class GeminiPromptEnhancer implements PromptEnhancer {
  readonly id = 'gemini-2-5-pro';
  readonly label = 'Gemini 2.5 Pro (vision)';

  constructor(private readonly options: GeminiPromptEnhancerOptions) {}

  isConfigured(): boolean {
    return Boolean(this.options.litellmKey);
  }

  async enhance(input: EnhancePromptInput): Promise<EnhancePromptOutput> {
    const logCtx = {
      source: 'provider' as const,
      provider: 'gemini',
      model: MODEL,
      user_id: this.options.userId,
      scene_id: this.options.sceneId ?? null,
      metadata: {
        frame: input.frame,
        prompt_chars: input.userPrompt.length,
        known_characters: input.knownCharacterNames.length,
        trace_id: this.options.traceId ?? null,
      },
    };
    try {
      const { result, tokensInput, tokensOutput } = await timed(
        { ...logCtx, event: 'provider.prompt_enhancer.gateway' },
        () => this.enhanceViaGateway(input),
      );
      await recordUsage({
        user_id: this.options.userId,
        scene_id: this.options.sceneId ?? null,
        provider: 'gemini',
        model: MODEL,
        operation: 'text_gen',
        cost_usd: estimateTextCost(MODEL, tokensInput, tokensOutput) ?? null,
        tokens_input: tokensInput,
        tokens_output: tokensOutput,
        status: 'success',
        metadata: {
          frame: input.frame,
          trace_id: this.options.traceId ?? null,
          feature: 'enhance_prompt',
        },
      });
      return result;
    } catch (err) {
      await recordUsage({
        user_id: this.options.userId,
        scene_id: this.options.sceneId ?? null,
        provider: 'gemini',
        model: MODEL,
        operation: 'text_gen',
        status: 'error',
        error_message: err instanceof Error ? err.message : String(err),
        metadata: {
          frame: input.frame,
          trace_id: this.options.traceId ?? null,
          feature: 'enhance_prompt',
        },
      });
      throw err;
    }
  }

  private async enhanceViaGateway(
    input: EnhancePromptInput,
  ): Promise<{
    result: EnhancePromptOutput;
    tokensInput: number;
    tokensOutput: number;
  }> {
    const dataUrl = await toDataUrl(input.imageUrl);
    if (!dataUrl) {
      throw new Error('Image source illisible — impossible de l\'analyser.');
    }
    const { systemInstruction, userText } = buildPromptText(input);

    const res = await callGatewayChat({
      litellmKey: this.options.litellmKey,
      metadata: {
        looko_user_id: this.options.userId,
        feature: 'enhance_prompt',
      },
      request: {
        model: MODEL,
        temperature: 0.4,
        messages: [
          { role: 'system', content: systemInstruction },
          {
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url: dataUrl } },
              { type: 'text', text: userText },
            ],
          },
        ],
        json_schema: {
          name: 'EnhancePromptOutput',
          strict: true,
          schema: {
            type: 'object',
            additionalProperties: false,
            required: ['enhancedPrompt'],
            properties: {
              enhancedPrompt: { type: 'string' },
              blocking: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  characters: {
                    type: 'array',
                    items: {
                      type: 'object',
                      additionalProperties: false,
                      required: ['name', 'position', 'depth', 'pose'],
                      properties: {
                        name: { type: 'string' },
                        position: { type: 'string' },
                        depth: { type: 'string' },
                        pose: { type: 'string' },
                      },
                    },
                  },
                  framing: { type: 'string' },
                  lighting: { type: 'string' },
                },
              },
            },
          },
        },
      },
    });

    const text = res.choices[0]?.message?.content ?? '';
    let parsed: EnhancePromptOutput;
    try {
      parsed = JSON.parse(text) as EnhancePromptOutput;
    } catch {
      throw new Error('Réponse non-JSON du modèle (gateway).');
    }
    if (!parsed.enhancedPrompt?.trim()) {
      throw new Error('Le modèle n\'a pas retourné de prompt amélioré.');
    }
    return {
      result: parsed,
      tokensInput: res.usage?.prompt_tokens ?? 0,
      tokensOutput: res.usage?.completion_tokens ?? 0,
    };
  }
}

function buildPromptText(input: EnhancePromptInput): {
  systemInstruction: string;
  userText: string;
} {
  const castClause = input.knownCharacterNames.length
    ? `Cast disponible (n'utilise QUE ces noms, en @mention) : ${input.knownCharacterNames
        .map((n) => `@${n}`)
        .join(', ')}.`
    : 'Aucun personnage nommé n\'est attaché au projet — décris les sujets génériquement ("l\'homme à gauche", "la femme au centre").';
  const frameClause =
    input.frame === 'start'
      ? 'Tu écris le prompt pour l\'IMAGE DE DÉPART de la scène — la posture / placement INITIAL des personnages, leur cadrage, l\'ambiance.'
      : 'Tu écris le prompt pour l\'IMAGE D\'ARRIVÉE de la scène — l\'image fournie est le DÉPART (ancrage de continuité). Décris ce que les personnages FONT À LA FIN.';
  const systemInstruction = [
    'Tu es directeur de la photo + script-supervisor. Tu analyses une image de référence et tu réécris le prompt utilisateur en prompt explicitement positionné.',
    '',
    '=== Mission ===',
    '1) Lis le blocking de l\'image fournie : qui est où, posture, cadrage, lumière.',
    '2) Lis l\'intention de l\'utilisateur dans son prompt brut.',
    '3) Réécris UN SEUL prompt qui combine les deux.',
    '',
    '=== Règles ===',
    `  • ${castClause}`,
    '  • Garde le style placeholder du textarea : court, virgules, fragments descriptifs.',
    '  • Toujours en français.',
    '  • Si le prompt utilisateur est vide, drafte depuis l\'image seule.',
    '  • L\'INTENTION DE L\'UTILISATEUR PRIME en cas de contradiction.',
    `  • ${frameClause}`,
    '',
    'Retourne strictement le JSON décrit par le schéma.',
  ].join('\n');
  const userText = [
    'Image ci-dessus : référence visuelle à analyser.',
    '',
    'Prompt utilisateur (à améliorer) :',
    input.userPrompt.trim() || '(vide — drafte depuis zéro)',
  ].join('\n');
  return { systemInstruction, userText };
}

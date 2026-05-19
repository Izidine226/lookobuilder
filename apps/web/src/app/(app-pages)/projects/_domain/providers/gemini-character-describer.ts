/**
 * Gemini-backed CharacterVisualDescriber.
 *
 * Routes through the LiteLLM gateway so the call is metered against the
 * caller's credit ledger. Callers MUST pass a `litellmKey` (mint via
 * `ensureLiteLlmKey(userId)`) — there is no direct-SDK fallback.
 */

import 'server-only';
import { callGatewayChat, toDataUrl } from '@/lib/credits/gateway-chat';
import { timed } from '@/lib/logging/logger';
import { estimateTextCost } from '@/lib/inngest/pricing';
import { recordUsage } from '@/lib/inngest/usage-tracker';
import type {
  CharacterVisualDescriber,
  DescribeCharacterInput,
  DescribeCharacterOutput,
} from '../character-visual-describer';

const MODEL = 'gemini-2.5-flash';

export type GeminiCharacterDescriberOptions = {
  /** Required: virtual key minted via `ensureLiteLlmKey(userId)`. */
  litellmKey: string;
  userId: string;
  /** Catalog id of the character/location row being described. */
  targetId?: string | null;
  traceId?: string | null;
};

export class GeminiCharacterDescriber implements CharacterVisualDescriber {
  constructor(private readonly options: GeminiCharacterDescriberOptions) {}

  async describe(input: DescribeCharacterInput): Promise<DescribeCharacterOutput> {
    const logCtx = {
      source: 'provider' as const,
      provider: 'gemini',
      model: MODEL,
      user_id: this.options.userId,
      metadata: {
        target_kind: input.kind ?? 'character',
        target_id: this.options.targetId ?? null,
        trace_id: this.options.traceId ?? null,
      },
    };
    try {
      const { result, tokensInput, tokensOutput } = await timed(
        { ...logCtx, event: 'provider.describer.gateway' },
        () => this.describeViaGateway(input),
      );
      await recordUsage({
        user_id: this.options.userId,
        provider: 'gemini',
        model: MODEL,
        operation: 'describe',
        cost_usd: estimateTextCost(MODEL, tokensInput, tokensOutput) ?? null,
        tokens_input: tokensInput,
        tokens_output: tokensOutput,
        status: 'success',
        metadata: {
          target_kind: input.kind ?? 'character',
          target_id: this.options.targetId ?? null,
          trace_id: this.options.traceId ?? null,
        },
      });
      return result;
    } catch (err) {
      await recordUsage({
        user_id: this.options.userId,
        provider: 'gemini',
        model: MODEL,
        operation: 'describe',
        status: 'error',
        error_message: err instanceof Error ? err.message : String(err),
        metadata: {
          target_kind: input.kind ?? 'character',
          target_id: this.options.targetId ?? null,
          trace_id: this.options.traceId ?? null,
        },
      });
      throw err;
    }
  }

  private async describeViaGateway(
    input: DescribeCharacterInput,
  ): Promise<{
    result: DescribeCharacterOutput;
    tokensInput: number;
    tokensOutput: number;
  }> {
    const dataUrl = await toDataUrl(input.imageUrl);
    if (!dataUrl) throw new Error('Image source illisible.');

    const isChar = input.kind !== 'location';
    const systemInstruction = isChar
      ? [
          'Produis une phrase de 6 à 12 mots en français décrivant les traits physiques les plus saillants + la tenue de la personne sur l\'image.',
          'Concentre-toi UNIQUEMENT sur le visible : genre, couleur/style des cheveux, vêtements, accessoires distinctifs.',
          'Pas de nom, pas de personnalité, pas de contexte.',
          "Format : '[genre] avec [trait] et [tenue]'.",
        ].join('\n')
      : [
          'Produis une phrase de 6 à 12 mots en français décrivant l\'essence visuelle de ce lieu.',
          'Focus sur la lumière, l\'architecture et les objets principaux.',
          "Format : '[style] [lieu] avec [caractéristique]'.",
        ].join('\n');

    const res = await callGatewayChat({
      litellmKey: this.options.litellmKey,
      metadata: {
        looko_user_id: this.options.userId,
        feature: 'describe_character',
        target_kind: input.kind ?? 'character',
      },
      request: {
        model: MODEL,
        temperature: 0.2,
        messages: [
          { role: 'system', content: systemInstruction },
          {
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url: dataUrl } },
              {
                type: 'text',
                text: `Describe this ${input.kind ?? 'character'} for a video AI.`,
              },
            ],
          },
        ],
        json_schema: {
          name: 'DescribeCharacterOutput',
          strict: true,
          schema: {
            type: 'object',
            additionalProperties: false,
            required: ['descriptor'],
            properties: { descriptor: { type: 'string' } },
          },
        },
      },
    });

    const text = res.choices[0]?.message?.content ?? '';
    const parsed = JSON.parse(text) as DescribeCharacterOutput;
    if (!parsed.descriptor) throw new Error('Description manquante (gateway).');
    return {
      result: { descriptor: parsed.descriptor.replace(/^the\s+/i, '').trim() },
      tokensInput: res.usage?.prompt_tokens ?? 0,
      tokensOutput: res.usage?.completion_tokens ?? 0,
    };
  }
}

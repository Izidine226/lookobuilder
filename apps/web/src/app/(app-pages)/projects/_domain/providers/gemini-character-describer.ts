/**
 * Gemini-backed CharacterVisualDescriber.
 * Uses Gemini 1.5 Flash to generate a short, precise physical description
 * of a person or location from an image.
 */

import 'server-only';
import { GoogleGenAI, Type } from '@google/genai';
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

/**
 * Optional injection: when a LiteLLM key is provided, the describer
 * routes via the gateway so spend hits `LiteLLM_SpendLogs` and gets
 * reconciled into our credit ledger by the cron sync.
 */
export type GeminiCharacterDescriberOptions = {
  litellmKey?: string | null;
  userId?: string | null;
  /** Catalog id of the character/location row being described. */
  targetId?: string | null;
  traceId?: string | null;
};

export class GeminiCharacterDescriber implements CharacterVisualDescriber {
  constructor(private readonly options: GeminiCharacterDescriberOptions = {}) {}

  async describe(input: DescribeCharacterInput): Promise<DescribeCharacterOutput> {
    const path = this.options.litellmKey && process.env.LITELLM_GATEWAY_URL ? 'gateway' : 'sdk';
    const logCtx = {
      source: 'provider' as const,
      provider: 'gemini',
      model: MODEL,
      user_id: this.options.userId ?? null,
      metadata: {
        target_kind: input.kind ?? 'character',
        target_id: this.options.targetId ?? null,
        path,
        trace_id: this.options.traceId ?? null,
      },
    };
    try {
      const { result, tokensInput, tokensOutput } = path === 'gateway'
        ? await timed(
            { ...logCtx, event: 'provider.describer.gateway' },
            () => this.describeViaGateway(input),
          )
        : await timed(
            { ...logCtx, event: 'provider.describer.sdk' },
            () => this.describeViaSdk(input),
          );
      if (this.options.userId) {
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
            path,
            trace_id: this.options.traceId ?? null,
          },
        });
      }
      return result;
    } catch (err) {
      if (this.options.userId) {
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
            path,
            trace_id: this.options.traceId ?? null,
          },
        });
      }
      throw err;
    }
  }

  private async describeViaSdk(input: DescribeCharacterInput): Promise<{
    result: DescribeCharacterOutput;
    tokensInput: number;
    tokensOutput: number;
  }> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY manquant.');
    }

    const inline = await toInlineData(input.imageUrl);
    if (!inline) {
      throw new Error('Image source illisible.');
    }

    const ai = new GoogleGenAI({ apiKey });

    const isChar = input.kind !== 'location';
    const systemInstruction = isChar
      ? [
          'Produis une phrase de 6 à 12 mots en français décrivant les traits physiques les plus saillants + la tenue de la personne sur l\'image.',
          'Concentre-toi UNIQUEMENT sur le visible : genre, couleur/style des cheveux, vêtements, accessoires distinctifs.',
          'Pas de nom, pas de personnalité, pas de contexte.',
          "Format : '[genre] avec [trait] et [tenue]'.",
          "Exemple : 'homme avec une barbe grise et un turban bleu'.",
        ].join('\n')
      : [
          'Produis une phrase de 6 à 12 mots en français décrivant l\'essence visuelle de ce lieu.',
          'Focus sur la lumière, l\'architecture et les objets principaux.',
          "Format : '[style] [lieu] avec [caractéristique]'.",
          "Exemple : 'cuisine moderne avec carrelage blanc et néons'.",
        ].join('\n');

    try {
      const response = await ai.models.generateContent({
        model: MODEL,
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: inline },
              { text: `Describe this ${input.kind ?? 'character'} for a video AI.` },
            ],
          },
        ],
        config: {
          systemInstruction,
          temperature: 0.2,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: ['descriptor'],
            properties: {
              descriptor: { type: Type.STRING },
            },
          },
        },
      });

      const text = response.text;
      if (!text) throw new Error('Réponse vide du modèle.');

      const parsed = JSON.parse(text) as DescribeCharacterOutput;
      if (!parsed.descriptor) throw new Error('Description manquante.');

      const usage = (response as { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number } }).usageMetadata;
      return {
        result: {
          descriptor: parsed.descriptor.replace(/^the\s+/i, '').trim(),
        },
        tokensInput: usage?.promptTokenCount ?? 0,
        tokensOutput: usage?.candidatesTokenCount ?? 0,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'erreur inconnue';
      throw new Error(`Gemini describer (${MODEL}) — ${msg}`);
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
      litellmKey: this.options.litellmKey as string,
      metadata: {
        looko_user_id: this.options.userId ?? null,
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

async function toInlineData(
  imageUrl: string,
): Promise<{ mimeType: string; data: string } | null> {
  if (!imageUrl) return null;
  if (imageUrl.startsWith('data:')) {
    const match = imageUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) return null;
    return { mimeType: match[1], data: match[2] };
  }
  if (!/^https?:\/\//i.test(imageUrl)) return null;
  try {
    const res = await fetch(imageUrl);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    const mimeType = res.headers.get('content-type') ?? 'image/png';
    return { mimeType, data: buf.toString('base64') };
  } catch {
    return null;
  }
}

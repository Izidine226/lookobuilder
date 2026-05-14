/**
 * Gemini-backed PromptEnhancer.
 *
 * Single-call vision + reasoning : we feed the source image inline, the
 * user's free-text prompt, the cast and the target frame side, and ask
 * Gemini 2.5 Pro to (a) read the blocking off the image and (b) merge it
 * with the user's intent into one explicit, position-aware prompt.
 *
 * One round-trip is intentional — splitting "analyse" from "enhance" into
 * two calls would double cost / latency for no quality gain : the model
 * already sees the image when it writes the rewrite.
 *
 * Server-only — fetches the source image and base64-encodes it before
 * shipping to Gemini.
 */

import 'server-only';

import { GoogleGenAI, Type } from '@google/genai';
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

/**
 * Optional injection: when a LiteLLM key is provided at construct
 * time, the enhancer routes the call through our gateway (so spend is
 * tracked in `credit_transactions` via the cron sync). Without a key,
 * it falls back to the direct Gemini SDK — useful for cron / admin
 * scripts that don't act on behalf of a user.
 */
export type GeminiPromptEnhancerOptions = {
  litellmKey?: string | null;
  /** Stored as request metadata for spend attribution. */
  userId?: string | null;
  /** Scope for the structured log row — lets the admin tail filter by scene. */
  sceneId?: string | null;
  /** Optional correlation id threaded by the calling action. */
  traceId?: string | null;
};

export class GeminiPromptEnhancer implements PromptEnhancer {
  readonly id = 'gemini-2-5-pro';
  readonly label = 'Gemini 2.5 Pro (vision)';

  constructor(private readonly options: GeminiPromptEnhancerOptions = {}) {}

  isConfigured(): boolean {
    return Boolean(process.env.GEMINI_API_KEY) || Boolean(this.options.litellmKey);
  }

  async enhance(input: EnhancePromptInput): Promise<EnhancePromptOutput> {
    const path = this.options.litellmKey && process.env.LITELLM_GATEWAY_URL ? 'gateway' : 'sdk';
    const logCtx = {
      source: 'provider' as const,
      provider: 'gemini',
      model: MODEL,
      user_id: this.options.userId ?? null,
      scene_id: this.options.sceneId ?? null,
      metadata: {
        frame: input.frame,
        prompt_chars: input.userPrompt.length,
        known_characters: input.knownCharacterNames.length,
        path,
        trace_id: this.options.traceId ?? null,
      },
    };
    try {
      const { result, tokensInput, tokensOutput } = path === 'gateway'
        ? await timed(
            { ...logCtx, event: 'provider.prompt_enhancer.gateway' },
            () => this.enhanceViaGateway(input),
          )
        : await timed(
            { ...logCtx, event: 'provider.prompt_enhancer.sdk' },
            () => this.enhanceViaSdk(input),
          );
      // Track usage in llm_usage table. For the gateway path, the
      // LiteLLM webhook also writes to credit_transactions — this is
      // the operational/observability complement (per-model stats).
      if (this.options.userId) {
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
            path,
            trace_id: this.options.traceId ?? null,
            feature: 'enhance_prompt',
          },
        });
      }
      return result;
    } catch (err) {
      if (this.options.userId) {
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
            path,
            trace_id: this.options.traceId ?? null,
            feature: 'enhance_prompt',
          },
        });
      }
      throw err;
    }
  }

  private async enhanceViaSdk(input: EnhancePromptInput): Promise<{
    result: EnhancePromptOutput;
    tokensInput: number;
    tokensOutput: number;
  }> {

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY manquant — amélioration impossible.');
    }

    const inline = await toInlineData(input.imageUrl);
    if (!inline) {
      throw new Error('Image source illisible — impossible de l\'analyser.');
    }

    const ai = new GoogleGenAI({ apiKey });

    const castClause = input.knownCharacterNames.length
      ? `Cast disponible (n'utilise QUE ces noms, en @mention) : ${input.knownCharacterNames
          .map((n) => `@${n}`)
          .join(', ')}.`
      : 'Aucun personnage nommé n\'est attaché au projet — décris les sujets génériquement ("l\'homme à gauche", "la femme au centre").';

    const frameClause =
      input.frame === 'start'
        ? 'Tu écris le prompt pour l\'IMAGE DE DÉPART de la scène — la posture / placement INITIAL des personnages, leur cadrage, l\'ambiance.'
        : 'Tu écris le prompt pour l\'IMAGE D\'ARRIVÉE de la scène — l\'image fournie est le DÉPART (ancrage de continuité). Décris ce que les personnages FONT À LA FIN : geste accompli, expression conclusive, position finale. Conserve les positions relatives sauf si l\'utilisateur demande un déplacement explicite.';

    const systemInstruction = [
      'Tu es directeur de la photo + script-supervisor. Tu analyses une image de référence et tu réécris le prompt utilisateur en prompt cinématographique structuré.',
      '',
      '=== Mission ===',
      '1) Lis le blocking de l\'image fournie : qui est où (gauche / centre / droite), qui est au premier plan / arrière-plan, posture, regard, cadrage (plan large / américain / rapproché / gros plan), lumière dominante, décor.',
      '2) Lis l\'intention de l\'utilisateur dans son prompt brut.',
      '3) Réécris un prompt en 4 axes EXPLICITES (caméra / sujets / décor / lumière) qui combine les deux : il doit ré-ancrer chaque personnage avec sa position et sa posture, puis intégrer le delta demandé par l\'utilisateur.',
      '',
      '=== Règles ===',
      `  • ${castClause}`,
      '  • Toujours en français (le prompt utilisateur est en français ; la traduction EN se fait en aval).',
      '  • Si le prompt utilisateur est vide, drafte un prompt complet depuis l\'image seule.',
      '  • Si le prompt utilisateur contradit ce que l\'image montre, l\'INTENTION DE L\'UTILISATEUR PRIME : tu adaptes le placement pour rendre l\'intention possible.',
      '  • Ne réinvente pas les personnages présents dans l\'image — ne rajoute pas de figurants. Si l\'utilisateur ajoute un personnage via @mention, intègre-le proprement.',
      '  • Une caméra = une direction. Si l\'intention initiale contient des contradictions géométriques (ex. « gros plan miroir » + « on voit la route » + « il regarde l\'arrière »), résous-les en choisissant une mise en scène réalisable et explique brièvement la résolution dans la section CAMÉRA.',
      `  • ${frameClause}`,
      '',
      '=== Format de sortie ===',
      'Le champ "enhancedPrompt" DOIT être structuré en 4 sections étiquetées, exactement dans cet ordre et avec ces intitulés majuscules suivis d\'un deux-points :',
      '',
      'CAMÉRA : <position de la caméra + ce qu\'elle regarde + cadrage (gros plan / plan moyen / plan large) + mouvement éventuel>',
      'SUJETS : <qui est dans le cadre, avec @mentions, leur position (gauche / centre / droite), leur pose, leur regard, ce qu\'ils font ; s\'il n\'y a personne, indique « aucun sujet humain visible »>',
      'DÉCOR : <ce qu\'on voit autour, éléments à préserver depuis la source, ambiance du lieu>',
      'LUMIÈRE : <style d\'éclairage, intensité, couleur dominante, ambiance>',
      '',
      'Chaque section tient sur 1 à 3 phrases. Pas de paragraphes littéraires. Fragments descriptifs autorisés. Pas de ligne vide entre les sections.',
      '',
      '=== Sortie JSON ===',
      'Retourne un JSON avec :',
      '  - "enhancedPrompt" (string) : le prompt réécrit au format en 4 sections décrit ci-dessus.',
      '  - "blocking" (object) : ce que tu as VU dans l\'image — pour debug.',
      '    - "characters" : tableau {name, position ("gauche"|"centre"|"droite"), depth ("premier plan"|"arrière-plan"|"plan moyen"), pose (court)}',
      '    - "framing" (string) : type de plan',
      '    - "lighting" (string) : court',
    ].join('\n');

    const userParts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    > = [
      { inlineData: inline },
      {
        text: [
          'Image ci-dessus : référence visuelle à analyser.',
          '',
          'Prompt utilisateur (à améliorer) :',
          input.userPrompt.trim() || '(vide — drafte depuis zéro)',
        ].join('\n'),
      },
    ];

    let response;
    try {
      response = await ai.models.generateContent({
        model: MODEL,
        contents: [{ role: 'user', parts: userParts }],
        config: {
          systemInstruction,
          temperature: 0.4,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: ['enhancedPrompt'],
            properties: {
              enhancedPrompt: { type: Type.STRING },
              blocking: {
                type: Type.OBJECT,
                properties: {
                  characters: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        name: { type: Type.STRING },
                        position: { type: Type.STRING },
                        depth: { type: Type.STRING },
                        pose: { type: Type.STRING },
                      },
                      required: ['name', 'position', 'depth', 'pose'],
                    },
                  },
                  framing: { type: Type.STRING },
                  lighting: { type: Type.STRING },
                },
              },
            },
          },
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'erreur inconnue';
      throw new Error(`Gemini prompt-enhancer (${MODEL}) — ${msg}`);
    }

    const text = response.text;
    if (!text) throw new Error('Réponse vide du modèle.');

    let parsed: EnhancePromptOutput;
    try {
      parsed = JSON.parse(text) as EnhancePromptOutput;
    } catch {
      throw new Error('Réponse non-JSON du modèle.');
    }

    if (!parsed.enhancedPrompt?.trim()) {
      throw new Error('Le modèle n\'a pas retourné de prompt amélioré.');
    }

    const usage = (response as { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number } }).usageMetadata;
    return {
      result: parsed,
      tokensInput: usage?.promptTokenCount ?? 0,
      tokensOutput: usage?.candidatesTokenCount ?? 0,
    };
  }

  /**
   * Same prompt + schema as the SDK path, expressed as OpenAI-compat
   * messages. Routed through our LiteLLM gateway so spend lands in the
   * `LiteLLM_SpendLogs` table and gets reconciled into our ledger.
   */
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
      litellmKey: this.options.litellmKey as string,
      metadata: {
        looko_user_id: this.options.userId ?? null,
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

/**
 * Reused by both the SDK path (above, inline) and the gateway path
 * (`enhanceViaGateway`). Pulled out so the system prompt stays in one
 * place.
 */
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

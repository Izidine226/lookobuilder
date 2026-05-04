/**
 * Gemini-backed CharacterVisualDescriber.
 * Uses Gemini 1.5 Flash to generate a short, precise physical description
 * of a person or location from an image.
 */

import 'server-only';
import { GoogleGenAI, Type } from '@google/genai';
import type {
  CharacterVisualDescriber,
  DescribeCharacterInput,
  DescribeCharacterOutput,
} from '../character-visual-describer';

const MODEL = 'gemini-2.5-flash';

export class GeminiCharacterDescriber implements CharacterVisualDescriber {
  async describe(input: DescribeCharacterInput): Promise<DescribeCharacterOutput> {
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

      return {
        // Clean up: ensure it doesn't start with "the" if we want to prepend it later,
        // but the prompt asked for "the ...", so we keep it or strip it.
        // Let's strip the leading "the " to be more flexible in building sentences.
        descriptor: parsed.descriptor.replace(/^the\s+/i, '').trim(),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'erreur inconnue';
      throw new Error(`Gemini describer (${MODEL}) — ${msg}`);
    }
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

'use server';

import { authActionClient } from '@/lib/safe-action';
import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';

/**
 * Server-side story → scenes decomposer.
 *
 * Uses Gemini in JSON mode with a strict responseSchema so the client can
 * trust the shape. Keeps the same model family and conventions as the
 * existing script / shot generators for coherence.
 */

const MODEL = 'gemini-2.5-flash';

const inputSchema = z.object({
  title: z.string().min(1),
  story: z.string().min(20),
});

export const decomposeStoryAction = authActionClient
  .schema(inputSchema)
  .action(async ({ parsedInput }) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error(
        'GEMINI_API_KEY manquant dans .env.local — impossible de décomposer.',
      );
    }

    const ai = new GoogleGenAI({ apiKey });

    const systemInstruction = buildSystemInstruction();
    const userMessage = [
      `Titre du projet : ${parsedInput.title}`,
      '',
      'Histoire :',
      parsedInput.story,
    ].join('\n');

    try {
      const response = await ai.models.generateContent({
        model: MODEL,
        contents: [{ role: 'user', parts: [{ text: userMessage }] }],
        config: {
          systemInstruction,
          temperature: 0.5,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              scenes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    script: { type: Type.STRING },
                    characterNames: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    locationNames: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                  },
                  required: ['title', 'script', 'characterNames', 'locationNames'],
                },
              },
              characters: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    description: { type: Type.STRING },
                  },
                  required: ['name', 'description'],
                },
              },
              locations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    description: { type: Type.STRING },
                  },
                  required: ['name', 'description'],
                },
              },
            },
            required: ['scenes', 'characters', 'locations'],
          },
        },
      });

      const text = response.text;
      if (!text) throw new Error('Réponse vide du modèle.');
      const parsed = JSON.parse(text) as RawDecomposition;

      return {
        scenes: parsed.scenes ?? [],
        suggestedCharacters: parsed.characters ?? [],
        suggestedLocations: parsed.locations ?? [],
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur inconnue';
      throw new Error(`Décomposition de l'histoire échouée : ${msg}`);
    }
  });

interface RawDecomposition {
  scenes: Array<{
    title: string;
    script: string;
    characterNames: string[];
    locationNames: string[];
  }>;
  characters: Array<{ name: string; description: string }>;
  locations: Array<{ name: string; description: string }>;
}

function buildSystemInstruction(): string {
  return [
    'Tu es script-doctor pour des mini-séries TikTok verticales (9:16).',
    'Tu reçois une histoire courte écrite par l\'utilisateur et tu la décomposes en SCÈNES.',
    '',
    'Règles :',
    '  - Découpe l\'histoire en 2 à 6 scènes maximum, dans l\'ordre chronologique.',
    '  - Chaque scène = une unité de lieu + temps + intention.',
    '  - "title" : titre court de la scène (3-6 mots).',
    '  - "script" : le script de la scène en 5 à 12 lignes, en français, avec des dialogues préfixés par le nom du personnage ("Marie — Tu es là ?").',
    '  - "characterNames" : noms des personnages PRÉSENTS dans cette scène (extraits tels quels de l\'histoire — "Marie", "Paul", "le livreur", etc.).',
    '  - "locationNames" : noms des lieux où se passe la scène ("Café du coin", "Appartement de Marie", "Rue Victor Hugo").',
    '',
    'En parallèle, extrais la liste UNIQUE des personnages et lieux de toute l\'histoire :',
    '  - "characters" : un objet { name, description } par personnage, description = 1 phrase visuelle (âge, look, attitude).',
    '  - "locations" : un objet { name, description } par lieu, description = 1 phrase d\'ambiance.',
    '',
    'Réponds UNIQUEMENT avec l\'objet JSON demandé, aucun texte autour.',
  ].join('\n');
}

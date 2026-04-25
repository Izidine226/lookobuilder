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

const sceneCount = z.number().int().min(1).max(10).optional();

const inputSchema = z.object({
  title: z.string().min(1),
  story: z.string().min(20),
  targetSceneCount: sceneCount,
});

const extendInputSchema = z.object({
  title: z.string().min(1),
  previousStory: z.string().default(''),
  continuation: z.string().min(20),
  existingScenes: z.array(
    z.object({
      title: z.string(),
      script: z.string(),
      order: z.number().int(),
    }),
  ),
  existingCharacters: z.array(
    z.object({ name: z.string(), description: z.string().default('') }),
  ),
  existingLocations: z.array(
    z.object({ name: z.string(), description: z.string().default('') }),
  ),
  targetSceneCount: sceneCount,
  projectId: z.string().uuid().optional(),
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

    const systemInstruction = buildSystemInstruction(parsedInput.targetSceneCount);
    const userMessage = [
      `Titre du projet : ${parsedInput.title}`,
      '',
      'Histoire :',
      parsedInput.story,
    ].join('\n');

    return runDecomposition(ai, systemInstruction, userMessage);
  });

// ---------------------------------------------------------------------------
// Extend an existing story — adds new scenes at the end, keeping continuity.
// ---------------------------------------------------------------------------

export const extendStoryAction = authActionClient
  .schema(extendInputSchema)
  .action(async ({ parsedInput }) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error(
        'GEMINI_API_KEY manquant dans .env.local — impossible de continuer.',
      );
    }
    const ai = new GoogleGenAI({ apiKey });

    const systemInstruction = buildExtendSystemInstruction(parsedInput);
    const userMessage = [
      `Titre du projet : ${parsedInput.title}`,
      '',
      'Suite de l\'histoire à intégrer :',
      parsedInput.continuation,
    ].join('\n');

    return runDecomposition(ai, systemInstruction, userMessage);
  });

// ---------------------------------------------------------------------------
// Shared LLM call + JSON schema
// ---------------------------------------------------------------------------

async function runDecomposition(
  ai: GoogleGenAI,
  systemInstruction: string,
  userMessage: string,
) {
  try {
    const response = await ai.models.generateContent({
      model: MODEL,
      contents: [{ role: 'user', parts: [{ text: userMessage }] }],
      config: {
        systemInstruction,
        temperature: 0.5,
        responseMimeType: 'application/json',
        responseSchema: DECOMPOSITION_SCHEMA,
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
    throw new Error(`Décomposition échouée : ${msg}`);
  }
}

const DECOMPOSITION_SCHEMA = {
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
} as const;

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

function buildExtendSystemInstruction(
  input: z.infer<typeof extendInputSchema>,
): string {
  const previousScenes = input.existingScenes
    .sort((a, b) => a.order - b.order)
    .map(
      (s) =>
        `  Scène ${s.order} — ${s.title}\n  ${s.script.replace(/\n/g, ' ')}`,
    )
    .join('\n\n');

  const characters = input.existingCharacters
    .map((c) => `  • ${c.name}${c.description ? ` — ${c.description}` : ''}`)
    .join('\n');

  const locations = input.existingLocations
    .map((l) => `  • ${l.name}${l.description ? ` — ${l.description}` : ''}`)
    .join('\n');

  return [
    'Tu es script-doctor pour des mini-séries TikTok verticales (9:16).',
    'Le projet existe déjà. Ta mission : continuer l\'histoire en ajoutant de NOUVELLES scènes après celles qui existent, en gardant le fil narratif.',
    '',
    'Scènes existantes (NE LES RÉ-ÉCRIS PAS) :',
    previousScenes || '  (aucune)',
    '',
    'Personnages déjà connus (réutilise leur nom EXACT) :',
    characters || '  (aucun)',
    '',
    'Lieux déjà connus (réutilise leur nom EXACT) :',
    locations || '  (aucun)',
    input.previousStory.trim()
      ? `\nHistoire originale (contexte) :\n${input.previousStory.trim()}\n`
      : '',
    '',
    'Règles strictes :',
    input.targetSceneCount
      ? `  - Le tableau "scenes" contient EXACTEMENT ${input.targetSceneCount} nouvelle(s) scène(s) à ajouter à la suite.`
      : '  - Le tableau "scenes" contient UNIQUEMENT les nouvelles scènes à ajouter à la suite (1 à 5 max).',
    '  - Numérotation : ces scènes seront ajoutées après la dernière scène existante, ne te soucie pas de l\'index.',
    '  - Réutilise les noms exacts des personnages et lieux ci-dessus dès qu\'ils apparaissent.',
    '  - "characters" / "locations" : N\'inclus QUE les NOUVEAUX personnages ou lieux qui n\'existent pas déjà ci-dessus. Tableau vide si rien de neuf.',
    '  - Format des scènes : titre court (3-6 mots), script 5-12 lignes en français, dialogues "Nom — réplique".',
    '',
    'Réponds UNIQUEMENT avec l\'objet JSON, aucun texte autour.',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildSystemInstruction(targetSceneCount?: number): string {
  const sceneRule = targetSceneCount
    ? `  - Découpe l'histoire en EXACTEMENT ${targetSceneCount} scène(s), dans l'ordre chronologique.`
    : '  - Découpe l\'histoire en 2 à 6 scènes maximum, dans l\'ordre chronologique.';
  return [
    'Tu es script-doctor pour des mini-séries TikTok verticales (9:16).',
    'Tu reçois une histoire courte écrite par l\'utilisateur et tu la décomposes en SCÈNES.',
    '',
    'Règles :',
    sceneRule,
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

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
  generateDialogues: z.boolean().default(true),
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
  generateDialogues: z.boolean().default(true),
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

    const systemInstruction = buildSystemInstruction(
      parsedInput.targetSceneCount,
      parsedInput.generateDialogues,
    );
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

    const systemInstruction = buildExtendSystemInstruction(
      parsedInput,
      parsedInput.generateDialogues,
    );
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
        temperature: 0.2,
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
          /** Always produced. Visual block — what the camera sees. */
          action: { type: Type.STRING },
          /**
           * Filled in auto-mode (generateDialogues=true). Empty string when
           * the user is in expert mode and will write the lines themselves.
           */
          dialogue: { type: Type.STRING },
          /** Legacy combined blob (action + dialogue) for backward compat. */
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
        required: ['title', 'action', 'dialogue', 'script', 'characterNames', 'locationNames'],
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
    action: string;
    dialogue: string;
    script: string;
    characterNames: string[];
    locationNames: string[];
  }>;
  characters: Array<{ name: string; description: string }>;
  locations: Array<{ name: string; description: string }>;
}

function buildExtendSystemInstruction(
  input: z.infer<typeof extendInputSchema>,
  generateDialogues: boolean,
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
    'Le projet existe déjà. Ta mission : continuer l\'histoire en ajoutant de NOUVELLES scènes après celles qui existent.',
    '',
    '=== RÈGLE DE FIDÉLITÉ (la plus importante) ===',
    'Tu dois rester STRICTEMENT FIDÈLE à la suite de l\'histoire fournie par l\'utilisateur.',
    '  - N\'invente PAS d\'événements, de personnages, de lieux ou de dialogues absents de cette suite.',
    '  - Tes scènes doivent UNIQUEMENT mettre en images ce que la suite décrit. Aucune extrapolation.',
    '  - Si la suite est courte ou vague, génère MOINS de scènes plutôt que d\'en remplir avec des inventions.',
    '  - Les dialogues : reprends ceux écrits par l\'utilisateur. N\'en invente pas pour combler.',
    '  - Si un détail visuel n\'est pas précisé, ne l\'invente pas — décris l\'action factuellement.',
    '',
    'Scènes existantes (contexte uniquement, NE LES RÉ-ÉCRIS PAS) :',
    previousScenes || '  (aucune)',
    '',
    'Personnages déjà connus (réutilise leur nom EXACT s\'ils apparaissent dans la suite) :',
    characters || '  (aucun)',
    '',
    'Lieux déjà connus (réutilise leur nom EXACT) :',
    locations || '  (aucun)',
    input.previousStory.trim()
      ? `\nHistoire originale (contexte uniquement) :\n${input.previousStory.trim()}\n`
      : '',
    '',
    '=== Règles de format ===',
    input.targetSceneCount
      ? `  - Le tableau "scenes" contient EXACTEMENT ${input.targetSceneCount} nouvelle(s) scène(s) à ajouter à la suite (sauf si la suite ne fournit pas assez de matière — dans ce cas, génère moins).`
      : '  - Le tableau "scenes" contient UNIQUEMENT les nouvelles scènes correspondant à la suite (1 à 5 max).',
    '  - Réutilise les noms EXACTS des personnages et lieux ci-dessus dès qu\'ils apparaissent dans la suite.',
    '  - "characters" / "locations" : N\'inclus QUE les NOUVEAUX personnages ou lieux qui apparaissent dans la SUITE et qui ne sont pas déjà connus. Tableau vide si rien de neuf.',
    '  - "title" : court (3-6 mots).',
    '  - "action" : ce qui se passe visuellement (2-5 lignes), sans dialogue.',
    generateDialogues
      ? '  - "dialogue" : répliques au format "Nom — réplique" une par ligne. Si la suite contient des dialogues, reprends-les ; sinon écris des répliques courtes plausibles cohérentes avec l\'action.'
      : '  - "dialogue" : CHAÎNE VIDE (""). L\'utilisateur écrira les dialogues lui-même.',
    '  - "script" : action + (dialogue éventuel) concaténés.',
    '',
    'Réponds UNIQUEMENT avec l\'objet JSON, aucun texte autour.',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildSystemInstruction(
  targetSceneCount: number | undefined,
  generateDialogues: boolean,
): string {
  const sceneRule = targetSceneCount
    ? `  - Découpe l'histoire en EXACTEMENT ${targetSceneCount} scène(s), dans l'ordre chronologique.`
    : '  - Découpe l\'histoire en 2 à 6 scènes maximum, dans l\'ordre chronologique.';
  return [
    'Tu es script-doctor pour des mini-séries TikTok verticales (9:16).',
    'Tu reçois une histoire courte écrite par l\'utilisateur et tu la décomposes en SCÈNES.',
    '',
    '=== RÈGLE DE FIDÉLITÉ (la plus importante) ===',
    'Tu dois rester STRICTEMENT FIDÈLE au texte fourni par l\'utilisateur.',
    '  - N\'invente PAS de personnages, de lieux ou d\'événements absents du texte.',
    '  - Si un détail n\'est pas dans le texte, ne le rajoute pas.',
    '  - Tes scènes reformulent UNIQUEMENT ce qui est dans l\'histoire. Aucune extrapolation narrative.',
    '',
    '=== Règles de format ===',
    sceneRule,
    '  - Chaque scène = une unité de lieu + temps + intention présente dans le texte.',
    '  - "title" : titre court (3-6 mots), descriptif et factuel.',
    '  - "action" : ce qui se passe visuellement à l\'écran — placement, mouvement, regards, actions physiques. 2 à 5 lignes en français, sans dialogue.',
    generateDialogues
      ? '  - "dialogue" : les répliques de la scène, format "Nom — réplique" une par ligne. Reprends les répliques de l\'histoire si présentes ; sinon, écris des répliques courtes et plausibles cohérentes avec l\'action et les personnages. Maximum 6 répliques par scène.'
      : '  - "dialogue" : laisse une CHAÎNE VIDE (""). L\'utilisateur écrira lui-même les dialogues.',
    '  - "script" : reprends action + (dialogue s\'il existe) en un seul bloc — utile pour la rétrocompatibilité.',
    '  - "characterNames" : noms des personnages PRÉSENTS dans cette scène, extraits TELS QUELS du texte.',
    '  - "locationNames" : noms des lieux mentionnés dans le texte pour cette scène.',
    '',
    'Catalogue à extraire du texte :',
    '  - "characters" : { name, description } par personnage du texte. Description = ce que dit le texte ; si rien, "non précisé".',
    '  - "locations" : { name, description } par lieu du texte. Description = ce que dit le texte ; si rien, "non précisé".',
    '',
    'Réponds UNIQUEMENT avec l\'objet JSON demandé, aucun texte autour.',
  ].join('\n');
}

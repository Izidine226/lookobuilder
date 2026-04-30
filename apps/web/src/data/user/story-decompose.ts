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

const sceneDraftSchema = z.object({
  title: z.string(),
  action: z.string().default(''),
  dialogue: z.string().default(''),
  script: z.string().default(''),
  characterNames: z.array(z.string()).default([]),
  locationNames: z.array(z.string()).default([]),
  openingBeatSeconds: z.number().min(0).max(3).default(0),
  closingBeatSeconds: z.number().min(0).max(3).default(0.5),
});

const refineSceneSchema = z.object({
  title: z.string().min(1),
  story: z.string().min(1),
  scenes: z.array(sceneDraftSchema).min(1),
  sceneIndex: z.number().int().min(0),
  feedback: z.string().min(1).max(2000),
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
// Refine a single scene with user feedback (pre-persistence iteration).
// ---------------------------------------------------------------------------

export const refineSceneAction = authActionClient
  .schema(refineSceneSchema)
  .action(async ({ parsedInput }) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('GEMINI_API_KEY manquant.');

    if (parsedInput.sceneIndex >= parsedInput.scenes.length) {
      throw new Error('sceneIndex hors-bornes.');
    }

    const ai = new GoogleGenAI({ apiKey });
    const systemInstruction = buildRefineSceneInstruction(
      parsedInput.scenes,
      parsedInput.sceneIndex,
      parsedInput.story,
      parsedInput.generateDialogues,
    );
    const target = parsedInput.scenes[parsedInput.sceneIndex];
    const userMessage = [
      `Titre du projet : ${parsedInput.title}`,
      '',
      `Scène à réécrire (n°${parsedInput.sceneIndex + 1}) — actuelle :`,
      `Titre : ${target.title}`,
      `Action : ${target.action || target.script}`,
      target.dialogue ? `Dialogue :\n${target.dialogue}` : '',
      '',
      'Remarques de l\'utilisateur :',
      parsedInput.feedback,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const response = await ai.models.generateContent({
        model: MODEL,
        contents: [{ role: 'user', parts: [{ text: userMessage }] }],
        config: {
          systemInstruction,
          temperature: 0.4,
          responseMimeType: 'application/json',
          responseSchema: SINGLE_SCENE_SCHEMA,
        },
      });
      const text = response.text;
      if (!text) throw new Error('Réponse vide du modèle.');
      const parsed = JSON.parse(text) as RawScene;
      return {
        title: parsed.title,
        action: parsed.action,
        dialogue: parsed.dialogue ?? '',
        script: parsed.script ?? `${parsed.action}${parsed.dialogue ? `\n\n${parsed.dialogue}` : ''}`,
        characterNames: parsed.characterNames ?? [],
        locationNames: parsed.locationNames ?? [],
        openingBeatSeconds: clampBeatLLM(parsed.openingBeatSeconds),
        closingBeatSeconds: clampBeatLLM(parsed.closingBeatSeconds ?? 0.5),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur inconnue';
      throw new Error(`Itération échouée : ${msg}`);
    }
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
      scenes: (parsed.scenes ?? []).map((s) => ({
        ...s,
        openingBeatSeconds: clampBeatLLM(s.openingBeatSeconds),
        closingBeatSeconds: clampBeatLLM(
          s.closingBeatSeconds ?? 0.5,
        ),
      })),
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
          openingBeatSeconds: { type: Type.NUMBER },
          closingBeatSeconds: { type: Type.NUMBER },
        },
        required: ['title', 'action', 'dialogue', 'script', 'characterNames', 'locationNames', 'openingBeatSeconds', 'closingBeatSeconds'],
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

interface RawScene {
  title: string;
  action: string;
  dialogue: string;
  script: string;
  characterNames: string[];
  locationNames: string[];
  openingBeatSeconds?: number;
  closingBeatSeconds?: number;
}

function clampBeatLLM(value: number | null | undefined): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(Math.min(n, 2) * 10) / 10;
}

interface RawDecomposition {
  scenes: RawScene[];
  characters: Array<{ name: string; description: string }>;
  locations: Array<{ name: string; description: string }>;
}

const SINGLE_SCENE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    action: { type: Type.STRING },
    dialogue: { type: Type.STRING },
    script: { type: Type.STRING },
    characterNames: { type: Type.ARRAY, items: { type: Type.STRING } },
    locationNames: { type: Type.ARRAY, items: { type: Type.STRING } },
    openingBeatSeconds: { type: Type.NUMBER },
    closingBeatSeconds: { type: Type.NUMBER },
  },
  required: [
    'title',
    'action',
    'dialogue',
    'script',
    'characterNames',
    'locationNames',
    'openingBeatSeconds',
    'closingBeatSeconds',
  ],
} as const;

function buildRefineSceneInstruction(
  scenes: Array<{ title: string; script: string; action: string; dialogue: string }>,
  index: number,
  story: string,
  generateDialogues: boolean,
): string {
  const context = scenes
    .map((s, i) => {
      const marker = i === index ? '>>> SCÈNE À RÉÉCRIRE <<<' : '';
      const body = s.action || s.script;
      return `  ${i + 1}. ${s.title}${marker ? ` ${marker}` : ''}\n     ${body.replace(/\n/g, ' ')}`;
    })
    .join('\n\n');

  return [
    'Tu es un scénariste expérimenté pour des mini-séries TikTok verticales (9:16).',
    'Tu maîtrises la logique narrative : cause/effet, motivation des personnages, enchaînement plausible, vraisemblance des lieux et des actions.',
    '',
    '=== Mission ===',
    `Tu dois RÉÉCRIRE UNIQUEMENT la scène n°${index + 1}, en tenant compte des remarques de l'utilisateur.`,
    'Ne renvoie QUE cette scène (pas la liste). Les autres scènes restent inchangées — utilise-les uniquement comme contexte de continuité.',
    '',
    '=== Règles de logique narrative (IMPORTANT) ===',
    '  - Chaque scène doit avoir une raison crédible : pourquoi le personnage est là, ce qui le pousse à agir, ce qui découle de la scène précédente.',
    '  - Vérifie la plausibilité du lieu : un visa se contrôle à l\'arrivée, on n\'achète pas un billet à la douane, etc. Si l\'utilisateur signale un non-sens géographique ou procédural, corrige-le.',
    '  - Respecte la chronologie : la scène réécrite doit s\'enchaîner naturellement avec la scène précédente et préparer la suivante.',
    '  - Garde les personnages cohérents : mêmes noms, motivations stables, pas de nouveau personnage parachuté.',
    '  - Si la remarque demande de couper ou rallonger, ajuste action + dialogue en conséquence.',
    '',
    '=== Contexte ===',
    'Histoire originale (source de vérité) :',
    story,
    '',
    'Scènes du projet (la cible est marquée) :',
    context,
    '',
    '=== Format ===',
    '  - "title" : court (3-6 mots), descriptif.',
    '  - "action" : ce qui se passe visuellement (2-5 lignes), sans dialogue.',
    generateDialogues
      ? '  - "dialogue" : "Nom — réplique" une par ligne, max 6 répliques. Cohérent avec la nouvelle action.'
      : '  - "dialogue" : CHAÎNE VIDE ("").',
    '  - "script" : action + dialogue concaténés.',
    '  - "characterNames" / "locationNames" : présents dans la scène réécrite.',
    '  - "openingBeatSeconds" / "closingBeatSeconds" : temps morts en seconds (0–2.0). closingBeatSeconds par DÉFAUT = 0.5. Augmente sur les fins lourdes ; openingBeatSeconds > 0 si la scène ouvre sur une réaction silencieuse.',
    '',
    'Réponds UNIQUEMENT avec l\'objet JSON de la scène réécrite, aucun texte autour.',
  ].join('\n');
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
    '  - "openingBeatSeconds" / "closingBeatSeconds" : temps morts en seconds (0–2.0, pas de 0.1). closingBeatSeconds par DÉFAUT = 0.5 pour éviter d\'enchaîner brutalement avec la scène suivante ; monte à 1.0–2.0 sur les fins fortes. openingBeatSeconds = 0 sauf si la scène commence sur une réaction silencieuse à N-1.',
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
    'Tu es scénariste pour des mini-séries TikTok verticales (9:16). Tu maîtrises la logique narrative : cause/effet, motivation des personnages, plausibilité des lieux et des procédures.',
    'Tu reçois une histoire courte écrite par l\'utilisateur et tu la décomposes en SCÈNES tournables.',
    '',
    '=== RÈGLE DE FIDÉLITÉ ===',
    'Reste fidèle aux ÉVÉNEMENTS, personnages et lieux du texte.',
    '  - N\'invente pas de personnages, lieux ou retournements absents du texte.',
    '  - Tes scènes reformulent ce qui est dans l\'histoire — sans rajouter d\'arc narratif.',
    '',
    '=== RÈGLE DE LOGIQUE (IMPORTANT) ===',
    'Si l\'histoire contient une incohérence procédurale, géographique ou causale évidente, tu dois la CORRIGER discrètement plutôt que de la copier littéralement.',
    '  - Exemple : si l\'utilisateur écrit "ils vont à l\'aéroport pour demander un visa", comprends qu\'à l\'aéroport on PASSE un contrôle de visa à l\'arrivée — décris la scène de contrôle, pas une demande au comptoir.',
    '  - Chaque scène doit avoir une motivation claire : pourquoi le personnage est là, ce qui découle de la scène précédente.',
    '  - Si un détail visuel/logistique n\'est pas précisé, comble par la version la plus plausible et concrète (sans inventer de nouveaux faits narratifs).',
    '  - Les transitions entre scènes doivent être lisibles : le spectateur comprend pourquoi on passe de l\'une à l\'autre.',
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
    '=== Rythme / temps morts entre scènes ===',
    'Tu décides aussi du PACING en attribuant deux beats de silence à chaque scène :',
    '  - "openingBeatSeconds" (0–2.0s, pas de 0.1) : silence AVANT la première réplique. Utilise une valeur > 0 quand la scène commence sur une réaction silencieuse à ce qui vient de se passer en N-1, ou sur un moment d\'observation. 0 si la scène ouvre direct sur une action ou un dialogue rapide.',
    '  - "closingBeatSeconds" (0–2.0s, pas de 0.1) : silence APRÈS la dernière réplique. PAR DÉFAUT mets 0.5 — sans ça, les scènes s\'enchaînent brutalement sans respiration. Augmente à 1.0–2.0 sur les fins lourdes (révélation, choix, regard appuyé, cliffhanger). Mets 0 SEULEMENT si tu veux explicitement un raccord sec sur la scène suivante.',
    'Ces deux champs sont traduits par le moteur vidéo en silences tenus dans la timeline — ils servent à éviter que les scènes vidéos s\'enchaînent sans temps mort.',
    '',
    'Catalogue à extraire du texte :',
    '  - "characters" : { name, description } par personnage du texte. Description = ce que dit le texte ; si rien, "non précisé".',
    '  - "locations" : { name, description } par lieu du texte. Description = ce que dit le texte ; si rien, "non précisé".',
    '',
    'Réponds UNIQUEMENT avec l\'objet JSON demandé, aucun texte autour.',
  ].join('\n');
}

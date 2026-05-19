'use server';

import { authActionClient } from '@/lib/safe-action';
import { generateJsonForUser } from '@/lib/credits/gateway-text';
import { z } from 'zod';

/**
 * Scene → shots decomposer.
 *
 * Calls Gemini with a JSON schema constraint so we get a strict array of shot
 * drafts back, ready to bulk-insert in the scene reducer. Character / prop
 * resolution is done here by matching the @references in the script against
 * the catalogs the caller provided — the UI only needs to pass both pieces.
 */

const DECOMPOSE_MODEL = 'gemini-2.5-flash';

const catalogEntrySchema = z.object({
  id: z.string(),
  name: z.string(),
});

const decomposeInputSchema = z.object({
  script: z.string().min(1),
  characters: z.array(catalogEntrySchema),
  locations: z.array(catalogEntrySchema),
  props: z.array(catalogEntrySchema),
  targetShotCount: z.number().int().min(1).max(10).optional(),
});

export const decomposeShotsAction = authActionClient
  .schema(decomposeInputSchema)
  .action(async ({ parsedInput, ctx }) => {
    const systemInstruction = buildSystemInstruction(parsedInput);
    const userMessage = parsedInput.script;

    let rawShots: LlmShot[];
    try {
      // Wrap the array in an object — OpenAI's `json_schema` response
      // format requires a top-level object (Gemini accepts both).
      const parsed = await generateJsonForUser<{ shots: LlmShot[] }>({
        userId: ctx.userId,
        feature: 'decompose_shots',
        request: {
          model: DECOMPOSE_MODEL,
          systemInstruction:
            systemInstruction +
            '\n\nFormat de sortie : objet JSON {"shots": [...]} où shots est le tableau de prises.',
          userMessage,
          temperature: 0.2,
          jsonSchema: {
            name: 'ShotDecomposition',
            schema: {
              type: 'object',
              additionalProperties: false,
              required: ['shots'],
              properties: {
                shots: {
                  type: 'array',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    required: [
                      'dialogue',
                      'characters',
                      'props',
                      'placement',
                      'action',
                      'interaction',
                      'cameraNote',
                    ],
                    properties: {
                      dialogue: { type: 'string' },
                      characters: { type: 'array', items: { type: 'string' } },
                      props: { type: 'array', items: { type: 'string' } },
                      placement: { type: 'string' },
                      action: { type: 'string' },
                      interaction: { type: 'string' },
                      cameraNote: { type: 'string' },
                    },
                  },
                },
              },
            },
          },
        },
      });
      rawShots = parsed.shots ?? [];
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur inconnue';
      throw new Error(`Décomposition échouée : ${msg}`);
    }

    // Resolve @mentions → actual IDs, drop unknown references silently.
    const charByMention = indexByMention(parsedInput.characters, 'Personnage');
    const propByMention = indexByMention(parsedInput.props, 'Objet');

    const drafts = rawShots.map((s) => ({
      dialogue: s.dialogue ?? '',
      characterIds: resolveMentions(s.characters ?? [], charByMention),
      propIds: resolveMentions(s.props ?? [], propByMention),
      direction: {
        placement: s.placement ?? '',
        action: s.action ?? '',
        interaction: s.interaction ?? '',
        cameraNote: s.cameraNote ?? '',
      },
    }));

    return { drafts };
  });

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface LlmShot {
  dialogue?: string;
  characters?: string[];
  props?: string[];
  placement?: string;
  action?: string;
  interaction?: string;
  cameraNote?: string;
}

/**
 * Build a lookup from any accepted mention form to the entity id.
 * Accepts:  "@Personnage 1", "Personnage 1", "@mc", the literal name, etc.
 */
function indexByMention(
  entries: Array<{ id: string; name: string }>,
  typePrefix: string,
): Map<string, string> {
  const map = new Map<string, string>();
  entries.forEach((e, i) => {
    const n = i + 1;
    const forms = [
      `@${typePrefix} ${n}`,
      `${typePrefix} ${n}`,
      `@${e.name}`,
      e.name,
      String(n),
    ];
    for (const form of forms) {
      map.set(form.toLowerCase().trim(), e.id);
    }
  });
  return map;
}

function resolveMentions(
  mentions: string[],
  lookup: Map<string, string>,
): string[] {
  const ids = new Set<string>();
  for (const m of mentions) {
    const hit = lookup.get(m.toLowerCase().trim());
    if (hit) ids.add(hit);
  }
  return Array.from(ids);
}

function buildSystemInstruction(
  input: z.infer<typeof decomposeInputSchema>,
): string {
  const charRoster = input.characters
    .map((c, i) => `  • @Personnage ${i + 1} = ${c.name}`)
    .join('\n');
  const propRoster = input.props
    .map((p, i) => `  • @Objet ${i + 1} = ${p.name}`)
    .join('\n');

  return [
    'Tu es assistant réalisateur. Tu reçois un script de scène et tu le décomposes en PRISES (shots) prêtes à être tournées.',
    '',
    '=== RÈGLE DE FIDÉLITÉ ===',
    'Tu dois rester STRICTEMENT FIDÈLE au script fourni par l\'utilisateur.',
    '  - N\'invente PAS d\'action, de dialogue, de personnage ou de prop absents du script.',
    '  - Chaque prise correspond à un moment du script — n\'ajoute pas de prises pour des moments non décrits.',
    '  - Si une description visuelle (placement, ambiance) n\'est pas dans le script, garde la note minimale et factuelle, ne brode pas.',
    '  - Les dialogues du JSON doivent reprendre les répliques du script, pas en générer de nouvelles.',
    '',
    'Personnages disponibles (à utiliser UNIQUEMENT s\'ils apparaissent dans le script) :',
    charRoster || '  (aucun)',
    input.props.length > 0 ? '\nObjets disponibles (idem) :\n' + propRoster : '',
    '',
    '=== Contraintes de format ===',
    input.targetShotCount
      ? `  - Découpe la scène en EXACTEMENT ${input.targetShotCount} prise(s), dans l'ordre chronologique du script (sauf si le script est trop court — dans ce cas génère moins).`
      : '  - Découpe la scène en 3 à 8 prises maximum, dans l\'ordre chronologique du script.',
    '  - Chaque prise = une unité visuelle (un cadre, un moment du script).',
    '  - "characters" de chaque prise : personnages PRÉSENTS dans ce cadre, ordonnés par importance visuelle — le premier devient <<<element_1>>>, le second <<<element_2>>>, etc.',
    '  - Utilise EXACTEMENT les mentions "@Personnage N" / "@Objet N" ci-dessus, jamais les noms réels.',
    '  - "dialogue" : la réplique du script. Si pas de dialogue à ce moment, courte description factuelle (1 phrase).',
    '  - "placement" / "action" / "interaction" / "cameraNote" : notes courtes en anglais (1 phrase max). Si non précisé dans le script, écris une note minimale neutre — n\'invente pas de détails.',
    '  - Réponds UNIQUEMENT avec le JSON demandé, aucun texte autour.',
  ]
    .filter(Boolean)
    .join('\n');
}

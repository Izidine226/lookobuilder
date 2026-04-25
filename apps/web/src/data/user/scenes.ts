'use server';

/**
 * Scene-level server actions for the Projects feature.
 *
 * - getSceneEditView : load one scene's editable fields + project context.
 * - updateSceneAction : save action + dialogue + title.
 * - enrichSceneAction : LLM rewrites action+dialogue under the project's style.
 * - sequenceSceneAction : LLM aligns each dialogue line with an action beat.
 * - updateProjectStyleAction : project-level style picker.
 */

import { authActionClient } from '@/lib/safe-action';
import { createSupabaseClient } from '@/supabase-clients/server';
import { GoogleGenAI, Type } from '@google/genai';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { stylePresetById } from '@/app/(app-pages)/projects/_domain/style-presets';

const MODEL = 'gemini-2.5-flash';

// ---------------------------------------------------------------------------
// Scene loader (used by /projects/[id]/scenes/[sceneId])
// ---------------------------------------------------------------------------

export interface SceneEditViewCharacter {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
}

export interface SceneEditView {
  projectId: string;
  projectStyle: string;
  episodeTitle: string;
  scene: {
    id: string;
    title: string;
    action: string;
    dialogue: string;
  };
  /** Project-level cast available for Omni element/image slot allocation. */
  characters: SceneEditViewCharacter[];
}

export async function getSceneEditView(
  sceneId: string,
): Promise<SceneEditView | null> {
  const supabase = await createSupabaseClient();
  const { data, error } = await supabase
    .from('scenes')
    // biome-ignore lint/suspicious/noExplicitAny: action/dialogue cols pending sync
    .select(
      `id, title, action, dialogue, series_id, episode_id,
       series:series(style),
       episode:episodes(title)` as any,
    )
    .eq('id', sceneId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  // biome-ignore lint/suspicious/noExplicitAny: untyped row
  const row = data as any;

  // Fetch the project's character catalog so the Omni compiler can
  // allocate <<<element_N>>> + <<<image_N>>> slots for each one mentioned.
  const { data: charsData } = await supabase
    .from('characters')
    // biome-ignore lint/suspicious/noExplicitAny: image_url not yet in narrow type
    .select('id, name, description, image_url' as any)
    .eq('series_id', row.series_id)
    .order('created_at', { ascending: true });

  // biome-ignore lint/suspicious/noExplicitAny: untyped row mapping
  const characters: SceneEditViewCharacter[] = ((charsData ?? []) as any[]).map(
    (c) => ({
      id: c.id,
      name: c.name,
      description: c.description ?? '',
      imageUrl: c.image_url ?? null,
    }),
  );

  return {
    projectId: row.series_id,
    projectStyle: row.series?.style ?? 'natural',
    episodeTitle: row.episode?.title ?? '',
    scene: {
      id: row.id,
      title: row.title ?? '',
      action: row.action ?? '',
      dialogue: row.dialogue ?? '',
    },
    characters,
  };
}

// ---------------------------------------------------------------------------
// Update scene
// ---------------------------------------------------------------------------

export const updateSceneAction = authActionClient
  .schema(
    z.object({
      id: z.string().uuid(),
      projectId: z.string().uuid(),
      title: z.string().min(1).max(200).optional(),
      action: z.string().optional(),
      dialogue: z.string().optional(),
    }),
  )
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    const patch: Record<string, string> = {};
    if (parsedInput.title !== undefined) patch.title = parsedInput.title;
    if (parsedInput.action !== undefined) patch.action = parsedInput.action;
    if (parsedInput.dialogue !== undefined) patch.dialogue = parsedInput.dialogue;
    const { error } = await supabase
      .from('scenes')
      // biome-ignore lint/suspicious/noExplicitAny: column types pending sync
      .update(patch as any)
      .eq('id', parsedInput.id);
    if (error) throw new Error(error.message);
    revalidatePath(`/projects/${parsedInput.projectId}`);
    revalidatePath(`/projects/${parsedInput.projectId}/scenes/${parsedInput.id}`);
    return { id: parsedInput.id };
  });

// ---------------------------------------------------------------------------
// Update project style
// ---------------------------------------------------------------------------

export const updateProjectStyleAction = authActionClient
  .schema(z.object({ projectId: z.string().uuid(), style: z.string() }))
  .action(async ({ parsedInput }) => {
    const supabase = await createSupabaseClient();
    const { error } = await supabase
      .from('series')
      // biome-ignore lint/suspicious/noExplicitAny: style column pending types
      .update({ style: parsedInput.style } as any)
      .eq('id', parsedInput.projectId);
    if (error) throw new Error(error.message);
    revalidatePath(`/projects/${parsedInput.projectId}`);
    return { id: parsedInput.projectId };
  });

// ---------------------------------------------------------------------------
// Enrich scene with style — rewrites action+dialogue keeping the substance.
// ---------------------------------------------------------------------------

export const enrichSceneAction = authActionClient
  .schema(
    z.object({
      sceneId: z.string().uuid(),
      action: z.string(),
      dialogue: z.string(),
      styleId: z.string(),
    }),
  )
  .action(async ({ parsedInput }) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('GEMINI_API_KEY manquant.');

    const style = stylePresetById(parsedInput.styleId);
    if (!style) throw new Error(`Style inconnu : ${parsedInput.styleId}`);

    const ai = new GoogleGenAI({ apiKey });

    const systemInstruction = [
      'Tu es script-doctor. Tu reçois l\'action et le dialogue d\'une scène et tu les RÉÉCRIS dans le style imposé.',
      '',
      '=== Règle de fidélité ===',
      'Tu dois préserver STRICTEMENT le contenu narratif fourni :',
      '  - Mêmes personnages présents.',
      '  - Mêmes événements (qui fait quoi, dans quel ordre).',
      '  - Mêmes répliques en termes de SENS — tu peux reformuler le ton, jamais inverser le propos.',
      '  - Si un détail n\'est pas fourni, ne l\'invente pas.',
      '',
      '=== Style à appliquer ===',
      style.prompt,
      '',
      'Retourne un objet JSON avec deux champs : "action" (le bloc d\'action réécrit) et "dialogue" (les répliques réécrites, format "Nom — réplique" une par ligne).',
    ].join('\n');

    const userMessage = [
      'Action actuelle :',
      parsedInput.action || '(vide)',
      '',
      'Dialogue actuel :',
      parsedInput.dialogue || '(vide)',
    ].join('\n');

    try {
      const response = await ai.models.generateContent({
        model: MODEL,
        contents: [{ role: 'user', parts: [{ text: userMessage }] }],
        config: {
          systemInstruction,
          temperature: 0.3,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              action: { type: Type.STRING },
              dialogue: { type: Type.STRING },
            },
            required: ['action', 'dialogue'],
          },
        },
      });
      const text = response.text;
      if (!text) throw new Error('Réponse vide.');
      const parsed = JSON.parse(text) as { action: string; dialogue: string };
      return parsed;
    } catch (err) {
      throw new Error(
        `Enrichissement échoué : ${err instanceof Error ? err.message : 'erreur'}`,
      );
    }
  });

// ---------------------------------------------------------------------------
// Sequence — aligns each dialogue line with an action beat (timeline).
// ---------------------------------------------------------------------------

export const sequenceSceneAction = authActionClient
  .schema(
    z.object({
      action: z.string(),
      dialogue: z.string(),
    }),
  )
  .action(async ({ parsedInput }) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('GEMINI_API_KEY manquant.');

    const ai = new GoogleGenAI({ apiKey });

    const systemInstruction = [
      'Tu reçois deux blocs : l\'action visuelle d\'une scène et son dialogue.',
      'Ta mission : produire une SÉQUENCE TEMPORELLE qui aligne chaque réplique avec ce qui se passe à l\'écran à ce moment-là.',
      '',
      '=== Règle de fidélité ===',
      'Tu dois UNIQUEMENT utiliser les éléments présents dans l\'action et le dialogue fournis.',
      '  - N\'invente pas de répliques absentes.',
      '  - N\'invente pas d\'actions absentes.',
      '  - Si une action n\'a pas de dialogue à un moment, mets dialogue: "" pour ce beat.',
      '  - Garde l\'ordre chronologique du dialogue.',
      '',
      'Retourne un tableau "beats", chaque beat = { action: "ce qui se passe à l\'écran à ce moment", dialogue: "réplique exacte ou vide" }.',
      'Vise 3 à 8 beats selon la richesse du contenu.',
    ].join('\n');

    const userMessage = [
      'Action :',
      parsedInput.action || '(vide)',
      '',
      'Dialogue :',
      parsedInput.dialogue || '(vide)',
    ].join('\n');

    try {
      const response = await ai.models.generateContent({
        model: MODEL,
        contents: [{ role: 'user', parts: [{ text: userMessage }] }],
        config: {
          systemInstruction,
          temperature: 0.2,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              beats: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    action: { type: Type.STRING },
                    dialogue: { type: Type.STRING },
                  },
                  required: ['action', 'dialogue'],
                },
              },
            },
            required: ['beats'],
          },
        },
      });
      const text = response.text;
      if (!text) throw new Error('Réponse vide.');
      const parsed = JSON.parse(text) as {
        beats: Array<{ action: string; dialogue: string }>;
      };
      return parsed;
    } catch (err) {
      throw new Error(
        `Séquencage échoué : ${err instanceof Error ? err.message : 'erreur'}`,
      );
    }
  });

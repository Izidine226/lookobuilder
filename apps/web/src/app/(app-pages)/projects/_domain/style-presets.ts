/**
 * Style presets — applied at project level and used by the scene enricher
 * to rewrite action/dialogue in a consistent visual register.
 *
 * Pure data. The `prompt` field is what's injected into the LLM system
 * instruction when "Enrichir au style" runs. Adding a style = one entry.
 */

export interface StylePreset {
  id: string;
  label: string;
  /** Short tagline shown in the picker. */
  tagline: string;
  /** Block injected into the LLM prompt. Keep it concrete and visual. */
  prompt: string;
}

export const stylePresets: StylePreset[] = [
  {
    id: 'natural',
    label: 'Naturel',
    tagline: 'Pas de style imposé.',
    prompt:
      'Aucun style particulier. Reste neutre et factuel, sans signature visuelle imposée.',
  },
  {
    id: 'vlog-tiktok',
    label: 'Vlog TikTok',
    tagline: 'Caméra à l\'épaule, jump cuts, parlé naturel.',
    prompt: [
      'Style vlog vertical TikTok :',
      '- Caméra à l\'épaule, légères imperfections, mouvement naturel.',
      '- Jump cuts fréquents pour garder le rythme rapide.',
      '- Lumière disponible (lumière du jour ou intérieurs réalistes).',
      '- Dialogues parlés directement caméra, ton conversationnel.',
      '- Plans serrés (visage / poitrine), peu de plans larges.',
    ].join('\n'),
  },
  {
    id: 'cinema-35mm',
    label: 'Cinéma 35mm',
    tagline: 'Anamorphique, lumière soignée, rythme posé.',
    prompt: [
      'Style cinéma 35mm :',
      '- Cadres composés, anamorphique 2.39:1 (mais on garde 9:16 pour TikTok via crop).',
      '- Profondeur de champ marquée, focus sélectif.',
      '- Lumière travaillée, contrastes doux, palette désaturée chaude.',
      '- Mouvements de caméra lents, dolly, panorama.',
      '- Dialogues feutrés, silences chargés.',
    ].join('\n'),
  },
  {
    id: 'documentary',
    label: 'Documentaire',
    tagline: 'Observationnel, lumière naturelle, sobre.',
    prompt: [
      'Style documentaire observationnel :',
      '- Caméra discrète, position d\'observateur, rarement frontale.',
      '- Lumière naturelle uniquement, aucun artifice.',
      '- Sons d\'ambiance audibles, dialogues spontanés.',
      '- Pas d\'effet, pas de musique imposée — la réalité brute.',
    ].join('\n'),
  },
  {
    id: 'drama',
    label: 'Drame intime',
    tagline: 'Gros plans, focus sur l\'émotion, palette désaturée.',
    prompt: [
      'Style drame intime :',
      '- Gros plans sur les visages, regards appuyés.',
      '- Lumière douce, source unique, ombres marquées.',
      '- Palette désaturée, bleus / gris / noirs profonds.',
      '- Dialogues à voix basse, tension dans les pauses.',
      '- Caméra fixe ou très lente.',
    ].join('\n'),
  },
  {
    id: 'comedy',
    label: 'Comédie absurde',
    tagline: 'Plans larges, deadpan, timing comique.',
    prompt: [
      'Style comédie absurde / awkward :',
      '- Plans larges symétriques, cadre statique style Wes Anderson.',
      '- Personnages immobiles avec micro-expressions.',
      '- Dialogues deadpan, silences gênés intentionnels.',
      '- Couleurs saturées, palettes contrastées par scène.',
    ].join('\n'),
  },
  {
    id: 'anime',
    label: 'Anime 2D',
    tagline: 'Animation japonaise, cel-shading, expressif.',
    prompt: [
      'Style animation 2D japonaise :',
      '- Rendu cel-shaded, lignes nettes, aplats de couleurs.',
      '- Expressions exagérées, effets cinétiques (lignes de vitesse, sweat drops).',
      '- Cadres dynamiques, plans inclinés sur les moments forts.',
      '- Dialogues théâtraux, ton manga.',
    ].join('\n'),
  },
  {
    id: 'found-footage',
    label: 'Found footage / VHS',
    tagline: 'Caméra trouvée, grain, time-code.',
    prompt: [
      'Style found footage / VHS :',
      '- Image dégradée, grain visible, légère distorsion.',
      '- Caméra portée par un personnage de la scène (POV).',
      '- Time-code en surimpression possible, glitchs occasionnels.',
      '- Dialogues étouffés, son de l\'enregistreur.',
    ].join('\n'),
  },
];

export const stylePresetById = (id: string): StylePreset | undefined =>
  stylePresets.find((s) => s.id === id);

export const DEFAULT_STYLE_ID = 'natural';

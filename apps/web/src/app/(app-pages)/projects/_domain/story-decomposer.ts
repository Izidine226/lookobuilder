/**
 * Story → scenes decomposer / extender.
 *
 * - decompose() : takes a long-form narrative and returns ordered scene drafts
 *   (initial creation flow).
 * - extend()    : continues an existing project. Receives the existing scenes
 *   + catalog as context, plus a new "suite" of narrative — returns ONLY the
 *   new scenes to append, plus any new characters / locations not already in
 *   the catalog. Scenes already written are never modified.
 *
 * DIP: the UI depends only on this interface. Gemini is one implementation.
 */
export interface StoryDecomposer {
  decompose(input: DecomposeStoryInput): Promise<StoryDecomposition>;
  extend(input: ExtendStoryInput): Promise<StoryDecomposition>;
}

export interface DecomposeStoryInput {
  title: string;
  story: string;
  /** Cible de nombre de scènes (1-10). Défaut côté serveur si absent. */
  targetSceneCount?: number;
}

/**
 * Inputs to extend an existing project.
 * existingScenes carries title + a short summary so the prompt has narrative
 * memory without paying for the full per-scene script every time.
 */
export interface ExtendStoryInput {
  title: string;
  /** What's already happened — passed verbatim to keep the arc consistent. */
  previousStory: string;
  /** The new chunk of story to continue from. */
  continuation: string;
  existingScenes: ExistingSceneContext[];
  existingCharacters: CatalogContext[];
  existingLocations: CatalogContext[];
  /** Cible de nombre de NOUVELLES scènes à ajouter (1-10). */
  targetSceneCount?: number;
  /** ID du projet où injecter directement les nouvelles scènes en DB. */
  projectId?: string;
}

export interface ExistingSceneContext {
  title: string;
  script: string;
  order: number;
}

export interface CatalogContext {
  name: string;
  description: string;
}

export interface StoryDecomposition {
  scenes: SceneDraft[];
  suggestedCharacters: CatalogSuggestion[];
  suggestedLocations: CatalogSuggestion[];
}

export interface SceneDraft {
  title: string;
  script: string;
  /** Names mentioned in this scene — matched against the project catalog. */
  characterNames: string[];
  locationNames: string[];
}

export interface CatalogSuggestion {
  name: string;
  description: string;
}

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
  refineScene(input: RefineSceneInput): Promise<SceneDraft>;
}

/**
 * Inputs to rewrite a single scene with AI guidance, before persistence.
 * The model receives the full story + every current scene as context, and
 * the user's feedback about *what's wrong with this specific scene*.
 * It returns ONE rewritten scene (same slot in the list).
 */
export interface RefineSceneInput {
  title: string;
  story: string;
  scenes: SceneDraft[];
  sceneIndex: number;
  feedback: string;
  generateDialogues?: boolean;
}

export interface DecomposeStoryInput {
  title: string;
  story: string;
  /** Cible de nombre de scènes (1-15). Défaut côté serveur si absent. */
  targetSceneCount?: number;
  /**
   * Auto-mode : l'IA génère aussi les dialogues. Expert-mode (false) :
   * seule l'action est produite, l'utilisateur écrira les dialogues.
   */
  generateDialogues?: boolean;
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
  /** Cible de nombre de NOUVELLES scènes à ajouter (1-15). */
  targetSceneCount?: number;
  /** ID du projet où injecter directement les nouvelles scènes en DB. */
  projectId?: string;
  /** Idem decomposeStoryInput. */
  generateDialogues?: boolean;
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
  /** What happens visually in this scene (auto-mode and expert-mode both). */
  action: string;
  /** Spoken lines, only filled when generateDialogues=true. */
  dialogue: string;
  /** Legacy combined blob, kept for migration / backward compat. */
  script: string;
  /** Names mentioned in this scene — matched against the project catalog. */
  characterNames: string[];
  locationNames: string[];
  /** Silent hold (s) reserved BEFORE the first spoken line. AI-generated
   *  based on narrative weight (heavy line at end of N-1 → opening beat
   *  here so the character can react before answering). 0–2.0s. */
  openingBeatSeconds: number;
  /** Silent hold (s) reserved AFTER the last spoken line. AI-generated;
   *  prevents brutal scene-to-scene chaining. Default 0.5s. 0–2.0s. */
  closingBeatSeconds: number;
}

export interface CatalogSuggestion {
  name: string;
  description: string;
}

/**
 * Story → scenes decomposer.
 *
 * Takes a long-form narrative and returns an ordered list of scene drafts.
 * Each draft carries the scene's own short script (ready for the per-scene
 * shot-decomposer downstream) and the suggested character/location names
 * that appear in the story — the caller creates the catalog entries.
 *
 * DIP: the UI depends only on this interface. Gemini is one implementation.
 */
export interface StoryDecomposer {
  decompose(input: DecomposeStoryInput): Promise<StoryDecomposition>;
}

export interface DecomposeStoryInput {
  title: string;
  story: string;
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

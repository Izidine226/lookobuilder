/**
 * Projects feature — pure domain types.
 * A project is a mini-series: a story that decomposes into scenes, with
 * per-project catalogs of characters, locations and props.
 */

export type Id = string;

export interface Project {
  id: Id;
  title: string;
  story: string;
  /** Style preset id applied to the whole project. */
  style: string;
  createdAt: string;
  updatedAt: string;
  episodeCount: number;
  sceneCount: number;
  characterCount: number;
  locationCount: number;
}

export interface ProjectEpisode {
  id: Id;
  title: string;
  recap: string;
  order: number;
  scenes: ProjectScene[];
}

export interface ProjectScene {
  id: Id;
  episodeId: Id;
  title: string;
  /** Legacy narrative blob — source for action/dialogue at backfill time. */
  script: string;
  /** What happens visually (preset prompts + free text). */
  action: string;
  /** Spoken lines, one per line, "Name — line". */
  dialogue: string;
  order: number;
  shotCount: number;
}

export interface ProjectCharacter {
  id: Id;
  name: string;
  description: string;
  imageUrl: string | null;
  visualDescriptor: string | null;
}

export interface ProjectLocation {
  id: Id;
  name: string;
  description: string;
  imageUrl: string | null;
  visualDescriptor: string | null;
}

export interface ProjectDetail {
  project: Project;
  episodes: ProjectEpisode[];
  characters: ProjectCharacter[];
  locations: ProjectLocation[];
  /** All generated clips for this project (newest first). */
  videoCatalog: ProjectVideoCatalogEntry[];
}

/** Clip row for the project hub “catalog” tab. */
export interface ProjectVideoCatalogEntry {
  id: Id;
  sceneId: Id;
  sceneTitle: string;
  videoUrl: string;
  provider: string | null;
  durationSeconds: number | null;
  createdAt: string;
}

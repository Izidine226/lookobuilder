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
  createdAt: string;
  updatedAt: string;
  sceneCount: number;
  characterCount: number;
  locationCount: number;
}

export interface ProjectScene {
  id: Id;
  title: string;
  script: string;
  order: number;
  shotCount: number;
}

export interface ProjectCharacter {
  id: Id;
  name: string;
  description: string;
  imageUrl: string | null;
}

export interface ProjectLocation {
  id: Id;
  name: string;
  description: string;
  imageUrl: string | null;
}

export interface ProjectDetail {
  project: Project;
  scenes: ProjectScene[];
  characters: ProjectCharacter[];
  locations: ProjectLocation[];
}

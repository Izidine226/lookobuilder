'use client';

import React, { createContext, useContext } from 'react';
import type {
  SceneEditViewCharacter,
  SceneEditViewLocation,
  EpisodeSceneRef,
} from '@/data/user/scenes';

export interface ProjectAssets {
  characters: SceneEditViewCharacter[];
  locations: SceneEditViewLocation[];
  scenesByEpisode: Record<string, EpisodeSceneRef[]>;
}

const ProjectContext = createContext<ProjectAssets | null>(null);

export function ProjectContextProvider({
  assets,
  children,
}: {
  assets: ProjectAssets;
  children: React.ReactNode;
}) {
  return (
    <ProjectContext.Provider value={assets}>
      {children}
    </ProjectContext.Provider>
  );
}

export function useProjectAssets() {
  const ctx = useContext(ProjectContext);
  if (!ctx) {
    throw new Error('useProjectAssets must be used within a ProjectContextProvider');
  }
  return ctx;
}

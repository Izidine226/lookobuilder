'use client';

import React, { createContext, useContext } from 'react';
import type {
  SceneEditViewCharacter,
  SceneEditViewLocation,
  EpisodeSceneRef,
} from '@/data/user/scenes';

interface SceneGlobalContextType {
  characters: SceneEditViewCharacter[];
  locations: SceneEditViewLocation[];
  episodeScenes: EpisodeSceneRef[];
}

const SceneGlobalContext = createContext<SceneGlobalContextType | null>(null);

export function SceneGlobalProvider({
  characters,
  locations,
  episodeScenes,
  children,
}: SceneGlobalContextType & { children: React.ReactNode }) {
  return (
    <SceneGlobalContext.Provider value={{ characters, locations, episodeScenes }}>
      {children}
    </SceneGlobalContext.Provider>
  );
}

export function useSceneGlobal() {
  const ctx = useContext(SceneGlobalContext);
  if (!ctx) {
    throw new Error('useSceneGlobal must be used within a SceneGlobalProvider');
  }
  return ctx;
}

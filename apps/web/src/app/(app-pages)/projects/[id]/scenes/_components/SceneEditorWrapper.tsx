'use client';

import { useProjectAssets } from './ProjectContext';
import { SimpleSceneEditor } from '../../../_components/SimpleSceneEditor';
import type { SceneEditView } from '@/data/user/scenes';

export function SceneEditorWrapper({ sceneDetails }: { sceneDetails: any }) {
  const assets = useProjectAssets();
  const episodeScenes =
    Array.isArray(sceneDetails.episodeScenes) &&
    sceneDetails.episodeScenes.length > 0
      ? sceneDetails.episodeScenes
      : assets.scenesByEpisode[sceneDetails.episodeId] || [];
  
  const view: SceneEditView = {
    projectId: sceneDetails.projectId,
    projectStyle: sceneDetails.projectStyle,
    episodeTitle: sceneDetails.episodeTitle,
    scene: sceneDetails.scene,
    startImage: sceneDetails.startImage,
    endImage: sceneDetails.endImage,
    video: sceneDetails.video,
    videoGenerations: sceneDetails.videoGenerations,
    
    characters: assets.characters,
    locations: assets.locations,
    episodeScenes,
  };

  return <SimpleSceneEditor view={view} />;
}

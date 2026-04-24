'use client';

import { SceneBuilder } from '@/app/(app-pages)/storyboards/_components/SceneBuilder';
import type { Scene } from '@/app/(app-pages)/storyboards/_domain/types';
import { saveProjectSceneAction } from '@/data/user/storyboards';

/**
 * Thin client wrapper: injects the project-scoped save action + hydrated
 * initial scene into the SceneBuilder, keeping the builder agnostic to
 * whether it lives in /storyboards or /projects.
 */
export function SceneEditorClient({
  projectId,
  initialSceneState,
}: {
  projectId: string;
  initialSceneState: Scene;
}) {
  return (
    <SceneBuilder
      initialSceneState={initialSceneState}
      onSave={async (payload) => {
        const res = await saveProjectSceneAction({
          projectId,
          scene: payload,
        });
        if (res?.serverError) {
          throw new Error(res.serverError);
        }
      }}
    />
  );
}

'use client';

import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '@/components/ui/resizable';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ImagePlus, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { defaultExporter } from '../_domain/exporter';
import {
  emptySceneContent,
  type PromptAsset,
  type PromptCharacter,
  type PromptScene,
  type SceneContent,
} from '../_domain/types';
import { AssetsPanel } from './AssetsPanel';
import { CharactersPanel } from './CharactersPanel';
import { PromptPreviewPanel } from './PromptPreviewPanel';
import { ScenePanel } from './ScenePanel';

interface PromptBuilderShellProps {
  initialAssets: PromptAsset[];
  initialCharacters: PromptCharacter[];
  initialScenes: PromptScene[];
}

/**
 * Orchestrator: owns the working scene + library mirrors.
 * Every panel receives state + setters — no panel talks to Supabase directly,
 * they call server actions and we patch the local list on success.
 */
export function PromptBuilderShell({
  initialAssets,
  initialCharacters,
  initialScenes,
}: PromptBuilderShellProps) {
  const [assets, setAssets] = useState<PromptAsset[]>(initialAssets);
  const [characters, setCharacters] = useState<PromptCharacter[]>(initialCharacters);
  const [scenes, setScenes] = useState<PromptScene[]>(initialScenes);

  // Working scene — either a draft (null id) or a loaded one.
  const [sceneId, setSceneId] = useState<string | null>(
    initialScenes[0]?.id ?? null,
  );
  const [title, setTitle] = useState(initialScenes[0]?.title ?? 'Nouvelle scène');
  const [content, setContent] = useState<SceneContent>(
    initialScenes[0]?.content ?? emptySceneContent(),
  );

  const exportResult = useMemo(
    () => defaultExporter.export({ content, characters, assets }),
    [content, characters, assets],
  );

  const loadScene = (scene: PromptScene) => {
    setSceneId(scene.id);
    setTitle(scene.title);
    setContent(scene.content);
  };

  const newScene = () => {
    setSceneId(null);
    setTitle('Nouvelle scène');
    setContent(emptySceneContent());
  };

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col">
      <ResizablePanelGroup direction="horizontal" className="flex-1">
        {/* Left — library */}
        <ResizablePanel defaultSize={26} minSize={20} maxSize={40}>
          <Tabs defaultValue="characters" className="flex h-full flex-col">
            <TabsList className="m-2 grid w-auto grid-cols-2">
              <TabsTrigger value="characters" className="gap-1.5">
                <Users className="size-3.5" /> Personnages
                <span className="ml-0.5 rounded bg-muted px-1 text-[10px] tabular-nums">
                  {characters.length}
                </span>
              </TabsTrigger>
              <TabsTrigger value="assets" className="gap-1.5">
                <ImagePlus className="size-3.5" /> Assets
                <span className="ml-0.5 rounded bg-muted px-1 text-[10px] tabular-nums">
                  {assets.length}
                </span>
              </TabsTrigger>
            </TabsList>

            <TabsContent
              value="characters"
              className="flex-1 overflow-y-auto px-3 pb-4"
            >
              <CharactersPanel
                characters={characters}
                assets={assets}
                onChange={setCharacters}
              />
            </TabsContent>

            <TabsContent
              value="assets"
              className="flex-1 overflow-y-auto px-3 pb-4"
            >
              <AssetsPanel assets={assets} onChange={setAssets} />
            </TabsContent>
          </Tabs>
        </ResizablePanel>

        <ResizableHandle withHandle />

        {/* Middle — scene form */}
        <ResizablePanel defaultSize={38} minSize={28}>
          <ScenePanel
            sceneId={sceneId}
            title={title}
            content={content}
            scenes={scenes}
            characters={characters}
            assets={assets}
            onTitleChange={setTitle}
            onContentChange={setContent}
            onSceneSaved={(saved) => {
              setSceneId(saved.id);
              setScenes((prev) => {
                const i = prev.findIndex((s) => s.id === saved.id);
                if (i === -1) return [saved, ...prev];
                const next = [...prev];
                next[i] = saved;
                return next;
              });
            }}
            onSceneDeleted={(id) => {
              setScenes((prev) => prev.filter((s) => s.id !== id));
              if (sceneId === id) newScene();
            }}
            onLoadScene={loadScene}
            onNewScene={newScene}
          />
        </ResizablePanel>

        <ResizableHandle withHandle />

        {/* Right — preview */}
        <ResizablePanel defaultSize={36} minSize={24}>
          <PromptPreviewPanel
            result={exportResult}
            exporterLabel={defaultExporter.label}
          />
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}

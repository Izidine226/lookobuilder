import {
  listAssets,
  listCharacters,
  listScenes,
} from '@/data/user/prompt-builder';
import { PromptBuilderShell } from './_components/PromptBuilderShell';

/**
 * Prompt Builder — main entry.
 * Server component: fetches the user's library + saved scenes, hands them to a
 * client shell that owns all interactive state.
 */
export default async function PromptBuilderPage() {
  const [assets, characters, scenes] = await Promise.all([
    listAssets(),
    listCharacters(),
    listScenes(),
  ]);

  return (
    <PromptBuilderShell
      initialAssets={assets}
      initialCharacters={characters}
      initialScenes={scenes}
    />
  );
}

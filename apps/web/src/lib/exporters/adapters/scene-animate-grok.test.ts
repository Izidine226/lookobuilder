/**
 * Adapter test: scene_animate × grok
 *
 * Verifies the Grok-specific shape of the pack: no Multi-frame, no
 * Kling "First/Last frame" slot wording, references treated as plain
 * multi-image upload in a chat turn, and the dialog blocks present
 * when the scene has spoken lines.
 */

import { describe, expect, it } from 'vitest';
import './scene-animate-grok';
import { getAdapter } from '../registry';
import type { SceneAnimateExportInput } from './scene-animate-kling';
import type { SceneAnimatePipelineOutput } from '@/app/(app-pages)/projects/_domain/scene-animate-pipeline';

const pipelineOutput: SceneAnimatePipelineOutput = {
  motionPrompt: 'Wide shot of Alice and Bob entering the café.',
  motionPromptFr: "Plan large d'Alice et Bob entrant dans le café.",
  omniPromptRawFr: 'irrelevant',
  omniPromptForVideoFr: 'irrelevant',
  omniPromptForVideoEn: 'irrelevant',
  castNames: ['Alice', 'Bob'],
  references: [
    {
      url: 'https://cdn.example.com/alice.jpg',
      label: 'Alice',
      kind: 'character',
      visualDescriptor: 'blonde woman, red dress',
      libraryElementId: null,
    },
  ],
  language: 'en',
  startImageUrl: 'https://cdn.example.com/scene-start.jpg',
  endImageUrl: undefined,
  dialogueFr: '',
  dialogueEn: '',
  dialogueTimeline: '',
};

const baseInput: SceneAnimateExportInput = {
  pipelineOutput,
  durationSeconds: 6,
  aspectRatio: '9:16',
  sceneLabel: 'ep1_grok01',
};

describe('scene-animate × grok adapter', () => {
  it('is registered and available', () => {
    const adapter = getAdapter('scene_animate', 'grok');
    expect(adapter).toBeDefined();
    expect(adapter?.isAvailable()).toBe(true);
    expect(adapter?.platformUrl).toMatch(/grok\.com/);
  });

  it('builds a pack with start image, one ref, prompt and params', async () => {
    const adapter = getAdapter<SceneAnimateExportInput>('scene_animate', 'grok');
    const pack = await adapter!.build(baseInput);
    const ids = pack.fields.map((f) => f.id);
    expect(ids).toEqual([
      'start_image',
      'ref_1_image',
      'prompt',
      'prompt_fr',
      'duration',
      'aspect_ratio',
    ]);
  });

  it('embeds the exact motion prompt from the pipeline (ISO inputs)', async () => {
    const adapter = getAdapter<SceneAnimateExportInput>('scene_animate', 'grok');
    const pack = await adapter!.build(baseInput);
    const promptField = pack.fields.find((f) => f.id === 'prompt');
    if (promptField?.kind === 'text') {
      expect(promptField.value).toBe(pipelineOutput.motionPrompt);
    }
  });

  it('surfaces the end frame as an additional reference (no interpolation)', async () => {
    const adapter = getAdapter<SceneAnimateExportInput>('scene_animate', 'grok');
    const pack = await adapter!.build({
      ...baseInput,
      pipelineOutput: {
        ...pipelineOutput,
        endImageUrl: 'https://cdn.example.com/scene-end.jpg',
      },
    });
    const endField = pack.fields.find((f) => f.id === 'end_image_reference');
    expect(endField).toBeDefined();
    expect(endField?.label).toContain('pas interpolée');
  });

  it('exposes dialogue blocks when present', async () => {
    const adapter = getAdapter<SceneAnimateExportInput>('scene_animate', 'grok');
    const pack = await adapter!.build({
      ...baseInput,
      pipelineOutput: {
        ...pipelineOutput,
        dialogueFr: 'Alice : Bonjour.',
        dialogueEn: 'Alice: Hello.',
        dialogueTimeline: '0-2.5s | Alice: "Hello."',
      },
    });
    const ids = pack.fields.map((f) => f.id);
    expect(ids).toContain('dialogue_fr');
    expect(ids).toContain('dialogue_en');
    expect(ids).toContain('dialogue_timeline');
  });

  it('mentions Imagine mode and aspect ratio in the steps', async () => {
    const adapter = getAdapter<SceneAnimateExportInput>('scene_animate', 'grok');
    const pack = await adapter!.build(baseInput);
    const joined = pack.steps.join('\n');
    expect(joined).toContain('Imagine');
    expect(joined).toContain('9:16');
    expect(joined).toContain('6s');
  });
});

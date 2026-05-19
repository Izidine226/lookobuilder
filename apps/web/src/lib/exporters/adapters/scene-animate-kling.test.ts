/**
 * Adapter snapshot-style test — guarantees the Kling pack stays stable.
 * If the prompt format or field ordering drift, the user's muscle memory
 * for copy-pasting into Kling.ai breaks — so we lock it down here.
 */

import { describe, expect, it } from 'vitest';
import './scene-animate-kling';
import { getAdapter } from '../registry';
import type { SceneAnimateExportInput } from './scene-animate-kling';
import type { SceneAnimatePipelineOutput } from '@/app/(app-pages)/projects/_domain/scene-animate-pipeline';

const pipelineOutput: SceneAnimatePipelineOutput = {
  motionPrompt:
    'Wide shot of Alice and Bob entering the café.\n\nCast lock: the people in this video are ONLY Alice, Bob — exactly the subjects already visible in the input image. Do NOT introduce new persons (no waiters, no passersby, no bystanders, no doormen, no strangers). Same identities throughout the clip — keep their faces, hair and outfits identical to the input frame from start to finish.\n\nAudio: ambient soundscape matching the scene mood.',
  motionPromptFr:
    "Plan large d'Alice et Bob entrant dans le café.",
  omniPromptRawFr: 'omni-raw-fr',
  omniPromptForVideoFr: 'omni-denorm-fr',
  omniPromptForVideoEn: 'omni-en',
  castNames: ['Alice', 'Bob'],
  references: [
    {
      url: 'https://cdn.example.com/alice.jpg',
      label: 'Alice',
      kind: 'character',
      visualDescriptor: 'blonde woman, red dress',
      libraryElementId: 'el_alice',
    },
    {
      url: 'https://cdn.example.com/bob.jpg',
      label: 'Bob',
      kind: 'character',
      visualDescriptor: 'bearded man, white shirt',
      libraryElementId: null,
    },
  ],
  language: 'en',
  startImageUrl: 'https://cdn.example.com/scene-start.jpg',
  endImageUrl: 'https://cdn.example.com/scene-end.jpg',
  dialogueFr: '',
  dialogueEn: '',
  dialogueTimeline: '',
};

const input: SceneAnimateExportInput = {
  pipelineOutput,
  durationSeconds: 5,
  aspectRatio: '9:16',
  resolution: '1080p',
  sceneLabel: 'ep1_a1b2c3d4',
};

describe('scene-animate × kling adapter', () => {
  it('is registered for (scene_animate, kling) and available', () => {
    const adapter = getAdapter('scene_animate', 'kling');
    expect(adapter).toBeDefined();
    expect(adapter?.isAvailable()).toBe(true);
  });

  it('builds a pack with start, end, refs, descriptors and params in order', async () => {
    const adapter = getAdapter<SceneAnimateExportInput>(
      'scene_animate',
      'kling',
    );
    if (!adapter) throw new Error('adapter not registered');

    const pack = await adapter.build(input);

    expect(pack.actionId).toBe('scene_animate');
    expect(pack.platformId).toBe('kling');
    expect(pack.platformUrl).toMatch(/^https:\/\/app\.klingai\.com/);

    const ids = pack.fields.map((f) => f.id);
    expect(ids).toEqual([
      // Images first (most scannable). Each ref image is immediately
      // followed by its descriptor / library id when present, so the
      // user sees them as a group.
      'start_image',
      'end_image',
      'ref_1_image',
      'ref_1_descriptor',
      'ref_1_library_id',
      'ref_2_image',
      'ref_2_descriptor',
      // Then text — main prompt, FR variant, then the omni
      // intermediates (debug / amont) and cast lock recap.
      'prompt',
      'prompt_fr',
      'omni_raw_fr',
      'omni_denorm_fr',
      'omni_en',
      'cast',
      // Then params.
      'duration',
      'aspect_ratio',
      'resolution',
      'language',
    ]);
  });

  it('embeds the exact motion prompt from the pipeline (ISO inputs)', async () => {
    const adapter = getAdapter<SceneAnimateExportInput>(
      'scene_animate',
      'kling',
    );
    const pack = await adapter!.build(input);
    const promptField = pack.fields.find((f) => f.id === 'prompt');
    expect(promptField?.kind).toBe('text');
    if (promptField?.kind === 'text') {
      expect(promptField.value).toBe(pipelineOutput.motionPrompt);
    }
  });

  it('inlines the visual descriptor in the ref image label', async () => {
    const adapter = getAdapter<SceneAnimateExportInput>(
      'scene_animate',
      'kling',
    );
    const pack = await adapter!.build(input);
    const ref1 = pack.fields.find((f) => f.id === 'ref_1_image');
    expect(ref1?.label).toContain('Alice');
    expect(ref1?.label).toContain('blonde woman, red dress');
  });

  it('uses safe filenames for downloads', async () => {
    const adapter = getAdapter<SceneAnimateExportInput>(
      'scene_animate',
      'kling',
    );
    const pack = await adapter!.build(input);
    const startImg = pack.fields.find((f) => f.id === 'start_image');
    if (startImg?.kind === 'image') {
      expect(startImg.filename).toBe('ep1_a1b2c3d4_start.jpg');
    }
    const ref1 = pack.fields.find((f) => f.id === 'ref_1_image');
    if (ref1?.kind === 'image') {
      expect(ref1.filename).toMatch(/ref1_Alice\.jpg$/);
    }
  });

  it('omits end_image and Multi-frame step when no end frame', async () => {
    const adapter = getAdapter<SceneAnimateExportInput>(
      'scene_animate',
      'kling',
    );
    const pack = await adapter!.build({
      ...input,
      pipelineOutput: { ...pipelineOutput, endImageUrl: undefined },
    });
    expect(pack.fields.find((f) => f.id === 'end_image')).toBeUndefined();
    expect(pack.steps.some((s) => s.includes('Single-frame'))).toBe(true);
    expect(pack.steps.some((s) => s.includes('Multi-frame'))).toBe(false);
  });

  it('exposes dialogue as separate copy blocks when present', async () => {
    const adapter = getAdapter<SceneAnimateExportInput>(
      'scene_animate',
      'kling',
    );
    const pack = await adapter!.build({
      ...input,
      pipelineOutput: {
        ...pipelineOutput,
        dialogueFr: 'Alice : Bonjour Bob.\nBob : Salut Alice.',
        dialogueEn: 'Alice: Hello Bob.\nBob: Hi Alice.',
        dialogueTimeline:
          '0.0-2.5s | Alice: "Hello Bob."\n2.5-5.0s | Bob: "Hi Alice."',
      },
    });
    const ids = pack.fields.map((f) => f.id);
    expect(ids).toContain('dialogue_fr');
    expect(ids).toContain('dialogue_en');
    expect(ids).toContain('dialogue_timeline');
  });

  it('omits dialogue blocks when the scene has no spoken lines', async () => {
    const adapter = getAdapter<SceneAnimateExportInput>(
      'scene_animate',
      'kling',
    );
    const pack = await adapter!.build(input);
    const ids = pack.fields.map((f) => f.id);
    expect(ids).not.toContain('dialogue_fr');
    expect(ids).not.toContain('dialogue_en');
    expect(ids).not.toContain('dialogue_timeline');
  });

  it('emits step instructions that reference the chosen duration + ratio', async () => {
    const adapter = getAdapter<SceneAnimateExportInput>(
      'scene_animate',
      'kling',
    );
    const pack = await adapter!.build(input);
    const joined = pack.steps.join('\n');
    expect(joined).toContain('5s');
    expect(joined).toContain('9:16');
    expect(joined).toContain('1080p');
  });
});

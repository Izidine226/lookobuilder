/**
 * Kling v3 — single image, native audio, no reference images.
 *
 * The latest stable Kling model. Use this when the keyframe already
 * carries every visual identity needed (e.g. after an upstream Nano
 * Banana edit baked the cast in). For multi-image cast anchoring use
 * KlingV3ElementsVideoGenerator (≤3 refs) or KlingV3OmniVideoGenerator
 * (≤7 refs + Omni grammar).
 */

import 'server-only';

import type {
  AnimateInput,
  AnimateResult,
  VideoCapabilities,
  VideoGenerator,
} from '../../video-generator';
import { substituteVisualDescriptors } from '../../visual-descriptor-substitutor';
import {
  type KlingApiClient,
  mapKlingStatus,
  stripDataUrlPrefix,
} from './kling-api-client';

const ENDPOINT_CREATE = '/v1/videos/image2video';
const ENDPOINT_STATUS = '/v1/videos/image2video';

export class KlingV3VideoGenerator implements VideoGenerator {
  readonly id = 'kling-v3';
  readonly label = 'Kling v3 (single image)';
  readonly capabilities: VideoCapabilities = {
    supportsEndFrame: true,
    // The endpoint accepts element_list (≤3 element_id from Kling
    // library) and voice_list. The library-upload flow isn't shipped
    // yet (extension #4) — until then no element_id is passed and refs
    // effectively don't reach Kling. The capability still advertises 3
    // ById so the UI can show "needs Kling library upload" instead of
    // pretending the provider has no reference support at all.
    supportsReferenceImages: true,
    maxReferenceImagesByUrl: 0,
    maxReferenceImagesById: 3,
    supportsOmniGrammar: false,
    durationRange: [5, 15],
    supportedAspectRatios: ['9:16', '16:9', '1:1'],
    supportedResolutions: [],
    ephemeralOutputs: false,
  };

  constructor(private readonly client: KlingApiClient) {}

  isConfigured(): boolean {
    return this.client.isConfigured();
  }

  async animate(input: AnimateInput): Promise<AnimateResult> {
    // Substitute @names with their physical descriptors but keep the name (@Nom)
    const cast = (input.references ?? []).map((r) => ({
      name: r.label,
      visualDescriptor: r.visualDescriptor ?? null,
    }));
    const substitutedPrompt = substituteVisualDescriptors(input.motionPrompt, cast, { keepName: true });

    const body: Record<string, unknown> = {
      model_name: process.env.KLING_V3_MODEL ?? 'kling-v3',
      image: stripDataUrlPrefix(input.imageUrl),
      prompt: substitutedPrompt,
      duration: String(input.durationSeconds ?? 5),
      aspect_ratio: input.aspectRatio ?? '9:16',
      sound: 'on',
    };
    if (input.endImageUrl) {
      body.image_tail = stripDataUrlPrefix(input.endImageUrl);
    }

    const json = await this.client.post(ENDPOINT_CREATE, body);
    const taskId: string | undefined = json?.data?.task_id ?? json?.task_id;
    if (!taskId) {
      throw new Error('Kling v3: task_id manquant dans la réponse.');
    }
    return { provider: this.id, status: 'queued', jobId: taskId };
  }

  async getStatus(jobId: string): Promise<AnimateResult> {
    const json = await this.client.get(
      `${ENDPOINT_STATUS}/${encodeURIComponent(jobId)}`,
    );
    const data = json?.data ?? json;
    const apiStatus: string = data?.task_status ?? 'processing';
    const videoUrl: string | undefined =
      data?.task_result?.videos?.[0]?.url ?? data?.videos?.[0]?.url;
    return {
      provider: this.id,
      jobId,
      status: mapKlingStatus(apiStatus, Boolean(videoUrl)),
      videoUrl,
      error: apiStatus === 'failed' ? data?.task_status_msg : undefined,
    };
  }
}

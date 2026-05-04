/**
 * Kling v1-6 — legacy multi-image (keyframe + up to 3 refs, 4 total).
 *
 * Older model. Kept because it is the only Kling endpoint that historically
 * accepted up to 4 images on `/v1/videos/multi-image2video` (probed
 * 2026-04-30: every other model returned code 1201). Use only when
 * v3-elements / v3-omni cap of 3-7 refs is insufficient — otherwise prefer
 * the v3 family.
 */

import 'server-only';

import type {
  AnimateInput,
  AnimateResult,
  VideoCapabilities,
  VideoGenerator,
} from '../../video-generator';
import {
  type KlingApiClient,
  mapKlingStatus,
  stripDataUrlPrefix,
} from './kling-api-client';

const ENDPOINT_CREATE = '/v1/videos/multi-image2video';
const ENDPOINT_STATUS = '/v1/videos/multi-image2video';
const MAX_TOTAL_IMAGES = 4; // keyframe + 3 refs

export class KlingV16VideoGenerator implements VideoGenerator {
  readonly id = 'kling-v1-6';
  readonly label = 'Kling v1-6 (legacy, refs ≤4)';
  readonly capabilities: VideoCapabilities = {
    supportsEndFrame: true,
    supportsReferenceImages: true,
    // image_list accepts URLs / base64 (≤4 incl. keyframe → ≤3 refs).
    // No element_list support on this endpoint (v1-6 only).
    maxReferenceImagesByUrl: MAX_TOTAL_IMAGES - 1,
    maxReferenceImagesById: 0,
    supportsOmniGrammar: false,
    durationRange: [5, 10],
    supportedAspectRatios: ['9:16', '16:9', '1:1'],
    supportedResolutions: [],
    ephemeralOutputs: false,
  };

  constructor(private readonly client: KlingApiClient) {}

  isConfigured(): boolean {
    return this.client.isConfigured();
  }

  async animate(input: AnimateInput): Promise<AnimateResult> {
    const refUrls =
      input.references?.map((r) => r.url) ?? input.referenceImageUrls ?? [];
    const allImages = [input.imageUrl, ...refUrls]
      .slice(0, MAX_TOTAL_IMAGES)
      .map(stripDataUrlPrefix);

    const body: Record<string, unknown> = {
      model_name: process.env.KLING_V16_MODEL ?? 'kling-v1-6',
      prompt: input.motionPrompt,
      duration: String(input.durationSeconds ?? 5),
      aspect_ratio: input.aspectRatio ?? '9:16',
      image_list: allImages.map((image) => ({ image })),
    };
    if (input.endImageUrl) {
      body.image_tail = stripDataUrlPrefix(input.endImageUrl);
    }

    const json = await this.client.post(ENDPOINT_CREATE, body);
    const taskId: string | undefined = json?.data?.task_id ?? json?.task_id;
    if (!taskId) {
      throw new Error('Kling v1-6: task_id manquant dans la réponse.');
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

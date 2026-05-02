/**
 * Kling v3 Omni — official endpoint POST /v1/videos/omni-video.
 *
 * Single Kling endpoint that unifies: image2video, multi-image refs,
 * video reference, multi-shot storyboard, voice control. Runs on the
 * official api-singapore.klingai.com (JWT auth).
 *
 * Reference: kling.ai/document-api → "Omni Video".
 *
 * Distinctive vs image2video (single):
 *   - Consumes Omni-grammar prompts verbatim — `<<<element_N>>>`,
 *     `<<<image_N>>>`, `<<<video_N>>>`, `<<<voice_N>>>`.
 *   - Up to 7 reference images via `image_list` (or 4 if a video ref
 *     is also passed).
 *   - Multi-shot via `multi_shot: true` + `multi_prompt[]` (≤6 shots).
 *   - Quality tiers std (720p) / pro (1080p, default) / 4k — pin via
 *     KLING_OMNI_MODE.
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

const ENDPOINT_CREATE = '/v1/videos/omni-video';
const ENDPOINT_STATUS = '/v1/videos/omni-video';
const MAX_REFS = 7; // keyframe + up to 6 refs (or 4 total if video ref present)

export class KlingV3OmniVideoGenerator implements VideoGenerator {
  readonly id = 'kling-v3-omni';
  readonly label = 'Kling v3 Omni';
  readonly capabilities: VideoCapabilities = {
    supportsEndFrame: true,
    supportsReferenceImages: true,
    maxReferenceImages: MAX_REFS - 1, // refs only, keyframe excluded
    supportsOmniGrammar: true,
    supportsVideoReference: true,
    supportsMultiShot: true,
    durationRange: [3, 15],
    supportedAspectRatios: ['9:16', '16:9', '1:1'],
    supportedResolutions: ['720p', '1080p'],
    ephemeralOutputs: false,
  };

  constructor(private readonly client: KlingApiClient) {}

  isConfigured(): boolean {
    return this.client.isConfigured();
  }

  async animate(input: AnimateInput): Promise<AnimateResult> {
    const refs = (input.references ?? []).slice(0, MAX_REFS - 1);
    const fallbackRefs = input.referenceImageUrls ?? [];
    const refUrls =
      refs.length > 0 ? refs.map((r) => r.url) : fallbackRefs.slice(0, MAX_REFS - 1);

    // image_list — keyframe first (type=first_frame), then refs (no type).
    // End frame, when present, slots in last with type=end_frame. Doc:
    //   "Currently does not support only the end frame, which means that
    //    when there is an end frame image, there must be a first frame."
    const imageList: Array<{ image_url: string; type?: string }> = [
      { image_url: stripDataUrlPrefix(input.imageUrl), type: 'first_frame' },
      ...refUrls.map((url) => ({ image_url: stripDataUrlPrefix(url) })),
    ];
    if (input.endImageUrl) {
      imageList.push({
        image_url: stripDataUrlPrefix(input.endImageUrl),
        type: 'end_frame',
      });
    }

    const body: Record<string, unknown> = {
      model_name: process.env.KLING_OMNI_MODEL ?? 'kling-v3-omni',
      mode: process.env.KLING_OMNI_MODE ?? 'pro',
      prompt: input.motionPrompt,
      duration: String(input.durationSeconds ?? 5),
      aspect_ratio: input.aspectRatio ?? '9:16',
      sound: 'on',
      image_list: imageList,
    };

    const json = await this.client.post(ENDPOINT_CREATE, body);
    const taskId: string | undefined = json?.data?.task_id ?? json?.task_id;
    if (!taskId) {
      throw new Error('Kling Omni: task_id manquant dans la réponse.');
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

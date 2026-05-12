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

import { substituteVisualDescriptors } from '../../visual-descriptor-substitutor';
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
    // image_list accepts URLs (≤7 incl. keyframe → ≤6 refs).
    // element_list (≤3 from Kling library) is also accepted; the upload
    // flow isn't shipped yet (extension #4) but the capability is still
    // advertised so the UI can hint at it.
    maxReferenceImagesByUrl: MAX_REFS - 1,
    maxReferenceImagesById: 3,
    supportsOmniGrammar: true,
    supportsVideoReference: true,
    // multi_shot + multi_prompt advertised by the API but not yet
    // composed by this adapter (caller passes a single motionPrompt).
    // Flip to true when extension #1 (multi-shot) ships.
    supportsMultiShot: false,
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
    // Route each ref to the right Kling slot:
    //   - ref.libraryElementId set → goes into element_list (cached
    //     embedding, more stable identity, doesn't burn an image_list slot)
    //   - otherwise               → goes into image_list as URL ref
    // Both are capped independently per Kling spec: ≤3 element_list,
    // ≤6 URL refs (or ≤3 if a video ref is also passed — not the case
    // here since we don't expose video refs yet).
    const labelled = (input.references ?? []).slice(0, MAX_REFS - 1);
    const fallbackRefs = input.referenceImageUrls ?? [];

    const elementRefs: string[] = [];
    const urlRefs: string[] = [];
    if (labelled.length > 0) {
      for (const r of labelled) {
        if (r.libraryElementId && elementRefs.length < 3) {
          elementRefs.push(r.libraryElementId);
        } else {
          urlRefs.push(r.url);
        }
      }
    } else {
      urlRefs.push(...fallbackRefs.slice(0, MAX_REFS - 1));
    }

    // image_list — refs first so Kling's 1-indexed `<<<image_N>>>`
    // matches the omni-compiler's numbering (image_1 = first ref).
    // The keyframe sits last with type=first_frame (the doc doesn't
    // dictate position in the array — only the type flag identifies it).
    const imageList: Array<{ image_url: string; type?: string }> = [
      ...urlRefs.map((url) => ({ image_url: stripDataUrlPrefix(url) })),
      { image_url: stripDataUrlPrefix(input.imageUrl), type: 'first_frame' },
    ];
    if (input.endImageUrl) {
      imageList.push({
        image_url: stripDataUrlPrefix(input.endImageUrl),
        type: 'end_frame',
      });
    }

    // Grammar rewrite — the compiler emits `<<<element_N>>>` for every
    // character. If the ref ended up in element_list (library-cached),
    // the tag is already correct — Kling binds it to element_list[N-1].
    // If it ended up as a URL in image_list, we must rebind to the
    // sibling `<<<image_N>>>` slot. We split the rewrite per character
    // index so mixed-mode (some library, some URL) works cleanly.
    let promptForOmni = input.motionPrompt;
    if (labelled.length > 0) {
      labelled.forEach((r, idx) => {
        const n = idx + 1;
        if (!r.libraryElementId) {
          // URL-mode — rebind <<<element_n>>> → <<<image_n>>>
          promptForOmni = promptForOmni.replace(
            new RegExp(`<<<element_${n}>>>`, 'g'),
            `<<<image_${n}>>>`,
          );
        }
        // library-mode — leave <<<element_n>>> intact (binds to element_list)
      });
    } else {
      // No labelled refs at all — we sent everything as URL refs, so
      // every element_N tag must be rebound to image_N.
      promptForOmni = promptForOmni.replace(
        /<<<element_(\d+)>>>/g,
        '<<<image_$1>>>',
      );
    }

    // Kling Omni maps quality via `mode` (std=720p / pro=1080p / 4k).
    // Honor input.resolution when explicitly set; fall back to env, then
    // 'pro' as the doc default.
    const mode =
      resolutionToMode(input.resolution) ??
      process.env.KLING_OMNI_MODE ??
      'pro';

    const body: Record<string, unknown> = {
      model_name: process.env.KLING_OMNI_MODEL ?? 'kling-v3-omni',
      mode,
      prompt: substituteVisualDescriptors(promptForOmni, labelled.map(r => ({ name: r.label, visualDescriptor: r.visualDescriptor ?? null })), { keepName: true }),
      duration: String(input.durationSeconds ?? 5),
      aspect_ratio: input.aspectRatio ?? '9:16',
      sound: 'on',
      image_list: imageList,
    };
    if (elementRefs.length > 0) {
      body.element_list = elementRefs.map((id) => ({ element_id: id }));
    }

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

/** Map the AnimateInput.resolution hint to Kling Omni's `mode` enum.
 *  Returns undefined if the caller didn't ask for one in particular. */
function resolutionToMode(
  res: '480p' | '720p' | '1080p' | undefined,
): 'std' | 'pro' | undefined {
  if (res === '720p') return 'std';
  if (res === '1080p') return 'pro';
  return undefined;
}

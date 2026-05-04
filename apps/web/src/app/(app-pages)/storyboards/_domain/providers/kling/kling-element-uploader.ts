/**
 * Kling Element Library uploader.
 *
 * Endpoint: POST /v1/general/advanced-custom-elements (image_refer mode).
 * The endpoint is asynchronous — it returns a `task_id`. We poll the
 * status route until task_status === 'succeed' and surface the final
 * `element_id`.
 *
 * Tag map (cf. doc):
 *   o_101 Hottest, o_102 Character, o_103 Animal, o_104 Item,
 *   o_105 Costume, o_106 Scene, o_107 Effect, o_108 Others
 */

import 'server-only';

import type {
  ElementUploadInput,
  ElementUploadResult,
  VideoElementUploader,
} from '../../element-uploader';
import {
  type KlingApiClient,
  stripDataUrlPrefix,
} from './kling-api-client';

const ENDPOINT_CREATE =
  process.env.KLING_ELEMENT_CREATE_PATH ??
  '/v1/general/advanced-custom-elements';

/** Status polling endpoint — same path with the task_id appended.
 *  Override via env if Kling's spec eventually diverges. */
const ENDPOINT_STATUS =
  process.env.KLING_ELEMENT_STATUS_PATH ??
  '/v1/general/advanced-custom-elements';

/** Async upload max wait. Kling element creation typically completes in
 *  10–30s; cap a bit higher for safety. Caller can retry on timeout. */
const POLL_TIMEOUT_MS = 90_000;
const POLL_INTERVAL_MS = 3_000;

const MAX_NAME_CHARS = 20;
const MAX_DESCRIPTION_CHARS = 100;

export class KlingElementUploader implements VideoElementUploader {
  readonly id = 'kling';
  readonly label = 'Kling Element Library';

  constructor(private readonly client: KlingApiClient) {}

  isConfigured(): boolean {
    return this.client.isConfigured();
  }

  async upload(input: ElementUploadInput): Promise<ElementUploadResult> {
    const tagId = kindToTagId(input.kind);
    const body: Record<string, unknown> = {
      element_name: truncate(input.name, MAX_NAME_CHARS),
      element_description: truncate(
        input.description?.trim() || `Référence ${input.kind}`,
        MAX_DESCRIPTION_CHARS,
      ),
      reference_type: 'image_refer',
      element_image_list: {
        // We only have one photo per catalog row today; Kling allows
        // 1 frontal + up to 3 additional refs but we keep it minimal.
        frontal_image: stripDataUrlPrefix(input.imageUrl),
        refer_images: [],
      },
      tag_list: [{ tag_id: tagId }],
    };

    const createJson = await this.client.post(ENDPOINT_CREATE, body);
    const taskId: string | undefined =
      createJson?.data?.task_id ?? createJson?.task_id;
    if (!taskId) {
      throw new Error(
        'Kling element create: task_id manquant dans la réponse.',
      );
    }

    // Poll until succeed / failed / timeout.
    const elementId = await this.pollUntilReady(taskId);
    return { elementId, provider: this.id };
  }

  async delete(elementId: string): Promise<void> {
    // The doc shared by the user does not yet include a delete route.
    // Surface a clear error so the caller can decide to ignore (best-
    // effort delete is fine for the unlink action — orphaned elements
    // get GC'd upstream).
    void elementId;
    throw new Error('Kling element delete non documenté.');
  }

  private async pollUntilReady(taskId: string): Promise<string> {
    const start = Date.now();
    let lastStatus = 'submitted';
    while (Date.now() - start < POLL_TIMEOUT_MS) {
      const json = await this.client.get(
        `${ENDPOINT_STATUS}/${encodeURIComponent(taskId)}`,
      );
      const data = json?.data ?? json;
      lastStatus = String(data?.task_status ?? 'processing');
      if (lastStatus === 'succeed' || lastStatus === 'succeeded') {
        // The task_result shape isn't fully spec'd in the create doc;
        // try the conventional locations Kling uses elsewhere.
        const elementId: string | number | undefined =
          data?.task_result?.element_id ??
          data?.task_result?.elements?.[0]?.element_id ??
          data?.element_id;
        if (!elementId) {
          throw new Error(
            'Kling element create: status=succeed mais element_id introuvable dans la réponse.',
          );
        }
        return String(elementId);
      }
      if (lastStatus === 'failed') {
        const msg: string =
          data?.task_status_msg ?? data?.message ?? 'inconnue';
        throw new Error(`Kling element create: échec — ${msg}`);
      }
      await sleep(POLL_INTERVAL_MS);
    }
    throw new Error(
      `Kling element create: timeout après ${Math.round(POLL_TIMEOUT_MS / 1000)}s (dernier statut: ${lastStatus}). Réessaie plus tard.`,
    );
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function kindToTagId(kind: ElementUploadInput['kind']): string {
  switch (kind) {
    case 'character':
      return 'o_102'; // Character
    case 'location':
      return 'o_106'; // Scene
    case 'prop':
      return 'o_104'; // Item
    default:
      return 'o_108'; // Others
  }
}

function truncate(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1) : s;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

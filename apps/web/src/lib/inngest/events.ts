import { eventType, staticSchema } from "inngest";

export type SceneKeyframeReferencePayload = {
  label: string;
  description: string;
  imageUrl: string;
  kind: "character" | "location" | "continuity";
};

export const sceneImageRequested = eventType("scene/image.requested", {
  schema: staticSchema<{
    user_id: string;
    scene_id: string;
    series_id: string;
    frame: "start" | "end";
    variant_index: number;
    prompt: string;
    hint?: string;
    references: SceneKeyframeReferencePayload[];
    aspect_ratio?: "9:16" | "16:9" | "1:1";
  }>(),
});

/**
 * Provider id matches the keys of `videoProviders` in ai-registry. We keep
 * it as a plain string to avoid a hard import of UI code from the events
 * module, but the worker validates it via the registry.
 */
export type VideoProviderEventId =
  | "kling"
  | "kling-v3"
  | "kling-v3-omni"
  | "kling-v1-6"
  | "grok-imagine"
  | "seedance-2-fast";

export type VideoReferencePayload = {
  url: string;
  label: string;
  kind?: "character" | "location" | "prop";
  slotTag?: string;
  libraryElementId?: string;
  visualDescriptor?: string | null;
};

export const sceneVideoRequested = eventType("scene/video.requested", {
  schema: staticSchema<{
    user_id: string;
    scene_id: string;
    series_id: string;
    provider: VideoProviderEventId;
    motion_prompt: string;
    start_image_url: string;
    end_image_url?: string;
    references?: VideoReferencePayload[];
    duration_seconds?: number;
    aspect_ratio?: "9:16" | "16:9" | "1:1" | "4:3" | "3:4" | "3:2" | "2:3";
    resolution?: "480p" | "720p" | "1080p";
    language?: string;
    /** Credit hold tx id created by the action before sending. The
     *  worker commits this on success and refunds on failure. */
    credit_hold_tx_id?: string;
    /** Correlation id minted by the action. Threaded through every
     *  app_logs row this event produces. */
    trace_id?: string;
  }>(),
});

export const shotVideoRequested = eventType("shot/video.requested", {
  schema: staticSchema<{
    user_id: string;
    shot_id: string;
    scene_id: string;
    series_id?: string;
    provider: VideoProviderEventId;
    motion_prompt: string;
    start_image_url: string;
    end_image_url?: string;
    references?: VideoReferencePayload[];
    duration_seconds?: number;
    aspect_ratio?: "9:16" | "16:9" | "1:1" | "4:3" | "3:4" | "3:2" | "2:3";
    resolution?: "480p" | "720p" | "1080p";
    credit_hold_tx_id?: string;
    trace_id?: string;
  }>(),
});

export const promptEnhanceRequested = eventType("prompt/enhance.requested", {
  schema: staticSchema<{
    user_id: string;
    target_id: string;
    target_kind: "scene" | "shot";
    raw_prompt: string;
    language?: string;
  }>(),
});

export const characterDescribeRequested = eventType("character/describe.requested", {
  schema: staticSchema<{
    user_id: string;
    target_id: string;
    target_kind: "character" | "location";
    name: string;
    image_url: string;
    series_id?: string;
  }>(),
});

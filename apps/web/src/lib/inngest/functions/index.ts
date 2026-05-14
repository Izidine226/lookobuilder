import { describeCharacter } from "./describe-character";
import { generateSceneImage } from "./generate-scene-image";
import { generateSceneVideo } from "./generate-scene-video";
import { generateShotVideo } from "./generate-shot-video";
import { pruneAppLogsCron } from "./prune-app-logs-cron";
import { syncLiteLlmSpendCron } from "./sync-litellm-spend-cron";

export const functions = [
  generateSceneImage,
  describeCharacter,
  generateSceneVideo,
  generateShotVideo,
  syncLiteLlmSpendCron,
  pruneAppLogsCron,
];

/**
 * Adapter: scene_animate × grok (Grok Imagine, xAI)
 *
 * Same shared pipeline as the Kling adapter — different shape because
 * Grok Imagine works as a single-frame image-to-video on top of a chat
 * conversation:
 *   - one input image (the start frame, no end frame support)
 *   - a free-text prompt
 *   - reference photos pasted into the same chat turn
 *   - duration / aspect ratio chosen via the UI menu
 *
 * The Cast lock / dialogue timeline that the pipeline assembles for
 * Kling work just as well for Grok — both providers benefit from the
 * explicit cast clause to keep strangers out of the frame.
 */

import "server-only";

import type { SceneAnimatePipelineOutput } from "@/app/(app-pages)/projects/_domain/scene-animate-pipeline";
import { registerAdapter } from "../registry";
import type { ExportAdapter, ExportField, ExportPack } from "../types";
import type { SceneAnimateExportInput } from "./scene-animate-kling";

class SceneAnimateGrokAdapter
  implements ExportAdapter<SceneAnimateExportInput>
{
  readonly actionId = "scene_animate" as const;
  readonly platformId = "grok" as const;
  readonly platformLabel = "Grok Imagine (xAI)";
  readonly platformUrl = "https://grok.com";

  isAvailable(): boolean {
    return true;
  }

  async build(input: SceneAnimateExportInput): Promise<ExportPack> {
    const { pipelineOutput: p, durationSeconds, aspectRatio } = input;
    const label = (input.sceneLabel ?? "scene").replace(/[^a-zA-Z0-9_-]/g, "_");

    const fields: ExportField[] = [];

    // ── Images ───────────────────────────────────────────────────────

    // Start frame — the only image Grok consumes as the animation seed.
    fields.push({
      id: "start_image",
      label: "Image de départ",
      kind: "image",
      url: p.startImageUrl,
      filename: `${label}_start.jpg`,
      targetUI:
        "Upload dans le chat (icône trombone) avant d'envoyer le prompt",
    });

    // Grok doesn't accept a separate end frame. If one exists, surface
    // it as a 'pose de référence finale' the user can describe in the
    // prompt — we don't pretend Grok will interpolate to it.
    if (p.endImageUrl) {
      fields.push({
        id: "end_image_reference",
        label: "Image de fin (référence de pose finale — pas interpolée)",
        kind: "image",
        url: p.endImageUrl,
        filename: `${label}_end.jpg`,
        targetUI:
          "À uploader comme pièce-jointe additionnelle ; mentionne-la dans le prompt si pertinent.",
      });
    }

    // Character references — Grok accepts multiple images in a chat
    // turn, so we treat each ref as an extra upload.
    p.references.forEach((ref, i) => {
      const slot = i + 1;
      const safeName = ref.label.replace(/[^a-zA-Z0-9_-]/g, "_");
      const descriptorHint = ref.visualDescriptor
        ? ` — descripteur : « ${ref.visualDescriptor} »`
        : "";
      fields.push({
        id: `ref_${slot}_image`,
        label: `Référence ${slot} — ${ref.label}${descriptorHint}`,
        kind: "image",
        url: ref.url,
        filename: `${label}_ref${slot}_${safeName}.jpg`,
        targetUI:
          "Upload dans le même message que l'image de départ (Grok lit les multi-images d'un même tour).",
      });
    });

    // ── Texte ────────────────────────────────────────────────────────

    fields.push({
      id: "prompt",
      label: "Prompt (EN)",
      kind: "text",
      value: p.motionPrompt,
      targetUI: "Corps du message à envoyer à Grok après les uploads.",
    });

    if (p.motionPromptFr && p.motionPromptFr !== p.motionPrompt) {
      fields.push({
        id: "prompt_fr",
        label: "Prompt (FR — référence / debug)",
        kind: "text",
        value: p.motionPromptFr,
      });
    }

    if (p.dialogueFr) {
      fields.push({
        id: "dialogue_fr",
        label: "Dialogue (FR — version originale)",
        kind: "text",
        value: p.dialogueFr,
      });
    }
    if (p.dialogueEn && p.dialogueEn !== p.dialogueFr) {
      fields.push({
        id: "dialogue_en",
        label: "Dialogue (EN — traduit)",
        kind: "text",
        value: p.dialogueEn,
      });
    }
    if (p.dialogueTimeline) {
      fields.push({
        id: "dialogue_timeline",
        label: "Dialogue — timeline (turn-by-turn windows)",
        kind: "text",
        value: p.dialogueTimeline,
        targetUI:
          "Inclus dans le prompt principal ; copié à part pour relecture / ajustement.",
      });
    }

    // ── Paramètres ───────────────────────────────────────────────────

    fields.push({
      id: "duration",
      label: "Durée",
      kind: "number",
      value: durationSeconds,
      unit: "s",
      targetUI:
        "À mentionner dans le prompt ou via le menu Imagine (selon la version actuelle).",
    });
    fields.push({
      id: "aspect_ratio",
      label: "Aspect ratio",
      kind: "select",
      value: aspectRatio,
      options: ["9:16", "16:9", "1:1"],
      targetUI:
        "Sélecteur d'aspect dans le menu Imagine (icône en haut à droite du composeur).",
    });

    // ── Étapes ───────────────────────────────────────────────────────

    const steps: string[] = [
      `Connecte-toi à [Grok](${this.platformUrl}) et ouvre un nouveau chat.`,
      "Active le mode **Imagine** (icône image dans la barre du composeur).",
      `Upload **l'image de départ** depuis le bloc « Image de départ » ci-dessous.${p.endImageUrl ? " Upload aussi l'image de fin comme référence additionnelle." : ""}`,
      ...(p.references.length > 0
        ? [
            `Upload les **${p.references.length} référence(s) personnage(s)** dans le même message.`,
          ]
        : []),
      "Colle le **Prompt (EN)** comme corps du message.",
      `Règle l'**aspect ratio** sur ${aspectRatio} via le menu Imagine ; ajoute « ${durationSeconds}s » dans le prompt si la durée n'est pas réglable côté UI.`,
      "Envoie le message. Grok produit la vidéo en quelques secondes — récupère-la depuis le chat.",
    ];

    return {
      actionId: this.actionId,
      platformId: this.platformId,
      platformLabel: this.platformLabel,
      platformUrl: this.platformUrl,
      steps,
      fields,
    };
  }
}

registerAdapter(new SceneAnimateGrokAdapter());

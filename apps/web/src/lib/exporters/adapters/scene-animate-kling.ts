/**
 * Adapter: scene_animate × kling.ai
 *
 * Takes the same inputs we'd POST to Kling's API (built by the shared
 * scene-animate-pipeline) and shapes them into a UI pack that the user
 * can paste / upload into the Kling.ai web app to obtain the same clip
 * without burning the API.
 *
 * Targets the Kling.ai web app: Image-to-Video → Multi-frame (Pro), the
 * mode that accepts start + end frame + reference images + a prompt.
 */

import "server-only";

import type { SceneAnimatePipelineOutput } from "@/app/(app-pages)/projects/_domain/scene-animate-pipeline";
import { registerAdapter } from "../registry";
import type { ExportAdapter, ExportField, ExportPack } from "../types";

export type SceneAnimateExportInput = {
  pipelineOutput: SceneAnimatePipelineOutput;
  durationSeconds: number;
  aspectRatio: "9:16" | "16:9" | "1:1" | "4:3" | "3:4" | "3:2" | "2:3";
  resolution?: "480p" | "720p" | "1080p";
  /** Scene short label for filenames (e.g. "S03"). Falls back to "scene". */
  sceneLabel?: string;
};

class SceneAnimateKlingAdapter
  implements ExportAdapter<SceneAnimateExportInput>
{
  readonly actionId = "scene_animate" as const;
  readonly platformId = "kling" as const;
  readonly platformLabel = "Kling.ai — Image-to-Video";
  readonly platformUrl =
    "https://app.klingai.com/global/image-to-video/frame-mode";

  isAvailable(): boolean {
    return true;
  }

  async build(input: SceneAnimateExportInput): Promise<ExportPack> {
    const { pipelineOutput: p, durationSeconds, aspectRatio, resolution } = input;
    const label = (input.sceneLabel ?? "scene").replace(/[^a-zA-Z0-9_-]/g, "_");

    const fields: ExportField[] = [];

    // 1. Motion prompt (EN) — main input
    fields.push({
      id: "prompt",
      label: "Prompt (EN)",
      kind: "text",
      value: p.motionPrompt,
      targetUI: "Champ 'Description' / 'Prompt' au centre",
    });

    // 1b. FR variant (debug / si la plateforme accepte FR)
    if (p.motionPromptFr && p.motionPromptFr !== p.motionPrompt) {
      fields.push({
        id: "prompt_fr",
        label: "Prompt (FR — référence / debug)",
        kind: "text",
        value: p.motionPromptFr,
      });
    }

    // 2. Start frame (obligatoire pour Kling i2v)
    fields.push({
      id: "start_image",
      label: "Image de départ",
      kind: "image",
      url: p.startImageUrl,
      filename: `${label}_start.jpg`,
      targetUI: "Slot 'First frame'",
    });

    // 3. End frame (optionnel — déclenche le mode Multi-frame)
    if (p.endImageUrl) {
      fields.push({
        id: "end_image",
        label: "Image de fin (Multi-frame)",
        kind: "image",
        url: p.endImageUrl,
        filename: `${label}_end.jpg`,
        targetUI: "Slot 'Last frame'",
      });
    }

    // 4. Character references (jusqu'à 4 sur Kling Pro)
    p.references.forEach((ref, i) => {
      const slot = i + 1;
      const safeName = ref.label.replace(/[^a-zA-Z0-9_-]/g, "_");
      fields.push({
        id: `ref_${slot}_image`,
        label: `Référence ${slot} — ${ref.label}`,
        kind: "image",
        url: ref.url,
        filename: `${label}_ref${slot}_${safeName}.jpg`,
        targetUI: `Slot 'Reference' #${slot}`,
      });
      if (ref.visualDescriptor) {
        fields.push({
          id: `ref_${slot}_descriptor`,
          label: `Descripteur visuel — ${ref.label}`,
          kind: "text",
          value: ref.visualDescriptor,
          targetUI: "À ajouter au prompt si la plateforme ne lit pas les refs visuellement",
        });
      }
    });

    // 5. Parameters
    fields.push({
      id: "duration",
      label: "Durée",
      kind: "number",
      value: durationSeconds,
      unit: "s",
      targetUI: "Sélecteur 'Duration'",
    });
    fields.push({
      id: "aspect_ratio",
      label: "Aspect ratio",
      kind: "select",
      value: aspectRatio,
      options: ["9:16", "16:9", "1:1"],
      targetUI: "Sélecteur 'Aspect ratio'",
    });
    if (resolution) {
      fields.push({
        id: "resolution",
        label: "Résolution",
        kind: "select",
        value: resolution,
        options: ["480p", "720p", "1080p"],
        targetUI: "Sélecteur 'Quality'",
      });
    }

    const steps: string[] = [
      `Ouvre [${this.platformLabel}](${this.platformUrl}).`,
      `Mode : **Image-to-Video** → onglet **${p.endImageUrl ? "Multi-frame" : "Single-frame"}** (Pro).`,
      "Sélectionne le modèle **Kling 2.1 Master** (ou supérieur si dispo).",
      "Upload la **First frame** depuis le bloc « Image de départ » ci-dessous.",
      ...(p.endImageUrl
        ? ["Upload la **Last frame** depuis le bloc « Image de fin »."]
        : []),
      ...(p.references.length > 0
        ? [
            `Upload les **${p.references.length} référence(s) personnage(s)** dans l'ordre indiqué — Kling Pro accepte jusqu'à 4 refs.`,
          ]
        : []),
      "Colle le **Prompt (EN)** dans le champ « Description ».",
      `Règle la **durée** sur ${durationSeconds}s, **aspect ratio** sur ${aspectRatio}${resolution ? `, **qualité** ${resolution}` : ""}.`,
      "Clique **Generate**. Le résultat apparaîtra dans ton historique Kling.",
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

registerAdapter(new SceneAnimateKlingAdapter());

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

    // ── Images d'abord (le plus visuel) ──────────────────────────────

    // 1. Start frame (obligatoire pour Kling i2v)
    fields.push({
      id: "start_image",
      label: "Image de départ",
      kind: "image",
      url: p.startImageUrl,
      filename: `${label}_start.jpg`,
      targetUI: "Slot 'First frame'",
    });

    // 2. End frame (optionnel — déclenche le mode Multi-frame)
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

    // 3. Character references (jusqu'à 4 sur Kling Pro)
    //    Pour chaque ref : image + descripteur séparé (copiable) + id
    //    Kling library quand on l'a (utile si l'utilisateur réutilise la
    //    même ref via l'API plus tard).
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
        targetUI: `Slot 'Reference' #${slot}`,
      });
      if (ref.visualDescriptor) {
        fields.push({
          id: `ref_${slot}_descriptor`,
          label: `Référence ${slot} — descripteur visuel (${ref.label})`,
          kind: "text",
          value: ref.visualDescriptor,
        });
      }
      if (ref.libraryElementId) {
        fields.push({
          id: `ref_${slot}_library_id`,
          label: `Référence ${slot} — Kling library element id (${ref.label})`,
          kind: "text",
          value: ref.libraryElementId,
        });
      }
    });

    // ── Texte ────────────────────────────────────────────────────────

    // 4. Motion prompt (EN) — main text input
    fields.push({
      id: "prompt",
      label: "Prompt (EN)",
      kind: "text",
      value: p.motionPrompt,
      targetUI: "Champ 'Description' / 'Prompt' au centre",
    });

    // 4b. FR variant (debug / si la plateforme accepte FR)
    if (p.motionPromptFr && p.motionPromptFr !== p.motionPrompt) {
      fields.push({
        id: "prompt_fr",
        label: "Prompt (FR — référence / debug)",
        kind: "text",
        value: p.motionPromptFr,
      });
    }

    // 4d. Variantes omni intermédiaires — utiles pour debug ou si
    //     l'utilisateur veut re-tweaker une étape amont (réécrire un
    //     bloc en FR avant traduction, par ex.). On les expose toutes
    //     les trois, en les distinguant pour éviter la confusion.
    if (p.omniPromptRawFr) {
      fields.push({
        id: "omni_raw_fr",
        label: "Omni prompt brut (FR — pré-dénormalisation)",
        kind: "text",
        value: p.omniPromptRawFr,
      });
    }
    if (
      p.omniPromptForVideoFr &&
      p.omniPromptForVideoFr !== p.omniPromptRawFr
    ) {
      fields.push({
        id: "omni_denorm_fr",
        label: "Omni prompt dénormalisé (FR — prêt pour traduction)",
        kind: "text",
        value: p.omniPromptForVideoFr,
      });
    }
    if (
      p.omniPromptForVideoEn &&
      p.omniPromptForVideoEn !== p.motionPrompt
    ) {
      fields.push({
        id: "omni_en",
        label: "Omni prompt (EN — pré-injection cast lock / audio)",
        kind: "text",
        value: p.omniPromptForVideoEn,
      });
    }

    // 4e. Cast lock — la liste exacte des personnages que Kling doit
    //     verrouiller. Déjà inclus dans le motion prompt, exposé à part
    //     pour relecture rapide.
    if (p.castNames.length > 0) {
      fields.push({
        id: "cast",
        label: "Cast (ordre des slots de référence)",
        kind: "text",
        value: p.castNames
          .map((name, i) => `${i + 1}. ${name}`)
          .join("\n"),
      });
    }

    // 4c. Dialogue séparé — déjà inclus dans le motion prompt sous forme
    //     de timeline, mais exposé en bloc dédié pour que l'utilisateur
    //     puisse l'éditer / le copier indépendamment (Kling n'a pas de
    //     champ dialogue propre, mais la lecture isolée est utile).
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
        label: "Dialogue — timeline pour Kling (turn-by-turn windows)",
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
    // Langue effective de la scène — utile si l'utilisateur veut
    // basculer l'UI Kling sur la même langue (le rendu audio peut en
    // dépendre).
    fields.push({
      id: "language",
      label: "Langue source",
      kind: "text",
      value: p.language,
    });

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

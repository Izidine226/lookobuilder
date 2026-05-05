/**
 * Audit logger for video generation.
 *
 * Writes one Markdown file per generation to `logs/video-generations/`
 * (or $VIDEO_GEN_LOG_DIR). Two entry points:
 *
 *   - logVideoGeneration()  — called from animateSceneAction after provider.animate().
 *                              Captures the full pipeline: Omni prompt (FR/EN),
 *                              cast descriptors, motion prompt, AnimateInput, result.
 *
 *   - logGrokPayload()      — called from GrokImagineVideoGenerator.animate() after
 *                              the xAI fetch. Captures the substituted prompt and the
 *                              exact JSON body sent to xAI — the real text Grok receives
 *                              (names replaced by visual descriptors).
 *
 * Never throws — logging must not break video generation.
 */

import 'server-only';

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { AnimateInput, AnimateResult } from './video-generator';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface VideoGenCharacter {
  name: string;
  description: string;
  visualDescriptor: string | null;
  klingElementId: string | null;
  imageUrl: string | null;
}

export interface VideoGenLogEntry {
  sceneId: string;
  provider: string;
  durationSeconds: number;
  aspectRatio: string;
  characters: VideoGenCharacter[];
  /** Omni prompt in French, before denormalization / translation. */
  omniPromptFr: string;
  /** Omni prompt after denormalization + translation to English. */
  omniPromptEn: string;
  /** Full final motion prompt assembled and passed to provider.animate(). */
  motionPrompt: string;
  estimatedTokens: number;
  animateInput: AnimateInput;
  result: AnimateResult;
}

export interface GrokCastMember {
  name: string;
  visualDescriptor: string | null;
}

export interface GrokPayloadLogEntry {
  /** xAI request_id — pass the real ID after the fetch resolves. */
  jobId: string;
  model: string;
  /** motionPrompt as received by the provider (names still present). */
  originalPrompt: string;
  /** Prompt after substituteVisualDescriptors() — what xAI actually receives. */
  substitutedPrompt: string;
  cast: GrokCastMember[];
  /** Exact JSON body sent to POST /v1/videos/generations. */
  body: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function logDir(): string {
  return (
    process.env.VIDEO_GEN_LOG_DIR ??
    join(process.cwd(), 'logs', 'video-generations')
  );
}

/** ISO timestamp safe for filenames (colons → dashes). */
function fileTimestamp(): string {
  return new Date().toISOString().replace(/:/g, '-');
}

async function ensureDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
}

function fence(content: string, lang = ''): string {
  return `\`\`\`${lang}\n${content}\n\`\`\``;
}

function jsonFence(value: unknown): string {
  return fence(JSON.stringify(value, null, 2), 'json');
}

function orDash(value: string | null | undefined): string {
  return value?.trim() ? value.trim() : '—';
}

// ---------------------------------------------------------------------------
// logVideoGeneration
// ---------------------------------------------------------------------------

export async function logVideoGeneration(
  entry: VideoGenLogEntry,
): Promise<void> {
  try {
    const dir = logDir();
    await ensureDir(dir);

    const ts = fileTimestamp();
    const filename = `${ts}_${entry.sceneId.slice(0, 8)}_${entry.provider}.md`;

    const lines: string[] = [];

    // Header
    lines.push(`# Génération Vidéo — ${ts}`);
    lines.push('');
    lines.push(
      `**Scène :** \`${entry.sceneId}\` | **Provider :** \`${entry.provider}\` | **Durée :** ${entry.durationSeconds}s | **Ratio :** ${entry.aspectRatio}`,
    );
    lines.push('');
    lines.push('---');
    lines.push('');

    // Cast
    lines.push('## Cast (personnages dans la scène)');
    lines.push('');

    if (entry.characters.length === 0) {
      lines.push('_Aucun personnage détecté dans la scène._');
    } else {
      for (const c of entry.characters) {
        lines.push(`### ${c.name}`);
        lines.push('');
        lines.push(
          `- **Description (catalog) :** ${orDash(c.description)}`,
        );
        lines.push(
          `- **Visual Descriptor (EN, utilisé par Grok) :** ${orDash(c.visualDescriptor)}`,
        );
        lines.push(
          `- **Kling Element ID :** ${c.klingElementId ? `\`${c.klingElementId}\`` : '—'}`,
        );
        lines.push(`- **Image URL :** ${orDash(c.imageUrl)}`);
        lines.push('');
      }
    }

    lines.push('---');
    lines.push('');

    // Prompts
    lines.push('## Prompt Omni FR (brut, avant dénormalisation)');
    lines.push('');
    lines.push(fence(entry.omniPromptFr));
    lines.push('');

    lines.push('## Prompt vidéo EN (dénormalisé + traduit)');
    lines.push('');
    lines.push(fence(entry.omniPromptEn));
    lines.push('');

    lines.push('## Motion Prompt final (envoyé au provider)');
    lines.push('');
    lines.push(fence(entry.motionPrompt));
    lines.push('');
    lines.push(`**Tokens estimés :** ${entry.estimatedTokens}`);

    if (entry.estimatedTokens > 500) {
      lines.push('');
      lines.push(
        `> ⚠️ Dépasse 500 tokens — Kling peut tronquer la fin du prompt.`,
      );
    }

    lines.push('');
    lines.push('---');
    lines.push('');

    // AnimateInput
    lines.push('## AnimateInput (payload passé au provider)');
    lines.push('');

    // Serialize without imageUrl / endImageUrl data blobs for readability
    const inputForLog: Record<string, unknown> = {
      imageUrl: entry.animateInput.imageUrl.startsWith('data:')
        ? `<data-url ${entry.animateInput.imageUrl.length} chars>`
        : entry.animateInput.imageUrl,
      endImageUrl: entry.animateInput.endImageUrl
        ? entry.animateInput.endImageUrl.startsWith('data:')
          ? `<data-url ${entry.animateInput.endImageUrl.length} chars>`
          : entry.animateInput.endImageUrl
        : null,
      motionPrompt: entry.animateInput.motionPrompt,
      durationSeconds: entry.animateInput.durationSeconds,
      aspectRatio: entry.animateInput.aspectRatio,
      resolution: entry.animateInput.resolution ?? null,
      references: (entry.animateInput.references ?? []).map((r) => ({
        label: r.label,
        kind: r.kind ?? null,
        slotTag: r.slotTag ?? null,
        libraryElementId: r.libraryElementId ?? null,
        visualDescriptor: r.visualDescriptor ?? null,
        url: r.url.startsWith('data:')
          ? `<data-url ${r.url.length} chars>`
          : r.url,
      })),
    };

    lines.push(jsonFence(inputForLog));
    lines.push('');
    lines.push('---');
    lines.push('');

    // Result
    lines.push('## Résultat');
    lines.push('');
    lines.push(`- **Job ID :** ${entry.result.jobId ? `\`${entry.result.jobId}\`` : '—'}`);
    lines.push(`- **Status :** \`${entry.result.status}\``);
    lines.push(`- **Erreur :** ${orDash(entry.result.error)}`);
    if (entry.result.errorCode) {
      lines.push(`- **Code erreur :** \`${entry.result.errorCode}\``);
    }
    lines.push('');

    await writeFile(join(dir, filename), lines.join('\n'), 'utf-8');
  } catch (e) {
    console.error('[video-log] Échec écriture log de génération vidéo :', e);
  }
}

// ---------------------------------------------------------------------------
// logGrokPayload
// ---------------------------------------------------------------------------

export async function logGrokPayload(entry: GrokPayloadLogEntry): Promise<void> {
  try {
    const dir = logDir();
    await ensureDir(dir);

    const ts = fileTimestamp();
    const filename = `${ts}_${entry.jobId.slice(0, 8)}_grok-payload.md`;

    const lines: string[] = [];

    // Header
    lines.push(`# Grok Payload — ${ts}`);
    lines.push('');
    lines.push(
      `**Job ID :** \`${entry.jobId}\` | **Modèle :** \`${entry.model}\``,
    );
    lines.push('');
    lines.push('---');
    lines.push('');

    // Cast substitution table
    lines.push('## Cast & substitution des Visual Descriptors');
    lines.push('');
    lines.push('| Nom | Visual Descriptor (EN) envoyé à xAI |');
    lines.push('|-----|--------------------------------------|');
    for (const c of entry.cast) {
      lines.push(`| ${c.name} | ${orDash(c.visualDescriptor)} |`);
    }
    lines.push('');
    lines.push(
      '> Les noms propres sont remplacés par leurs descriptors physiques pour contourner la modération Grok (noms réels refusés par xAI).',
    );
    lines.push('');
    lines.push('---');
    lines.push('');

    // Prompts
    lines.push('## Prompt original (reçu via motionPrompt)');
    lines.push('');
    lines.push(fence(entry.originalPrompt));
    lines.push('');

    lines.push('## Prompt substitué (envoyé à xAI)');
    lines.push('');
    lines.push(fence(entry.substitutedPrompt));
    lines.push('');
    lines.push('---');
    lines.push('');

    // Body
    lines.push('## Body JSON exact (POST /v1/videos/generations)');
    lines.push('');

    // Redact the image URL if it's a data-url
    const bodyForLog: Record<string, unknown> = { ...entry.body };
    if (
      bodyForLog.image &&
      typeof bodyForLog.image === 'object' &&
      'url' in (bodyForLog.image as object)
    ) {
      const img = bodyForLog.image as { url: string };
      if (img.url?.startsWith('data:')) {
        bodyForLog.image = { url: `<data-url ${img.url.length} chars>` };
      }
    }

    lines.push(jsonFence(bodyForLog));
    lines.push('');

    await writeFile(join(dir, filename), lines.join('\n'), 'utf-8');
  } catch (e) {
    console.error('[video-log] Échec écriture log Grok payload :', e);
  }
}

/**
 * Audit logger pour la génération d'images de scène (Nano Banana Pro).
 *
 * Écrit un fichier Markdown par appel dans `logs/scene-generations/`
 * (ou $SCENE_GEN_LOG_DIR). On capture tout ce qui est nécessaire pour
 * diagnostiquer une perte de consistance personnage :
 *   - le prompt final envoyé à Gemini (verbatim)
 *   - les références passées (label, kind, description, image)
 *   - le hint utilisateur éventuel
 *   - le résultat (image rendue / erreur)
 *
 * Ne lance jamais d'exception — un échec de log ne doit pas casser la génération.
 */

import 'server-only';

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type {
  SceneKeyframeInput,
  SceneKeyframeOutput,
  SceneKeyframeReference,
} from '../scene-image-generator';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface SceneImageGenLogEntry {
  sceneId: string | null;
  seriesId: string | null;
  userId: string | null;
  traceId: string | null;
  frame: 'start' | 'end' | null;
  provider: string;
  model: string;
  input: SceneKeyframeInput;
  /** `result` ou `error` — l'un des deux est renseigné. */
  result?: SceneKeyframeOutput;
  error?: {
    message: string;
    cause?: string | null;
    httpStatus?: number | null;
  };
  durationMs: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function logDir(): string {
  return (
    process.env.SCENE_GEN_LOG_DIR ??
    join(process.cwd(), 'logs', 'scene-generations')
  );
}

function fileTimestamp(): string {
  return new Date().toISOString().replace(/:/g, '-');
}

async function ensureDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
}

function fence(content: string, lang = ''): string {
  return `\`\`\`${lang}\n${content}\n\`\`\``;
}

function orDash(value: string | null | undefined): string {
  return value?.trim() ? value.trim() : '—';
}

function summarizeImageUrl(url: string): string {
  if (!url) return '—';
  if (url.startsWith('data:')) {
    const match = url.match(/^data:([^;]+);base64,/);
    const mime = match?.[1] ?? 'unknown';
    return `<data-url ${mime} — ${url.length} chars>`;
  }
  return url;
}

function refKindBadge(kind: SceneKeyframeReference['kind']): string {
  switch (kind) {
    case 'character':
      return '🧑 character';
    case 'location':
      return '📍 location';
    case 'continuity':
      return '🎬 continuity';
    default:
      return kind;
  }
}

// ---------------------------------------------------------------------------
// logSceneImageGeneration
// ---------------------------------------------------------------------------

export async function logSceneImageGeneration(
  entry: SceneImageGenLogEntry,
): Promise<void> {
  try {
    const dir = logDir();
    await ensureDir(dir);

    const ts = fileTimestamp();
    const sceneSlug = (entry.sceneId ?? 'no-scene').slice(0, 8);
    const status = entry.error ? 'ERR' : 'OK';
    const frameSuffix = entry.frame ? `_${entry.frame}` : '';
    const filename = `${ts}_${sceneSlug}${frameSuffix}_${entry.provider}_${status}.md`;

    const lines: string[] = [];

    // Header
    lines.push(`# Génération Image Scène — ${ts}`);
    lines.push('');
    lines.push(
      `**Scène :** \`${entry.sceneId ?? '—'}\` | **Provider :** \`${entry.provider}\` | **Modèle :** \`${entry.model}\` | **Frame :** ${entry.frame ?? '—'} | **Aspect :** ${entry.input.aspectRatio ?? '9:16'}`,
    );
    lines.push(
      `**User :** \`${entry.userId ?? '—'}\` | **Series :** \`${entry.seriesId ?? '—'}\` | **Trace :** \`${entry.traceId ?? '—'}\` | **Durée :** ${entry.durationMs}ms`,
    );
    lines.push('');
    lines.push('---');
    lines.push('');

    // References — c'est typiquement là que la consistance se joue
    lines.push(`## Références (${entry.input.references.length}) — ordre = image_1, image_2, …`);
    lines.push('');

    if (entry.input.references.length === 0) {
      lines.push(
        '> ⚠️ **Aucune référence passée au modèle** — la consistance personnage est impossible sans image de référence.',
      );
    } else {
      entry.input.references.forEach((ref, i) => {
        lines.push(`### image_${i + 1} — ${ref.label} (${refKindBadge(ref.kind)})`);
        lines.push('');
        lines.push(`- **Description :** ${orDash(ref.description)}`);
        lines.push(`- **Image :** ${summarizeImageUrl(ref.imageUrl)}`);
        lines.push('');
      });
    }

    lines.push('---');
    lines.push('');

    // Prompt — verbatim, c'est ce que Gemini reçoit
    lines.push('## Prompt final (envoyé à Gemini, verbatim)');
    lines.push('');
    lines.push(fence(entry.input.prompt));
    lines.push('');
    lines.push(`**Chars :** ${entry.input.prompt.length}`);
    lines.push('');

    if (entry.input.hint?.trim()) {
      lines.push('## Hint utilisateur');
      lines.push('');
      lines.push(fence(entry.input.hint));
      lines.push('');
    }

    lines.push('---');
    lines.push('');

    // Résultat
    lines.push('## Résultat');
    lines.push('');
    if (entry.error) {
      lines.push(`- **Status :** ❌ ERROR`);
      lines.push(`- **Message :** ${orDash(entry.error.message)}`);
      lines.push(`- **Cause :** ${orDash(entry.error.cause ?? null)}`);
      if (entry.error.httpStatus != null) {
        lines.push(`- **HTTP :** \`${entry.error.httpStatus}\``);
      }
    } else if (entry.result) {
      lines.push(`- **Status :** ✅ OK`);
      lines.push(`- **Image :** ${summarizeImageUrl(entry.result.imageUrl)}`);
      if (entry.result.notes) {
        lines.push(`- **Notes :** ${entry.result.notes}`);
      }
    }
    lines.push('');

    await writeFile(join(dir, filename), lines.join('\n'), 'utf-8');
  } catch (e) {
    console.error('[scene-image-log] Échec écriture log de génération image :', e);
  }
}

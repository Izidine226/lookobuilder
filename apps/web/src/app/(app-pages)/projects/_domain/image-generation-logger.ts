/**
 * Audit logger for image generation & editing.
 *
 * Writes one Markdown file per call to `logs/image-generations/`
 * (or $IMAGE_GEN_LOG_DIR). Called from Nano Banana / OpenAI providers
 * after the prompt is assembled — captures the exact multimodal payload
 * the model receives (prompt text, refs attached vs dropped, parts order).
 *
 * Never throws — logging must not break image generation.
 */

import 'server-only';

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ImageGenAuditContext {
  sceneId: string;
  operation:
    | 'phase1-generate'
    | 'phase1-bulk'
    | 'edit'
    | 'edit-scratch'
    | 'keyframe-compose';
  frame?: 'start' | 'end';
  variantIndex?: number;
  editorId?: string;
  /** Omni prompt in French (phase1 only). */
  omniPromptFr?: string;
  omniPromptEn?: string;
  hintFr?: string;
  hintEn?: string;
  /** Compiled instruction (edit flows). */
  instruction?: string;
  ignoreSource?: boolean;
  sourceUrl?: string;
  userRefsCount?: number;
  autoRefsCount?: number;
}

export interface ImageGenRefLog {
  label: string;
  kind?: string;
  role?: string;
  description?: string;
  imageUrl: string;
  attached: boolean;
  /** 1-based slot in the multimodal sequence (text = not numbered). */
  imageSlot?: number;
}

export interface ImageGenLogEntry {
  auditContext?: ImageGenAuditContext;
  provider: string;
  model?: string;
  /** Full prompt / instruction text sent to the model API. */
  modelPrompt: string;
  sourceImageUrl?: string;
  refs: ImageGenRefLog[];
  refsRequested: number;
  refsAttached: number;
  /** Human-readable summary of multimodal parts (text + images). */
  partsSummary: string[];
  aspectRatio?: string;
  success: boolean;
  error?: string;
  finishReason?: string;
  outputImageUrl?: string;
  /** OpenAI-only metadata (no image blobs). */
  openAIMeta?: { model: string; size: string; endpoint: string };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function logDir(): string {
  return (
    process.env.IMAGE_GEN_LOG_DIR ??
    join(process.cwd(), 'logs', 'image-generations')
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

function redactUrl(url: string): string {
  if (!url) return '—';
  if (url.startsWith('data:')) {
    const mime = url.match(/^data:([^;]+)/)?.[1] ?? 'unknown';
    return `<data-url ${mime} ${url.length} chars>`;
  }
  return url;
}

function orDash(value: string | null | undefined): string {
  return value?.trim() ? value.trim() : '—';
}

// ---------------------------------------------------------------------------
// logImageGeneration
// ---------------------------------------------------------------------------

export async function logImageGeneration(
  entry: ImageGenLogEntry,
): Promise<void> {
  try {
    const dir = logDir();
    await ensureDir(dir);

    const ts = fileTimestamp();
    const ctx = entry.auditContext;
    const sceneStub = ctx?.sceneId?.slice(0, 8) ?? 'unknown';
    const op = ctx?.operation ?? 'generate';
    const variantSuffix =
      ctx?.variantIndex !== undefined ? `_v${ctx.variantIndex}` : '';
    const filename = `${ts}_${sceneStub}_${op}_${entry.provider}${variantSuffix}.md`;

    const lines: string[] = [];

    // Header
    lines.push(`# Génération Image — ${ts}`);
    lines.push('');
    lines.push(
      [
        ctx?.sceneId ? `**Scène :** \`${ctx.sceneId}\`` : null,
        `**Provider :** \`${entry.provider}\``,
        entry.model ? `**Modèle :** \`${entry.model}\`` : null,
        ctx?.operation ? `**Opération :** \`${ctx.operation}\`` : null,
        ctx?.frame ? `**Frame :** \`${ctx.frame}\`` : null,
        ctx?.variantIndex !== undefined
          ? `**Variante :** ${ctx.variantIndex + 1}`
          : null,
        ctx?.editorId ? `**Editor demandé :** \`${ctx.editorId}\`` : null,
        entry.aspectRatio ? `**Ratio :** ${entry.aspectRatio}` : null,
      ]
        .filter(Boolean)
        .join(' | '),
    );
    lines.push('');
    lines.push('---');
    lines.push('');

    // Pipeline context (from action)
    if (ctx) {
      lines.push('## Contexte pipeline (avant provider)');
      lines.push('');

      if (ctx.omniPromptFr) {
        lines.push('### Omni prompt FR (brut)');
        lines.push('');
        lines.push(fence(ctx.omniPromptFr));
        lines.push('');
      }
      if (ctx.omniPromptEn) {
        lines.push('### Omni prompt EN (traduit)');
        lines.push('');
        lines.push(fence(ctx.omniPromptEn));
        lines.push('');
      }
      if (ctx.hintFr) {
        lines.push('### Hint utilisateur FR');
        lines.push('');
        lines.push(fence(ctx.hintFr));
        lines.push('');
      }
      if (ctx.hintEn) {
        lines.push('### Hint utilisateur EN (traduit)');
        lines.push('');
        lines.push(fence(ctx.hintEn));
        lines.push('');
      }
      if (ctx.instruction) {
        lines.push('### Instruction compilée (edit)');
        lines.push('');
        lines.push(fence(ctx.instruction));
        lines.push('');
      }
      if (ctx.sourceUrl) {
        lines.push(`- **Image source :** ${redactUrl(ctx.sourceUrl)}`);
      }
      if (ctx.ignoreSource !== undefined) {
        lines.push(`- **Ignorer source :** ${ctx.ignoreSource}`);
      }
      if (ctx.userRefsCount !== undefined) {
        lines.push(`- **Refs utilisateur :** ${ctx.userRefsCount}`);
      }
      if (ctx.autoRefsCount !== undefined) {
        lines.push(`- **Refs auto-injectées :** ${ctx.autoRefsCount}`);
      }
      lines.push('');
      lines.push('---');
      lines.push('');
    }

    // References
    lines.push(
      `## Références (${entry.refsRequested} demandées, ${entry.refsAttached} attachées au modèle)`,
    );
    lines.push('');

    if (entry.refs.length === 0 && !entry.sourceImageUrl) {
      lines.push('_Aucune image de référence — génération texte seul._');
    } else {
      if (entry.sourceImageUrl) {
        lines.push(
          `- **Image 1 (source/canvas) :** ${redactUrl(entry.sourceImageUrl)}`,
        );
        lines.push('');
      }
      if (entry.refs.length > 0) {
        lines.push('| Slot | Label | Kind | Role | Attachée | URL |');
        lines.push('|------|-------|------|------|----------|-----|');
        for (const r of entry.refs) {
          const slot = r.imageSlot ? `Image ${r.imageSlot}` : '—';
          const attached = r.attached ? '✅ oui' : '❌ NON';
          lines.push(
            `| ${slot} | ${r.label} | ${orDash(r.kind)} | ${orDash(r.role)} | ${attached} | ${redactUrl(r.imageUrl)} |`,
          );
        }
        lines.push('');
        const dropped = entry.refs.filter((r) => !r.attached);
        if (dropped.length > 0) {
          lines.push(
            `> ⚠️ ${dropped.length} référence(s) droppée(s) — URL illisible côté serveur : ${dropped.map((r) => r.label).join(', ')}`,
          );
          lines.push('');
        }
      }
    }

    lines.push('---');
    lines.push('');

    // Multimodal parts
    lines.push('## Parts multimodaux (ordre envoyé au modèle)');
    lines.push('');
    for (const p of entry.partsSummary) {
      lines.push(`- ${p}`);
    }
    lines.push('');
    lines.push('---');
    lines.push('');

    // Full prompt
    lines.push('## Prompt complet envoyé au modèle');
    lines.push('');
    lines.push(fence(entry.modelPrompt));
    lines.push('');

    if (entry.openAIMeta) {
      lines.push('---');
      lines.push('');
      lines.push('## OpenAI — métadonnées requête');
      lines.push('');
      lines.push(`- **Endpoint :** \`${entry.openAIMeta.endpoint}\``);
      lines.push(`- **Model :** \`${entry.openAIMeta.model}\``);
      lines.push(`- **Size :** \`${entry.openAIMeta.size}\``);
      lines.push('');
    }

    lines.push('---');
    lines.push('');

    // Result
    lines.push('## Résultat');
    lines.push('');
    lines.push(`- **Succès :** ${entry.success ? '✅ oui' : '❌ non'}`);
    lines.push(`- **Finish reason :** ${orDash(entry.finishReason)}`);
    lines.push(`- **Erreur :** ${orDash(entry.error)}`);
    if (entry.outputImageUrl) {
      lines.push(`- **Image sortie :** ${redactUrl(entry.outputImageUrl)}`);
    }
    lines.push('');

    await writeFile(join(dir, filename), lines.join('\n'), 'utf-8');
  } catch (e) {
    console.error('[image-log] Échec écriture log de génération image :', e);
  }
}

/**
 * Scene compiler — entry point.
 *
 * Pure function. No I/O, no React, no provider knowledge. Given a raw scene
 * plus the project catalog, produces a CompiledScene IR.
 *
 * Contract:
 *   - @Label mentions matching a catalog entry (case-insensitive, Unicode
 *     word-boundary aware) are replaced with `{{ref:<refId>}}` tokens in
 *     all three text fields.
 *   - References are listed in order of first appearance across
 *     action ∥ actionPlan ∥ dialogue.
 *   - Unresolved @Mentions produce warnings, not errors.
 *   - Characters/locations referenced without an imageUrl produce a warning.
 */

import type {
  CompiledScene,
  CompilerCharacter,
  CompilerLocation,
  RefKind,
  ResolvedReference,
  SceneCompilerInput,
} from './types';
import { REF_TOKEN } from './types';

export type {
  CompiledScene,
  CompilerCharacter,
  CompilerLocation,
  RefKind,
  ResolvedReference,
  SceneCompilerInput,
  SceneContext,
} from './types';
export { REF_TOKEN, REF_TOKEN_REGEX } from './types';

interface CatalogEntry {
  refId: string;
  kind: RefKind;
  label: string;
  description: string;
  imageUrl: string | null;
}

export function compileScene(input: SceneCompilerInput): CompiledScene {
  const warnings: string[] = [];

  // 1. Flatten catalog. Longest names first so "Anna Maria" wins over "Anna"
  //    in the matching pass.
  const catalog: CatalogEntry[] = [
    ...input.characters.map<CatalogEntry>((c) => ({
      refId: c.id,
      kind: 'character',
      label: c.name,
      description: c.description,
      imageUrl: c.imageUrl,
    })),
    ...input.locations.map<CatalogEntry>((l) => ({
      refId: l.id,
      kind: 'location',
      label: l.name,
      description: l.description,
      imageUrl: l.imageUrl,
    })),
  ].filter((e) => e.label.trim().length > 0);

  const sortedByLen = [...catalog].sort((a, b) => b.label.length - a.label.length);

  // 2. Scan all text to find first-appearance position of each catalog entry.
  //    We respect Unicode word boundaries via lookarounds — "Sam" does NOT
  //    match inside "samedi" or "Samuel".
  const haystackParts = [input.action, input.actionPlan ?? '', input.dialogue];
  const combined = haystackParts.join('\n');

  const firstSeen = new Map<string, number>();
  for (const entry of sortedByLen) {
    const re = nameRegex(entry.label);
    const m = re.exec(combined);
    if (m) firstSeen.set(entry.refId, m.index);
  }

  // 3. Build the ordered reference list.
  const references: ResolvedReference[] = [...firstSeen.entries()]
    .map(([refId, firstSeenAt]) => {
      const entry = catalog.find((c) => c.refId === refId)!;
      return { ...entry, firstSeenAt };
    })
    .sort((a, b) => a.firstSeenAt - b.firstSeenAt);

  // 4. Warn for missing photos on resolved references.
  for (const ref of references) {
    if (!ref.imageUrl) {
      warnings.push(
        `${ref.label} n'a pas de photo de référence — l'identité visuelle ne sera pas garantie.`,
      );
    }
  }

  // 5. Substitute @Label (and bare Label) → {{ref:<refId>}} in each text.
  //    We do the substitution length-sorted so multi-word names win first.
  const substitute = (text: string): string => {
    let out = text;
    for (const entry of sortedByLen) {
      if (!firstSeen.has(entry.refId)) continue;
      const token = REF_TOKEN(entry.refId);
      // Match optional @ prefix + the exact label with Unicode word boundary.
      const safe = escapeForRegex(entry.label);
      out = out.replace(
        new RegExp(
          `(?<![\\p{L}\\p{N}_])@?${safe}(?![\\p{L}\\p{N}_])`,
          'giu',
        ),
        token,
      );
    }
    return out;
  };

  // 6. Substitute first so we can detect orphan @mentions on what's LEFT.
  //    Anything still prefixed by @ in the substituted text is a mention
  //    that did not resolve to any catalog entry.
  const substituted = {
    action: substitute(input.action),
    dialogue: substitute(input.dialogue),
    actionPlan: substitute(input.actionPlan ?? ''),
  };
  const remaining = [substituted.action, substituted.actionPlan, substituted.dialogue].join('\n');
  const orphanRegex = /@([\p{L}][\p{L}\p{N}_'\-]*)/giu;
  const unresolved = new Set<string>();
  for (const m of remaining.matchAll(orphanRegex)) {
    const raw = m[1].trim();
    if (raw) unresolved.add(raw);
  }
  for (const name of unresolved) {
    warnings.push(
      `@${name} ne correspond à aucun personnage ou lieu du projet — vérifie l'orthographe ou ajoute-le à la bibliothèque.`,
    );
  }

  return {
    action: substituted.action,
    dialogue: substituted.dialogue,
    actionPlan: substituted.actionPlan,
    references,
    style: input.style,
    context: input.context,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function escapeForRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Unicode-aware word-boundary match. Accepts an optional `@` prefix so both
 * `@Marie` and `Marie` resolve to the same reference.
 */
function nameRegex(label: string): RegExp {
  const safe = escapeForRegex(label);
  return new RegExp(`(?<![\\p{L}\\p{N}_])@?${safe}(?![\\p{L}\\p{N}_])`, 'giu');
}

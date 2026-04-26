/**
 * Pure function : find the best place to cut a too-long dialogue so each
 * resulting segment fits inside Kling's 15s ceiling.
 *
 * "Best" cut = at a line boundary (never mid-utterance). We accumulate
 * syllables greedily until adding the next line would exceed the budget,
 * then we cut there. Edge cases:
 *
 *   - Single super-long line that already exceeds the budget : we cut
 *     after that line anyway — at least subsequent lines go to the next
 *     segment. The user has to manually trim that line.
 *   - Dialogue that fits everything : returns null (no split needed).
 *   - Empty dialogue : returns null.
 */

import { countFrenchSyllables } from './dialogue-duration';

/** Syllables a Kling-v3 audio track can comfortably deliver per duration. */
export const SYLLABLE_BUDGET = {
  5: 22, // ~5s @ 4.8 syl/s with 0.5s slack
  10: 46,
  15: 70,
} as const;

export interface SplitResult {
  /** Lines belonging to the first (kept) segment. */
  firstLines: string[];
  /** Lines belonging to the new (continuation) segment. */
  rest: string[];
  /** Syllable count of the first segment for UI display. */
  firstSyllables: number;
  /** Syllable count of the rest for UI display. */
  restSyllables: number;
}

/**
 * Returns null when the dialogue already fits the budget — no split needed.
 * Otherwise returns the two halves.
 */
export function findSplitPoint(
  dialogue: string,
  /** Max syllables in the FIRST segment. Default = 15s ceiling. */
  budget: number = SYLLABLE_BUDGET[15],
): SplitResult | null {
  const lines = dialogue
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) return null;

  const lineSyllables = lines.map((line) => {
    const stripped = line.replace(/^[^—–\-]+?\s*[—–\-]\s*/, '').trim();
    let total = 0;
    for (const token of stripped.split(/\s+/).filter(Boolean)) {
      total += countFrenchSyllables(token);
    }
    return total;
  });

  const totalSyllables = lineSyllables.reduce((a, b) => a + b, 0);
  if (totalSyllables <= budget) return null;

  // Greedy fit on the first segment. Cut just before the line that
  // would push us past the budget. Always keep at least one line in
  // each segment (so we don't end up with an empty first half).
  let runningSyllables = 0;
  let cutIndex = 0;
  for (let i = 0; i < lines.length; i++) {
    const next = runningSyllables + lineSyllables[i];
    // Reserve at least one line for the rest by stopping before the last.
    if (next > budget && i > 0) {
      cutIndex = i;
      break;
    }
    runningSyllables = next;
    cutIndex = i + 1;
  }

  // Pathological: first single line already exceeds budget. Cut after it
  // so at least subsequent lines move to the continuation.
  if (cutIndex === 0) cutIndex = 1;
  if (cutIndex >= lines.length) return null;

  const firstLines = lines.slice(0, cutIndex);
  const rest = lines.slice(cutIndex);

  return {
    firstLines,
    rest,
    firstSyllables: lineSyllables.slice(0, cutIndex).reduce((a, b) => a + b, 0),
    restSyllables: lineSyllables.slice(cutIndex).reduce((a, b) => a + b, 0),
  };
}

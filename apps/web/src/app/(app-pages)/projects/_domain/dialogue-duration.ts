/**
 * Pure function : approximate the spoken duration of a French dialogue.
 *
 * Why this exists: Kling generates videos of a FIXED duration (3-15s).
 * If the dialogue is too long for that window, the audio gets cut mid-
 * sentence. We estimate up-front so the UI can either suggest a longer
 * duration or warn the user.
 *
 * Method: SYLLABLE counting (not words). Speech timing is governed by
 * syllables, not words — "anticonstitutionnellement" is 1 word but 9
 * syllables; "j'ai vu" is 3 words but 3 syllables. Word-based estimates
 * routinely under-shoot polysyllabic French dialogue and over-shoot
 * staccato phrasings. Native French speech runs ~5-6 syllables/sec in
 * natural delivery; we use 4.8 to leave a safety margin against
 * truncation in the Kling output.
 */

export interface DurationEstimate {
  /** Total spoken syllables detected. */
  syllables: number;
  /** Total spoken words (kept for display). */
  words: number;
  /** Recommended Kling duration (5, 10, 15) — the smallest that fits. */
  recommendedSeconds: number;
  /** Raw estimate (no clamping). */
  estimatedSeconds: number;
  /** Number of dialogue lines. */
  lineCount: number;
}

const SYLLABLES_PER_SECOND = 4.8;
/** Inter-line breath. We add a tiny pause between speakers / lines. */
const LINE_PAUSE_SECONDS = 0.3;
/** Discrete durations Kling accepts well in our pipeline. */
export const KLING_DURATIONS = [5, 10, 15] as const;

export function estimateDialogueDuration(dialogue: string): DurationEstimate {
  const lines = dialogue
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let syllables = 0;
  let words = 0;
  for (const line of lines) {
    // Strip speaker prefix: "Marie — Tu es là ?" → "Tu es là ?"
    const stripped = line.replace(/^[^—–\-]+?\s*[—–\-]\s*/, '').trim();
    const tokens = stripped.split(/\s+/).filter(Boolean);
    words += tokens.length;
    for (const token of tokens) {
      syllables += countFrenchSyllables(token);
    }
  }

  const speakingTime = syllables / SYLLABLES_PER_SECOND;
  const pauseTime = Math.max(lines.length - 1, 0) * LINE_PAUSE_SECONDS;
  const estimatedSeconds = Math.ceil(speakingTime + pauseTime);

  // Pick the smallest Kling duration that fits, defaulting to the
  // largest when the estimate exceeds it (the dialogue won't fully fit
  // but 15s is the longest the v3 endpoint accepts).
  const recommendedSeconds =
    KLING_DURATIONS.find((d) => d >= estimatedSeconds) ??
    KLING_DURATIONS[KLING_DURATIONS.length - 1];

  return {
    syllables,
    words,
    estimatedSeconds,
    recommendedSeconds,
    lineCount: lines.length,
  };
}

/**
 * Approximate French syllable count for one token.
 *
 * Algorithm (good enough for timing, not linguistically perfect):
 *   1. Lowercase + strip non-letter chars (keeps accents).
 *   2. Count contiguous vowel groups as one syllable each. Treats
 *      common French diphthongs (ai / au / eau / oi / ui / ou …) as a
 *      single syllable since they collapse phonetically.
 *   3. Drop a final 'e' / 'es' / 'ent' (ent only after a vowel) — these
 *      endings are mute in spoken French.
 *   4. Floor at 1 — every non-empty word is at least one syllable.
 */
export function countFrenchSyllables(rawWord: string): number {
  const word = rawWord
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^a-zàâäéèêëîïôöùûüÿñç]/g, '');
  if (!word) return 0;

  // 1. Drop silent terminal 'e' / 'es' / 'ent' if preceded by another vowel
  //    or consonant cluster — covers vast majority of French muets.
  let stem = word;
  if (/[a-zàâäéèêëîïôöùûüÿñç]ent$/.test(stem)) {
    stem = stem.slice(0, -3);
  } else if (stem.endsWith('es') && stem.length > 2) {
    stem = stem.slice(0, -2);
  } else if (stem.endsWith('e') && stem.length > 1) {
    stem = stem.slice(0, -1);
  }

  // 2. Count vowel groups. Diphthongs already collapse because they're a
  //    contiguous vowel run.
  const matches = stem.match(/[aàâäeéèêëiîïoôöuùûüyÿ]+/g);
  const groups = matches ? matches.length : 0;
  return Math.max(groups, 1);
}

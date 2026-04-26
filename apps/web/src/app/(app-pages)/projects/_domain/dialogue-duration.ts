/**
 * Pure function : approximate the spoken duration of a French dialogue.
 *
 * Why this exists: Kling generates videos of a FIXED duration (3-15s).
 * If the dialogue is too long for that window, the audio gets cut mid-
 * sentence. We estimate up-front so the UI can either suggest a longer
 * duration or warn the user.
 *
 * Heuristic: average French speech rate is ~150 words/min ≈ 2.5 words/s
 * including natural pauses. We use 2.3 to be slightly conservative
 * (better safe than truncated). Speaker prefixes ("Marie — ") are
 * stripped so we count actual spoken words.
 */

export interface DurationEstimate {
  /** Total spoken words detected. */
  words: number;
  /** Recommended Kling duration (5, 10) — the smallest that fits. */
  recommendedSeconds: number;
  /** Raw estimate (no clamping). */
  estimatedSeconds: number;
  /** Number of dialogue lines. */
  lineCount: number;
}

const WORDS_PER_SECOND = 2.3;
/** Inter-line breath. We add a tiny pause between speakers / lines. */
const LINE_PAUSE_SECONDS = 0.3;
/** Discrete durations Kling accepts well in our pipeline. */
const KLING_DURATIONS = [5, 10] as const;

export function estimateDialogueDuration(dialogue: string): DurationEstimate {
  const lines = dialogue
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let words = 0;
  for (const line of lines) {
    // Strip speaker prefix: "Marie — Tu es là ?" → "Tu es là ?"
    const stripped = line.replace(/^[^—–\-]+?\s*[—–\-]\s*/, '').trim();
    words += stripped.split(/\s+/).filter(Boolean).length;
  }

  const speakingTime = words / WORDS_PER_SECOND;
  const pauseTime = Math.max(lines.length - 1, 0) * LINE_PAUSE_SECONDS;
  const estimatedSeconds = Math.ceil(speakingTime + pauseTime);

  // Pick the smallest Kling duration that fits, defaulting to 10 when
  // the estimate exceeds the largest discrete value (the dialogue won't
  // fully fit but 10s is the longest typical option for v3 with audio).
  const recommendedSeconds =
    KLING_DURATIONS.find((d) => d >= estimatedSeconds) ??
    KLING_DURATIONS[KLING_DURATIONS.length - 1];

  return {
    words,
    estimatedSeconds,
    recommendedSeconds,
    lineCount: lines.length,
  };
}

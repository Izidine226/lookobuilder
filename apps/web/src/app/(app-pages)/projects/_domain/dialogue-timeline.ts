/**
 * Pure function : turn a free-form dialogue into a strict timeline of
 * sequential speaker turns with explicit start/end timestamps.
 *
 * Why this exists: without a temporal structure, Kling can synthesize
 * multiple voices simultaneously (the user reported "ils parlent en
 * même temps"). A timeline with explicit non-overlapping windows
 * forces the model to respect turn-taking.
 *
 * Allocation strategy:
 *   - Per-turn duration = syllable_count / 4.8  (natural French rate)
 *   - + a 0.3 s breath pause between turns
 *   - Scaled proportionally to fit the target total duration so the
 *     last reply doesn't get clipped.
 *
 * The output is consumed both by:
 *   - the freeform Kling prompt (text rendering of the timeline) so
 *     the model has explicit time anchors, and
 *   - the Kling multi_shot mode where each turn becomes a beat.
 */

import { countFrenchSyllables } from './dialogue-duration';

const SYLLABLES_PER_SECOND = 4.8;
const BREATH_PAUSE_SECONDS = 0.3;
/** Minimum window per turn so very short lines don't get crushed. */
const MIN_TURN_SECONDS = 1.5;

export interface DialogueTurn {
  /** Index in the dialogue (0-based). */
  index: number;
  /** Speaker name as parsed from the line, or null for unknown. */
  speaker: string | null;
  /** Pure utterance, speaker prefix stripped. */
  utterance: string;
  /** Syllable count used for the proportional allocation. */
  syllables: number;
  /** Start time within the scene, in seconds (rounded to 1 decimal). */
  startSeconds: number;
  /** End time within the scene, in seconds (rounded to 1 decimal). */
  endSeconds: number;
}

export interface DialogueTimeline {
  turns: DialogueTurn[];
  /** Total duration consumed by the timeline (matches input target). */
  totalSeconds: number;
}

/**
 * Build a non-overlapping timeline from raw dialogue text and a target
 * total duration (matches the Kling --duration the caller selected).
 */
export function buildDialogueTimeline(
  dialogue: string,
  targetSeconds: number,
): DialogueTimeline | null {
  const lines = dialogue
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return null;

  // Parse each line into speaker + utterance.
  const parsed = lines.map((line, i) => {
    const m = line.match(/^([^—–\-]+?)\s*[—–\-]\s*(.+)$/);
    const speaker = m ? m[1].trim() : null;
    const utterance = (m ? m[2] : line).trim().replace(/^["«]|["»]$/g, '');
    const syllables = utterance
      .split(/\s+/)
      .filter(Boolean)
      .reduce((acc, tok) => acc + countFrenchSyllables(tok), 0);
    return { index: i, speaker, utterance, syllables };
  });

  // Raw duration per turn (speaking time + breath pause for spacing).
  const breathTotal = (parsed.length - 1) * BREATH_PAUSE_SECONDS;
  const speakingBudget = Math.max(targetSeconds - breathTotal, 1);
  const totalSyllables = parsed.reduce((acc, t) => acc + t.syllables, 0) || 1;

  const rawDurations = parsed.map((t) =>
    Math.max(
      MIN_TURN_SECONDS,
      (t.syllables / totalSyllables) * speakingBudget,
    ),
  );

  // Scale all durations proportionally so they fit (after MIN_TURN clamp,
  // the sum may overshoot the budget — re-normalize).
  const sumRaw = rawDurations.reduce((a, b) => a + b, 0);
  const scale = sumRaw > 0 ? speakingBudget / sumRaw : 1;
  const speakingDurations = rawDurations.map((d) => d * scale);

  // Walk forward, allocate windows.
  const turns: DialogueTurn[] = [];
  let cursor = 0;
  parsed.forEach((t, i) => {
    const start = cursor;
    const dur = speakingDurations[i];
    const end = start + dur;
    turns.push({
      index: t.index,
      speaker: t.speaker,
      utterance: t.utterance,
      syllables: t.syllables,
      startSeconds: round1(start),
      endSeconds: round1(end),
    });
    cursor = end + BREATH_PAUSE_SECONDS;
  });

  return { turns, totalSeconds: targetSeconds };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Render a timeline as plain text for inclusion in the Kling prompt.
 * Format chosen to be unambiguous to the model:
 *
 *   Strict speaking timeline (only one speaker at a time, no overlap):
 *   - 0.0s–2.3s : Marie says: "Tu es là ?"
 *   - 2.6s–4.8s : Paul replies: "Depuis 20 minutes."
 *   - …
 *
 * The model treats this as a temporal score rather than a free-form list.
 */
export function renderTimelinePrompt(timeline: DialogueTimeline): string {
  const lines = timeline.turns.map((t) => {
    const speakerLabel = t.speaker ? t.speaker : 'Voice-over';
    const verb =
      t.index === 0
        ? 'speaks'
        : t.speaker
          ? 'replies'
          : 'continues';
    return `- ${t.startSeconds}s–${t.endSeconds}s : ${speakerLabel} ${verb}: "${t.utterance}"`;
  });
  return [
    `Strict speaking timeline (${timeline.totalSeconds}s total). One speaker at a time. NEVER overlap voices. Respect each window:`,
    ...lines,
    'After the final window, no more speech.',
  ].join('\n');
}

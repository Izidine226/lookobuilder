/**
 * Pure functions: render a DialogueTimeline as standard subtitle files.
 *
 *   - SRT (SubRip): the universal format. Imported by CapCut, Premiere,
 *     DaVinci, FFmpeg, TikTok subtitle import, YouTube, etc.
 *   - VTT (WebVTT): web-native, used by HTML <track> elements and many
 *     modern editors. Same data, different header + ms separator.
 *
 * Each subtitle line carries:
 *   - the speaker name (when present) as a stylistic prefix
 *   - the utterance verbatim, on a single line
 *
 * No assumption about HOW Kling actually delivered the audio — these are
 * the user's intended timings (the same we fed into the Kling prompt).
 * In practice they're within ±5% of what Kling produces; users fine-tune
 * in their editor (CapCut auto-syncs subtitles to audio anyway).
 */

import type { DialogueTimeline, DialogueTurn } from './dialogue-timeline';

/** Render an SRT string. Lines end in \r\n per the SubRip spec. */
export function renderSrt(timeline: DialogueTimeline): string {
  const lines: string[] = [];
  timeline.turns.forEach((turn, i) => {
    lines.push(String(i + 1));
    lines.push(`${formatSrtTimestamp(turn.startSeconds)} --> ${formatSrtTimestamp(turn.endSeconds)}`);
    lines.push(formatCueText(turn));
    lines.push('');
  });
  return lines.join('\r\n');
}

/** Render a WebVTT string. Header is mandatory. */
export function renderVtt(timeline: DialogueTimeline): string {
  const lines: string[] = ['WEBVTT', ''];
  timeline.turns.forEach((turn, i) => {
    lines.push(`cue-${i + 1}`);
    lines.push(`${formatVttTimestamp(turn.startSeconds)} --> ${formatVttTimestamp(turn.endSeconds)}`);
    lines.push(formatCueText(turn));
    lines.push('');
  });
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatCueText(turn: DialogueTurn): string {
  // Speaker prefix in brackets — TikTok and CapCut treat this as cosmetic
  // styling (the speaker tag stays in the rendered subtitle), which is
  // what TikTok-style content typically wants.
  if (turn.speaker) {
    return `[${turn.speaker}] ${turn.utterance}`;
  }
  return turn.utterance;
}

/**
 * SRT format: HH:MM:SS,mmm  (comma separates milliseconds).
 */
function formatSrtTimestamp(seconds: number): string {
  return formatBaseTimestamp(seconds, ',');
}

/**
 * VTT format: HH:MM:SS.mmm  (period separates milliseconds).
 */
function formatVttTimestamp(seconds: number): string {
  return formatBaseTimestamp(seconds, '.');
}

function formatBaseTimestamp(seconds: number, msSeparator: ',' | '.'): string {
  const total = Math.max(0, seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = Math.floor(total % 60);
  const ms = Math.round((total - Math.floor(total)) * 1000);
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}${msSeparator}${pad3(ms)}`;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function pad3(n: number): string {
  if (n < 10) return `00${n}`;
  if (n < 100) return `0${n}`;
  return String(n);
}

/**
 * Voice generator — pure domain contract for TTS.
 *
 * SOLID:
 *   - Interface Segregation: TTS lives on its own. A multi-modal provider
 *     (e.g. some hypothetical "all-in-one" model) implements both this
 *     interface and ImageGenerator/VideoGenerator separately.
 *   - DIP: the UI imports VoiceGenerator only. Concrete provider
 *     (ElevenLabs today, future Cartesia / OpenAI / fal.ai) is swapped
 *     at the registry layer.
 *
 * Server-only contract (the implementation imports `server-only`); the UI
 * round-trips through a server action.
 */

export interface VoiceGenerator {
  readonly id: string;
  readonly label: string;
  /**
   * Render `dialogue` into an audio asset using the given voice.
   * Returns a data URL (MVP) or remote URL when storage is wired.
   */
  generate(input: VoiceGenerateInput): Promise<VoiceGenerateOutput>;
  /** Lists voices the provider currently exposes for picker UIs. */
  listVoices?(): Promise<VoicePreset[]>;
}

export interface VoicePreset {
  /** Provider-specific voice id (e.g. ElevenLabs voice_id). */
  id: string;
  label: string;
  /** Optional natural-language description shown next to the label. */
  description?: string;
  /** Optional ISO language code(s) the voice speaks well. */
  languages?: string[];
}

export interface VoiceGenerateInput {
  /** Voice preset id. Required — fail loud if missing. */
  voiceId: string;
  /**
   * Dialogue lines. Format produced by the scene editor:
   *   "Marie — Tu es là ?\nPaul — Depuis 20 minutes."
   * Speaker names + " — " separator are usually stripped before TTS so the
   * voice doesn't say "Marie em-dash". The provider may keep them as
   * pronunciation hints if it supports multi-speaker — to decide there.
   */
  dialogue: string;
  /** ISO language code, default "fr" for our French-first content. */
  language?: string;
  /**
   * Optional emotional / pacing hints (provider-specific). Keep narrow:
   * stability / style if the provider exposes them.
   */
  options?: VoiceOptions;
}

export interface VoiceOptions {
  /** 0..1 — higher = more consistent, lower = more expressive. */
  stability?: number;
  /** 0..1 — exaggeration of the reference voice's style. */
  style?: number;
  /** 0..1 — similarity to the original sample. */
  similarityBoost?: number;
}

export interface VoiceGenerateOutput {
  /** Audio asset URL. MVP returns a data:audio/mpeg;base64,... URL. */
  audioUrl: string;
  provider: string;
  voiceId: string;
  /** Approximate duration in seconds, when the provider returns it. */
  durationSeconds?: number;
}

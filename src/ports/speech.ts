/**
 * Speech port: what the device can say, hear and record for the language courses (docs/LANGUAGES.md §3.9, §6.8; the
 * browser's own speech services, no server and no key).
 *
 *  • voices / onVoicesChanged — the voices of the device (some browsers fill the list only after a while).
 *  • utter — ONE attempt to say a text with a voice (by name) or with the language only; it resolves when it ended, was
 *    interrupted, or failed (never started within startMs: code ''). The caller (src/features/languages/application/speech.ts)
 *    decides on the next attempt. `cancelFirst` stops what is speaking and waits a moment before this one (some engines
 *    drop an utterance queued right after cancel()).
 *  • record — a recording kept in memory (an object URL), never stored or sent.
 *  • recognize — one phrase heard by the device's recognizer: its alternatives (an error carries the recognizer's code:
 *    no-speech, not-allowed, audio-capture, no-recognition …).
 * Nothing vendor- or DOM-specific crosses the port: a voice is its name and language tag.
 */
import type { AsyncResult } from '../kernel/result.ts';
import type { Unsubscribe } from './common.ts';

/** A voice of the device (a type, not an interface: the course's voice choice reads it as a plain record). */
export type VoiceInfo = {
  readonly name: string;
  /** its BCP 47 tag (de-DE) */
  readonly lang: string;
  readonly localService?: boolean;
  readonly default?: boolean;
};

/** What this device can do now. */
export interface SpeechCapabilities {
  /** speech synthesis */
  readonly synth: boolean;
  /** a microphone recording (getUserMedia + MediaRecorder) */
  readonly record: boolean;
  /** speech recognition */
  readonly recognize: boolean;
}

export interface Utterance {
  readonly text: string;
  /** the language tag the engine is told */
  readonly tag: string;
  /** a voice by name; null: the engine picks one for the tag */
  readonly voice: string | null;
  /** 1 normal, below 1 slower */
  readonly rate: number;
  /** stop what is speaking first and wait a moment (a retry, or a click while speaking) */
  readonly cancelFirst?: boolean;
}

/** How one attempt ended: said (or interrupted by the learner), or failed with the engine's code ('' = never started). */
export type UtterOutcome = { readonly ok: true } | { readonly ok: false; readonly code: string };

/** A finished recording: an address the page can play, until it is released. */
export interface RecordingClip {
  readonly url: string;
  readonly type: string;
  release(): void;
}

/** A recording that is running. */
export interface Recording {
  stop(): Promise<RecordingClip>;
}

/** The error of a recognizer or a microphone: its code (no-speech, not-allowed, …) and the platform's words. */
export interface SpeechFailure {
  readonly code: string;
  readonly message: string;
}

export interface SpeechPort {
  capabilities(): SpeechCapabilities;
  /** the voices known now (may be empty until the list arrives) */
  voices(): readonly VoiceInfo[];
  /** the list of voices changed (arrived) */
  onVoicesChanged(listener: () => void): Unsubscribe;
  utter(u: Utterance): Promise<UtterOutcome>;
  /** stops what is speaking */
  cancel(): void;
  record(): AsyncResult<Recording, SpeechFailure>;
  recognize(o: { readonly tag: string; readonly alternatives: number }): AsyncResult<readonly string[], SpeechFailure>;
}

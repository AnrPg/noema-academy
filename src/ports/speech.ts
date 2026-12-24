/**
 * The device's own speech services (docs/LANGUAGES.md §3.9, §6.8): speech synthesis (its voices, a text spoken), speech
 * recognition (one utterance heard) and a recorder kept in memory — no server, no key. The browser has them today
 * (src/adapters/browser/speech.ts over speechSynthesis, SpeechRecognition and MediaRecorder); a test hands a fake.
 *
 * Nothing here knows a course: which voice, text and speed a language gets is the course's (langcore: speechTag, pickVoice,
 * speechText); the device only speaks, hears and records, and copes with its engines' known traps itself.
 */

/** A voice of the device's speech synthesis. */
export interface SpeechVoice {
  readonly name: string;
  /** its BCP 47 tag (de-DE) */
  readonly lang: string;
  readonly localService?: boolean;
  readonly default?: boolean;
}

/** One way to say a text: the text and the voice (null: the engine picks one for the language). */
export interface SpeakAttempt {
  readonly text: string;
  readonly voice: string | null;
}

export interface SpeakOptions {
  /** the language's tag (de-DE) */
  readonly lang: string;
  /** 1 normal, below 1 slower */
  readonly rate: number;
  /** how long the text may take once started (some engines never say it ended) */
  readonly maxMs: number;
}

/** What came of speaking: said (ok), or the last error of the engine ('no-start' when it never started). */
export interface SpeakResult {
  readonly ok: boolean;
  readonly code: string;
}

/** A recording that is running: stop() ends it and gives back the address of what was recorded (in memory only). */
export interface SpeechRecording {
  stop(): Promise<string>;
}

export interface SpeechDevice {
  /** speech synthesis is there */
  canSpeak(): boolean;
  /** speech recognition is there */
  canRecognize(): boolean;
  /** the microphone can be recorded */
  canRecord(): boolean;
  /** the voices the engine lists now (the list is read again) */
  voices(): readonly SpeechVoice[];
  /** the voices, waiting up to `ms` for engines that fill the list late */
  loadVoices(ms?: number): Promise<readonly SpeechVoice[]>;
  /** told when the engine's list of voices changes; returns the unsubscribe */
  onVoicesChanged(fn: () => void): () => void;
  /** speaks one of the attempts, in order, until one starts */
  speak(attempts: readonly SpeakAttempt[], o: SpeakOptions): Promise<SpeakResult>;
  /** stops what is being said */
  cancel(): void;
  /** listens once → the alternatives heard (rejects with an Error whose message is the engine's error code) */
  hear(lang: string): Promise<string[]>;
  /** starts recording the microphone (rejects when it cannot) */
  record(): Promise<SpeechRecording>;
  /** frees a recording's address */
  release(url: string): void;
}

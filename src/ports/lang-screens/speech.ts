/**
 * 🎧 Listening and speaking (docs/LANGUAGES.md §3.9, §6.8, §7.5, §8): what the 🎧 lane (#/listen/<code>), the speech settings,
 * the reader's "the whole text" and the six speech exercises read and do. The device's own voices, recognizer and recorder
 * (src/ports/speech.ts) do the speaking and hearing; the course says what is said, in which voice, and checks what was heard
 * against the stored forms (langcore checkDictation / checkSpoken — never an AI).
 */
import type { CourseLang, RailModel, WordPort } from './course.ts';
import type { ScriptItem, TypedCheck, TypingPort } from './script.ts';

/** A set of the 🎧 lane: its exercises ready now. */
export interface ListenSet {
  readonly id: string;
  readonly icon: string;
  readonly title: string;
  readonly what: string;
  readonly n: number;
  /** none ready because the language has no voice (and the set needs one) */
  readonly needsVoice: boolean;
}

/** The 🎧 lane of a language (all of it, or the aspect Listening or Speaking). */
export interface ListenLane {
  readonly lang: CourseLang;
  readonly aspect: 'listening' | 'speaking' | null;
  /** the rail of the languages (null: one language, or the frame's strip picks) */
  readonly rail: RailModel | null;
  readonly voice: { readonly name: string; readonly tag: string } | null;
  readonly recognize: boolean;
  readonly record: boolean;
  /** "I can't listen / speak now" (today) */
  readonly noListen: boolean;
  readonly noSpeak: boolean;
  readonly sets: readonly ListenSet[];
}

/** ⚙️ Settings › 🎧. */
export interface SpeechSettings {
  readonly synth: boolean;
  readonly langs: readonly {
    readonly code: string;
    readonly flag: string;
    readonly label: string;
    readonly name: string;
    readonly tag: string;
    readonly voices: readonly { readonly name: string; readonly lang: string }[];
    /** the chosen voice ('' automatic) */
    readonly voice: string;
  }[];
  readonly rate: 'normal' | 'slow';
  readonly autoplay: boolean;
  readonly noListen: boolean;
  readonly noSpeak: boolean;
  readonly recognize: boolean;
  readonly record: boolean;
}

/** A speech exercise as langcore makes it (speechItems: listen_pick, listen_tone, dictation, listen_meaning, shadowing, speak). */
export interface SpeechItem extends ScriptItem {
  /** the text the voice says */
  readonly say?: string;
  readonly sentence?: string;
  readonly unknown?: readonly string[];
  readonly gloss?: string;
  readonly at?: number;
  readonly from?: string;
}

/** What this device can do for the course. */
export interface SpeechCaps {
  readonly listen: Readonly<Record<string, boolean>>;
  readonly recognize: boolean;
  readonly record: boolean;
  readonly noListen: boolean;
  readonly noSpeak: boolean;
}

/** What was heard, word by word against the stored text. */
export interface SpokenCheck {
  readonly ok: boolean;
  readonly heard: string;
  readonly matched: readonly boolean[];
}

export interface SpeechPort extends WordPort, TypingPort {
  /** waits for the device's voices (some engines list them late) */
  ready(): Promise<void>;
  lane(code: string, aspect: string | null): ListenLane | null;
  /** the learner picks another language on the lane's rail */
  setLang(code: string): void;
  go(hash: string): void;
  /** runs a set of the lane (its exercises one after the other: the production group's runner, until its port) */
  runSet(code: string, set: string): void;
  settings(): SpeechSettings;
  setVoice(code: string, voice: string): void;
  setRate(rate: 'normal' | 'slow'): void;
  setAutoplay(on: boolean): void;
  setNoListen(on: boolean): void;
  setNoSpeak(on: boolean): void;
  /** told when the device's voices change (the settings are drawn again); returns the unsubscribe */
  onVoices(fn: () => void): () => void;
  /** says a stored text of language c → said (false: no voice, nothing said; the learner is told once) */
  say(code: string, text: string, slow?: boolean): Promise<boolean>;
  hasVoice(code: string): boolean;
  /** a language a 🔊 may speak (the course's, or one the device has a tag for) and its name; null: none (no course open) */
  speakable(lang: string): { readonly code: string; readonly label: string } | null;
  /** stops what is being said */
  cancel(): void;
  /** a new word was introduced (on screen as `el`): said once, when the learner asked for it (⚙️ auto-play) */
  introduced(code: string, lex: string, el: Element): void;
  /** the daily session's step (§7.5 step 6): up to two items, in today's languages that have a voice */
  sessionItems(day: number): readonly SpeechItem[];
  /** what this device can do, handed to langcore (no voice → no audio items; no recognition → speak as shadowing) */
  caps(): SpeechCaps;
  hear(code: string): Promise<string[]>;
  canRecognize(): boolean;
  canRecord(): boolean;
  /** starts recording the learner (in memory only) */
  startRecording(): Promise<{ stop(): Promise<string> }>;
  release(url: string): void;
  /** a speech exercise answered */
  answered(item: SpeechItem, ok: boolean): void;
  checkDictation(code: string, item: SpeechItem, typed: string): TypedCheck;
  checkSpoken(code: string, item: SpeechItem, alternatives: readonly string[]): SpokenCheck;
  /** the stored word or sentence of an item as the course draws it (its words, 🆕 marked) */
  text(item: SpeechItem): Node;
  /** the tokens of the item's sentence (or its word) as the recognizer is checked against them */
  heardTokens(item: SpeechItem): readonly string[];
  /** the new words of an item: noted as met, each with its gloss */
  newWords(item: SpeechItem): readonly { readonly lex: string; readonly lemma: string; readonly gloss: string }[];
  /** a word's gloss and lemma */
  lexOf(code: string, lex: string): { readonly lemma: string; readonly gloss: string; readonly concept: string | null };
  /** prose of language c with its foreign words (wordsIn) */
  inline(code: string, text: string): Node;
  picture(concept: string, cls: string): Node;
  langOf(code: string): CourseLang;
  inputDir(code: string): string;
  toast(text: string): void;
}

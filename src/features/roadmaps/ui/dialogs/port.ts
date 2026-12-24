/**
 * What the Roadmap dialogs need from the app (a part of the screens' data port, data.ts: `data.dialogs`): the overlays of
 * the older screens they open in, the Roadmaps' records and their editing, the planning, the AI keys, the learner's
 * subjects, the files of a step, importing a map, and the pages they go back to. src/composition/roadmap-dialogs.ts
 * implements it over the app's globals today; the dialogs never read a global.
 */
import type { Unsubscribe } from '../../../../ports/common.ts';
import type { BlankOptions, FileMatch, FileTarget, PackSource, PackWithSources, SubjectChoice } from '../../domain/dialogs.ts';
import type { MaterialFile, Roadmap, Step } from '../../domain/model.ts';
import type { StepStatus } from '../../domain/status.ts';

/** A result of the curriculum's editing: its refusal in words, or what it did. */
export interface EditResult {
  readonly error?: unknown;
  readonly ok?: boolean;
}

/** A material item for a step: a new file, or a file the Roadmap already stores, with its pages. */
export type MaterialItem =
  { readonly file: File; readonly range: [number, number] | null } | { readonly fileId: string; readonly range: [number, number] | null };

export interface EditPort {
  possibleParents(c: Roadmap, id: string): string[];
  possibleChildren(c: Roadmap, id: string): string[];
  update(account: string, roadmapId: string, id: string, patch: Partial<Step> & { parents?: string[]; children?: string[] }): EditResult;
  add(
    account: string,
    roadmapId: string,
    o: { title: string; summary: string; role: string; parents: string[]; children: string[] },
  ): EditResult & { id?: string };
  remove(account: string, roadmapId: string, id: string, o: { bridge: boolean; deleteMaterial: boolean }): Promise<EditResult>;
  /** plan these steps (instruction: the learner's wish): queued for the Claude app, or the steps whose answer came too late */
  plan(
    account: string,
    roadmapId: string,
    ids: readonly string[],
    o?: { instruction?: string },
  ): Promise<{ queued?: boolean; stale?: readonly string[] } | null | undefined>;
  replanAll(
    account: string,
    roadmapId: string,
    o: { instruction: string; onLog: (line: string) => void },
  ): Promise<EditResult & { queued?: boolean; count?: number }>;
  assign(
    account: string,
    roadmapId: string,
    stepId: string,
    subjectId: string,
    o: { from: string },
  ): Promise<{ error?: unknown; replan?: boolean }>;
  detach(account: string, roadmapId: string, stepId: string): EditResult;
  addMaterial(
    account: string,
    roadmapId: string,
    id: string,
    items: readonly MaterialItem[],
  ): Promise<EditResult & { added?: readonly unknown[] }>;
  removeMaterial(account: string, roadmapId: string, id: string, srcId: string): Promise<unknown>;
  setMaterialRange(account: string, roadmapId: string, id: string, srcId: string, range: [number, number] | null): EditResult;
}

/** A map read from the learner's text (engine curimport parse / aiRead). */
export interface ParsedMap {
  readonly format: string;
  readonly title?: string;
  readonly language?: string;
  readonly nodes: Record<string, Step>;
  readonly edges: { from: string; to: string }[];
  readonly order: string[];
  readonly warnings: string[];
  readonly stats?: { steps?: number; links?: number; branches?: number; joins?: number; starts?: number; named?: number };
}

export interface ImportPort {
  parse(text: string, o: { mode: string; reverse: boolean; keepCaps: boolean }): ParsedMap;
  aiRead(account: string, text: string, o: { provider: string; onLog: (line: string) => void }): Promise<ParsedMap>;
  matchFiles(parsed: ParsedMap, files: readonly File[]): FileMatch<File>[];
  unzip(file: File): Promise<File[]>;
  create(
    account: string,
    parsed: ParsedMap,
    o: {
      title: string;
      language: string;
      learner: string;
      provider: string;
      prefetch: number;
      nodeBudget: number;
      assignments: { file: File; targets: FileTarget[] }[];
      source: string;
      onLog: (line: string) => void;
    },
  ): Promise<Roadmap>;
}

/** Where a pack's source file is (a link to open, or a stored file). */
export interface SourceAvailability {
  readonly url?: string;
  readonly meta?: unknown;
}

export interface DialogsPort {
  /* ---- the page ---- */
  /** an overlay of the older screens (closable: a click beside it closes it) → close */
  overlay(build: (box: HTMLElement, close: () => void) => void, o?: { closable?: boolean }): () => void;
  /** the Roadmaps' library, a Roadmap's map (app: with the Claude app's inbox open) */
  openLibrary(): void;
  openMap(roadmapId: string, o?: { app?: boolean }): void;
  /** 🤖 the Claude setup's steps (null: not in this app) */
  claudeSetup(account: string): HTMLElement | null;
  toast(text: string, ms?: number): void;
  /** the browser's yes/no question */
  confirm(text: string): boolean;
  /** keep the screen on while a Roadmap is planned here → let it go */
  wakeLock(): Promise<(() => void) | null>;
  /** a file to the learner's downloads */
  download(blob: Blob, name: string): void;
  /** 👁 the file viewer */
  view(o: { blob?: Blob; url?: string; name?: string; type?: string; title: string; subtitle?: string; page?: number }): void;

  /* ---- the Roadmaps ---- */
  blank(o: BlankOptions): Roadmap;
  save(account: string, c: Roadmap): void;
  remove(account: string, roadmapId: string): void;
  /** plan a Roadmap here: → it as it ends (onLog: a line, the record now, its progress 0–1) */
  build(
    account: string,
    c: Roadmap,
    o?: { signal?: AbortSignal; onLog?: (line: string, cur: Roadmap, extra?: { progress?: number }) => void },
  ): Promise<Roadmap>;
  /** a Roadmap was saved (its account, the record) → stop listening */
  onSaved(f: (account: string, c: Roadmap | null) => void): Unsubscribe;
  /** the subjects on steps of any Roadmap */
  stepsOf(account: string, subjectId: string): { c: Roadmap; nid: string }[];
  nodeStatus(account: string, c: Roadmap, id: string): StepStatus | undefined;
  materialFile(account: string, c: Roadmap, stepId: string, f: MaterialFile): Promise<{ blob?: Blob; type?: string } | null>;
  readonly edit: EditPort;
  readonly importer: ImportPort;
  /** the generator of the steps: look for work now · prepare a step · paused on this device */
  kick(): void;
  request(c: Roadmap, stepId: string, o: { resume: boolean }): void;
  paused(): boolean;
  setPaused(on: boolean): void;
  leave(account: string, roadmapId: string): Promise<void>;

  /* ---- the AI ---- */
  /** the AI a provider means on this device (null: no key for it) */
  pick(account: string, provider: string): string | null;
  /** the learner's AI settings (⚙️ Settings → Claude) */
  prefs(account: string): { curProvider?: unknown; curBudget?: unknown };
  readonly claudeKey: {
    looksValid(key: string): boolean;
    /** the key works (Anthropic lists its models) */
    check(key: string): Promise<void>;
    set(account: string, key: string): void;
  };
  /** the changes to the cloud now (when the account syncs) */
  push(account: string): void;

  /* ---- the learner's subjects and their files ---- */
  subjects(account: string): Promise<SubjectChoice[]>;
  loadSubject(account: string, id: string): Promise<PackWithSources | null>;
  /** a pack's source file on this device (null: none) */
  sourceAvailable(account: string, subjectId: string, s: PackSource): SourceAvailability | null;
  sourceFile(account: string, subjectId: string, srcId: string): Promise<{ blob?: Blob; name?: string; type?: string } | null>;
  /** the largest file the device stores */
  maxFileSize(): number;
}

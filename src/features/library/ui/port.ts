/**
 * What the library's screens are handed (src/composition/library-area.ts makes it): the library's use cases, the frame's
 * small parts that keep their behaviour (the ⋮ menu, the ⓘ hint, a hover tip, a row that stacks), the tags drawn by other
 * features (a subject's language, its 文A help) and where the learner goes next.
 */
import type { Group } from '../domain/subjects.ts';
import type { SubjectEntry } from '../domain/model.ts';

/** One entry of a ⋮ menu (the frame's popMenu). */
export interface MenuItem {
  readonly label: string;
  readonly sub?: string;
  readonly icon?: string;
  readonly href?: string;
  readonly cls?: string;
  readonly run?: () => unknown;
}
export type MenuEntry = MenuItem | '-' | null | undefined | false;

/** The frame's parts a screen puts into its own DOM (they keep the frame's behaviour). */
export interface FrameKit {
  /** the ⋮ button of a list of actions (made when it opens) */
  menu(items: () => readonly MenuEntry[], label: string): HTMLElement;
  /** the ⓘ button that explains */
  hint(text: string): HTMLElement;
  /** a short label's explanation on hover or focus */
  tipped(el: HTMLElement, text: string): void;
  /** a row of buttons that stacks when they do not all fit */
  fitting(row: HTMLElement): void;
}

/** What draws a subject's chips and rows (the tags, its progress). */
export interface SubjectLook {
  /** the language of its content when it is not the interface's (null: none) */
  langTag(s: SubjectEntry): Node | null;
  /** 文A: the help in the learner's language it has */
  bridgeTag(s: SubjectEntry): Node | null;
  /** how much of it the learner solved (0…1) */
  progress(s: SubjectEntry): number;
}

/** The classic Shelf's chips (the picker, the Shelf on its own): tap = study it; ✏️ edit · 🔗 share · 🧭 put it on a map. */
export interface ChipActions extends SubjectLook {
  pick(s: SubjectEntry): void;
  edit(s: SubjectEntry): void;
  share(s: SubjectEntry): void;
  /** null: no Roadmap dialogs on the page */
  readonly toMap: ((s: SubjectEntry) => void) | null;
  /** the subject open now */
  current(): string | null;
  /** a library group's name in the interface language */
  groupTitle(g: Group): string;
  readonly groups: readonly Group[];
  /** a text as the page shows it: in the frame the older screens lose their emoji (NoemaShell's plain text) */
  plain(text: string): string;
}

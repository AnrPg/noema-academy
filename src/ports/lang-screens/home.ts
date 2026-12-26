/**
 * The home of a combined course (#/lang/<course>, docs/LANGUAGES.md §8 *Style inside the frame*): a header, ONE big card
 * (today's session or the next lesson), the next lessons, the map of the steps near you; what only the combined course has
 * (today's languages, the languages to study, across your languages, the drills, the signs of the map) waits in the
 * frame's ⋮. The home of one language is LangHomeModel (course.ts).
 */

/** The one big card: today's session, the next lesson (nothing due yet), or nothing to do today. */
export interface FrameHomeCard {
  readonly kind: 'session' | 'start' | 'done';
  /** its title: what the session holds, the lesson, or "nothing due" */
  readonly title: string;
  /** the flags of today's languages (null: a course of one language) */
  readonly flags: string | null;
  /** the lesson the card starts (kind start) */
  readonly node: string | null;
}

/** A lesson of today's plan, listed under the card. */
export interface FrameHomeLesson {
  readonly node: string;
  readonly step: string;
  readonly title: string;
  /** its languages: flag and name of each */
  readonly langs: string;
}

/** One language's state of a step on the map. */
export interface FrameHomeState {
  readonly code: string;
  readonly flag: string;
  /** the state's key (open, learning, locked …: the chip's class ns-<state>) */
  readonly state: string;
  /** its sign (○, ◑, 🔒 …) */
  readonly sign: string;
  /** the language and the state in words */
  readonly title: string;
}

/** A step of the map. */
export interface FrameHomeNode {
  readonly id: string;
  readonly lesson: boolean;
  readonly step: string;
  readonly title: string;
  /** how many ideas, after which steps */
  readonly ideas: string;
  readonly states: readonly FrameHomeState[];
}

/** An entry of a sheet the home's ⋮ opens (across your languages, the drills): it opens a course address. */
export interface FrameHomeLink {
  readonly label: string;
  readonly icon: string;
  readonly href: string;
}

/** A language of today's session, on or left out (today only). */
export interface FrameHomeToday {
  readonly code: string;
  readonly flag: string;
  readonly label: string;
  readonly on: boolean;
}

export interface FrameHomeModel {
  readonly title: string;
  /** the languages and the language it explains in (only the latter when the title names the languages) */
  readonly sub: string;
  /** D21: "Which languages do you want to study?" leads the page (none: this course has none of the chosen ones, the
      question alone) — null when answered */
  readonly study: { readonly none: boolean } | null;
  /** D19: "Your native language?" (asked once) */
  readonly askNative: boolean;
  /** null with study.none (the question alone) */
  readonly card: FrameHomeCard | null;
  readonly lessons: readonly FrameHomeLesson[];
  /** ⫴ the parallel lanes (two languages or more) */
  readonly lanes: boolean;
  readonly nodes: readonly FrameHomeNode[];
  /** the map shows its first `near` steps, the rest after "The whole map" (null: all of them) */
  readonly near: number | null;
  /** the signs on the map in words */
  readonly legend: string;
  /** today's languages (two or more active ones), else null */
  readonly today: readonly FrameHomeToday[] | null;
  /** the languages the course studies (their names) */
  readonly langNames: readonly string[];
  /** the languages a package added (docs/LANGUAGES.md §10.2): each can be removed */
  readonly added: readonly { readonly code: string; readonly flag: string; readonly label: string }[];
  /** ⇄ compare and the polyglot drills (two languages or more) */
  readonly across: readonly FrameHomeLink[];
  /** 🔁 principal parts and the sorting of the fields */
  readonly drills: readonly FrameHomeLink[];
}

export interface HomePort {
  /** the language the page is about (#/lang/<code>), null: the combined course */
  scope(): string | null;
  home(): FrameHomeModel;
  /** today's languages, each on or left out today (the sheet of ⋮; null: fewer than two active ones) */
  today(): readonly FrameHomeToday[] | null;
  /** the big card: today's session, or the next lesson's next step */
  start(): void;
  /** today's languages: one in or out (today only; one stays) */
  toggleToday(code: string): void;
  /** the chooser of languages (D21) put into host — another group's part (the study chooser) */
  studyChooser(host: HTMLElement, none: boolean): void;
  /** the same question in the frame's sheet */
  studyAll(): void;
  /** removes a language a package added */
  removeAdded(code: string): void;
  /** the frame's line icon of that key (grid, edit, globe, gym …) */
  icon(key: string): Node;
  /** a sheet of the frame (build fills its body; close closes it) */
  sheet(title: string, build: (body: HTMLElement, close: () => void) => void): void;
  /** keeps what the Languages tab and Today's card show without loading the course: the next lesson (device-local; the one
      writer of that summary, called as the home is drawn) */
  remember(): void;
}

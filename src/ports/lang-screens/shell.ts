/**
 * The page of an open language course around its views (docs/LANGUAGES.md §8): the course's own home of all its languages
 * and the top bar of the course when it takes the whole page (shell: false). Inside the app's frame the home is tidied by the
 * frame (its big card, its rows) and the frame has the top bar; the strip of languages is CoursePort.strip.
 */

/** A language of the course as the home names it. */
export interface HomeLang {
  readonly code: string;
  readonly flag: string;
  readonly label: string;
}

/** A lesson waiting today (the plan's lessons): its step, title, the languages it is for, the next step of its ladder (D22). */
export interface HomeLesson {
  readonly id: string;
  readonly step: string;
  readonly title: string;
  readonly langs: readonly HomeLang[];
  /** the next step of the ladder over those languages (null: all done, Continue reviews) */
  readonly ladderStep: string | null;
}

/** A node of the course's map: its kind, step, title, ideas, what comes first, its state in every language. */
export interface HomeNode {
  readonly id: string;
  readonly lesson: boolean;
  readonly step: string;
  readonly title: string;
  /** how many ideas (concepts) it holds */
  readonly ideas: number;
  /** the short titles of the nodes it comes after, as one list in the interface language (null: none) */
  readonly after: string | null;
  readonly states: readonly {
    readonly code: string;
    readonly flag: string;
    readonly label: string;
    readonly state: string;
    readonly stateLabel: string;
  }[];
}

/**
 * The home of the combined course (#/ of a course of several languages). The parts that other views of the course still
 * draw themselves arrive as nodes (the study question, the native-language question, the polyglot block, the script
 * buttons, the grammar lane): the older runtime's, until their own ports.
 */
export interface CourseHomeModel {
  readonly title: string;
  /** D21: "Which languages do you want to study?" while the learner has not answered (a node of the course) */
  readonly ask: Node | null;
  /** D21: none of the chosen languages is in this course: the title and the question only */
  readonly none: boolean;
  readonly langs: readonly HomeLang[];
  /** the name of the language the course explains in (D19) */
  readonly explainName: string;
  /** what today's session holds: reviews, new words, letters and characters (P4) */
  readonly due: { readonly reviews: number; readonly newWords: number; readonly script: number };
  /** the node today's new words come from (its title), or null */
  readonly newFrom: string | null;
  /** D19: "Your native language?" (once; a node of the course) */
  readonly nativeAsk: Node | null;
  /** P6: today's languages, the compare lane, the polyglot drills (a node of the course) */
  readonly poly: Node | null;
  readonly lessons: readonly HomeLesson[];
  /** a lesson of the core waits (else only foundations) */
  readonly coreLesson: boolean;
  /** the language the drills open in */
  readonly lang: string;
  /** the script drills' buttons (a node per button, of the course) */
  readonly scriptButtons: readonly Node[];
  /** the fields with groups to sort */
  readonly sortFields: readonly { readonly field: string; readonly title: string }[];
  /** the languages whose peculiarities can be read any time (null: the course has no typology) */
  readonly libraries: readonly HomeLang[] | null;
  /** P5: the 📐 grammar lane (a node of the course; null: none) */
  readonly grammarLane: Node | null;
  /** the course has several languages: ⫴ the parallel lanes */
  readonly lanes: boolean;
  readonly nodes: readonly HomeNode[];
}

/** A language chip of the top bar (shell: false): its words known of all its words. */
export interface TopbarChip {
  readonly code: string;
  readonly flag: string;
  readonly name: string;
  readonly known: number;
  readonly total: number;
  readonly on: boolean;
}

/** The course's own top bar when it takes the whole page (shell: false). */
export interface TopbarModel {
  readonly title: string;
  readonly explainName: string;
  readonly chips: readonly TopbarChip[];
}

export interface CourseShellPort {
  /** the home of all the course's languages (null: a page of one language, whose home is lang-home.ts) */
  courseHome(): CourseHomeModel | null;
  /** ▶ today's session, as the home last showed it */
  homeSession(): void;
  topbar(): TopbarModel;
  /** a chip of the top bar: the page shows that language */
  pickLang(code: string): void;
  /** 📚 another subject or course */
  openSubjects(): void;
  /** opens an address of the course */
  go(hash: string): void;
  /** runs the next step of a lesson's ladder for these languages (D22) */
  continueLesson(id: string, langs: readonly string[]): void;
}

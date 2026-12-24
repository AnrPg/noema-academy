/**
 * ✨ Making a subject with Claude (docs/CLAUDE_CONNECTOR.md): the rules of the guide's form and of a job of the Claude API,
 * without a screen. Way A runs here with the learner's API key (src/features/pack-builder: a "job"); ways B and C run in the
 * learner's Claude app with the connector. Also the OAuth consent's small rules and the words of a message with elements
 * inside it (a link, a button in the middle of a sentence).
 */
import { slugify } from '../../../kernel/text.ts';

/** Greek letters in their Latin form, so a Greek title gives a readable subject id. */
const GREEK_LATIN: Readonly<Record<string, string>> = {
  α: 'a',
  β: 'v',
  γ: 'g',
  δ: 'd',
  ε: 'e',
  ζ: 'z',
  η: 'i',
  θ: 'th',
  ι: 'i',
  κ: 'k',
  λ: 'l',
  μ: 'm',
  ν: 'n',
  ξ: 'x',
  ο: 'o',
  π: 'p',
  ρ: 'r',
  σ: 's',
  ς: 's',
  τ: 't',
  υ: 'y',
  φ: 'f',
  χ: 'ch',
  ψ: 'ps',
  ω: 'o',
};

/** A subject's id from its title (Greek transliterated, accents dropped); a title with no Latin letters left gets a dated id. */
export function subjectIdOf(title: string, now: number): string {
  const latin = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[α-ω]/g, c => GREEK_LATIN[c] ?? '');
  return slugify(latin) || 'subject-' + now.toString(36);
}

/** The id of a new subject: its title's, with "-mine" when a subject of the library has that id already. */
export function newSubjectId(title: string, taken: (id: string) => boolean, now: number): string {
  const id = subjectIdOf(title, now);
  return taken(id) ? id + '-mine' : id;
}

/** The web pages the learner listed, one per line (only http(s) addresses). */
export const linksOf = (text: string): string[] =>
  text
    .split('\n')
    .map(x => x.trim())
    .filter(x => /^https?:\/\//.test(x));

/** The spending limit in dollars the learner typed: at least 1, the default when the field is empty or not a number. */
export function budgetOf(typed: string, fallback = 15): number {
  return Math.max(1, Number(typed) || fallback);
}

/** What keeps way A from starting, in the order the learner fixes it (null: it can start). */
export type StartProblem = 'needKey' | 'needFiles' | 'needTitle';
export function startProblem(f: { keyOk: boolean; files: number; links: string; title: string }): StartProblem | null {
  if (!f.keyOk) return 'needKey';
  if (!f.files && !f.links.trim()) return 'needFiles';
  if (!f.title.trim()) return 'needTitle';
  return null;
}

/** The tokens of a job (src/features/pack-builder counts them per kind). */
export interface Usage {
  readonly input?: number;
  readonly output?: number;
  readonly cacheRead?: number;
  readonly cacheWrite?: number;
  readonly searches?: number;
}
export const tokensOf = (u: Usage): number => (u.input ?? 0) + (u.cacheRead ?? 0) + (u.cacheWrite ?? 0) + (u.output ?? 0);

/** A job of the Claude API as src/features/pack-builder keeps it (IndexedDB, this device), as far as the guide reads it. */
export interface ClaudeJob {
  readonly id: string;
  readonly title: string;
  readonly created: number;
  /** starting · running · paused · question (Claude asks the learner) · budget (the limit is reached) · error · failed · done */
  status: string;
  readonly usage: Usage;
  readonly model: string;
  budget: number;
  readonly turns?: number;
  readonly question?: string;
  readonly log?: readonly { readonly t?: number; readonly m: string }[];
  readonly error?: string;
  readonly errorInfo?: { readonly code?: string; readonly params?: Readonly<Record<string, unknown>> } | null;
  readonly kind?: string;
  /** the pack Claude made (status done) */
  readonly pack?: JobPack;
  /** the files packaged beside the pack (path → file), dropped once attached */
  bundleFiles?: Readonly<Record<string, Blob>> | null;
  /** the learner's own uploads (this device) */
  readonly sourceBlobs?: readonly File[];
}
export interface JobPack {
  readonly subject: { readonly id: string; readonly title?: string };
  readonly sources?: { readonly sources?: readonly { readonly id: string; readonly name?: string }[] };
}

/** The jobs a guide offers to resume: not finished, not a Roadmap step's (those resume on the map). */
export const unfinishedJobs = <J extends Pick<ClaudeJob, 'status' | 'kind'>>(jobs: readonly J[]): J[] =>
  jobs.filter(j => j.status !== 'done' && j.kind !== 'node');

/** The limit a job that ran out of money suggests: half as much again. */
export const nextBudget = (budget: number): number => Math.ceil(budget * 1.5);
/** The new limit the learner typed for a job: always more than the old one. */
export const raisedBudget = (budget: number, typed: string): number => Math.max(budget + 1, Number(typed) || 0);

/** The site the consent sends the learner back to (its host), from the authorization's details ('' when there is none). */
export function returnHost(det: { readonly redirect_uri?: string; readonly redirect_url?: string } | null): string {
  try {
    return new URL(det?.redirect_uri || det?.redirect_url || '').host;
  } catch {
    return ''; // no address (or not one): the consent names no site
  }
}

/* ---------- a message with elements inside it ---------- */

/** A piece of a message: plain text, a word in <b> <i> <code> <kbd>, or the place of an element named by the caller. */
export type RichPart =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'tag'; readonly tag: 'b' | 'i' | 'code' | 'kbd'; readonly text: string }
  | { readonly kind: 'slot'; readonly name: string };

const MARK = '\u0001';
/** The parameters that mark each named element's place in the message (give them to the translation). */
export const slotMarks = (names: readonly string[]): Record<string, string> =>
  Object.fromEntries(names.map((n, i) => [n, `${MARK}${String(i)}${MARK}`]));

/** A translated message (with slotMarks(names) as parameters) cut into its pieces; empty texts are left out. */
export function richParts(message: string, names: readonly string[]): RichPart[] {
  const out: RichPart[] = [];
  message.split(MARK).forEach((x, i) => {
    if (i % 2) {
      const name = names[Number(x)];
      if (name !== undefined) out.push({ kind: 'slot', name });
      return;
    }
    let last = 0;
    for (const m of x.matchAll(/<(b|i|code|kbd)>([^<]*)<\/\1>/g)) {
      out.push({ kind: 'text', text: x.slice(last, m.index) });
      out.push({ kind: 'tag', tag: m[1] as 'b' | 'i' | 'code' | 'kbd', text: m[2] ?? '' });
      last = m.index + m[0].length;
    }
    out.push({ kind: 'text', text: x.slice(last) });
  });
  return out.filter(p => p.kind !== 'text' || p.text !== '');
}

/** A Roadmap's title short enough for the top bar's crumbs (its first part before a colon or dash, at most 28 letters). */
export function shortTitle(t: string, max = 28): string {
  return t.length > max
    ? t
        .split(/[:—–(-]/)[0]
        ?.trim()
        .slice(0, max) || t.slice(0, max)
    : t;
}

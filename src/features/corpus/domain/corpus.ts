/**
 * A corpus (docs/CORPUS_ROADMAP.md): a named set of one learner's indexed sources that ONE Roadmap is to teach, with the
 * learner's scope (everything, or what they describe as relevant) and the state of each Roadmap made from it. Pure: the
 * connector stores the record (src/connector/services/corpus.ts) and asks these rules.
 */

export const CORPUS_FORMAT = 'noema.corpus/v1';
export const CORPUS_RE = /^k[a-z0-9]{8}$/;
/** sources of one corpus, at most */
export const MAX_SOURCES = 120;
/** fix rounds after the first audit before the gate asks the owner for an explicit waiver */
export const MAX_ROUNDS = 3;

export type ScopeMode = 'everything' | 'relevant';
export interface PageRange {
  readonly from: number;
  readonly to: number;
}
/** what of a source is inside the scope: all of it, none of it (excluded), or some pages */
export type Inclusion = 'all' | 'none' | readonly PageRange[];

export interface LearnerReply {
  readonly at: string;
  /** the learner's own words, verbatim */
  readonly quote: string;
  /** quote: the agent passed them on; elicitation: the client asked the learner itself (docs/CLAUDE_CONNECTOR.md) */
  readonly via: 'quote' | 'elicitation';
}

export interface Scope {
  readonly mode: ScopeMode;
  /** relevant: the scope statement, as shown back to the learner */
  readonly statement: string;
  /** source id → what of it is in scope (relevant; everything: every source 'all') */
  readonly include: Readonly<Record<string, Inclusion>>;
  readonly replies: readonly LearnerReply[];
  /** when the learner confirmed it (everything: the answer itself; relevant: their yes to the statement) — null: proposed only */
  readonly confirmed: string | null;
  /** +1 each time the scope is asked again */
  readonly version: number;
}

export interface CorpusSource {
  readonly id: string;
  readonly title: string;
  readonly pages: number;
  readonly chunks: number;
  readonly revision: number;
  /** background: read and digested, fills prerequisite gaps, drives no step and is not required by the coverage gate */
  readonly role: 'main' | 'background';
}

export interface OutOfScopeRange extends PageRange {
  readonly source: string;
  readonly reason: string;
}
export interface ProbeMiss {
  readonly concept: string;
  readonly source: string;
  readonly pages: string;
  readonly nearest: string;
}
export interface RoadmapEntry {
  readonly id: string;
  readonly created: string;
  /** the scope version the Roadmap was drafted under */
  readonly scopeVersion: number;
  /** each audit that found gaps on a map not audited before */
  readonly rounds: readonly { readonly at: string; readonly mapHash: string; readonly gaps: number; readonly misses: number }[];
  readonly audited: { readonly at: string; readonly mapHash: string; readonly waived: boolean } | null;
  readonly probe: {
    readonly at: string;
    readonly mapHash: string;
    readonly concepts: number;
    readonly chunks: number;
    readonly misses: readonly ProbeMiss[];
  } | null;
  /** ranges the agent declared out of scope during the audit, each with its reason */
  readonly outOfScope: readonly OutOfScopeRange[];
  readonly waiver: { readonly at: string; readonly mapHash: string; readonly quote: string; readonly gaps: string } | null;
  /** the report was given for this map */
  readonly reported: { readonly at: string; readonly mapHash: string } | null;
  /** the learner approved this map in the chat, in their own words (or in the app: a step reviewed or queued) */
  readonly approved?: { readonly at: string; readonly mapHash: string; readonly quote: string } | null;
}

export interface Corpus {
  readonly format: typeof CORPUS_FORMAT;
  readonly id: string;
  readonly title: string;
  readonly created: string;
  readonly updated: string;
  readonly sources: readonly CorpusSource[];
  readonly scope: Scope | null;
  /** earlier scopes (a scope asked again keeps the old one here) */
  readonly scopes: readonly Scope[];
  readonly roadmaps: Readonly<Record<string, RoadmapEntry>>;
}

export const newRoadmapEntry = (id: string, scopeVersion: number, at: string): RoadmapEntry => ({
  id,
  created: at,
  scopeVersion,
  rounds: [],
  audited: null,
  probe: null,
  outOfScope: [],
  waiver: null,
  reported: null,
});

/* ---------- the scope question ---------- */

/** THE question, word for word: every entry point answers only this while the scope is unset. */
export function scopeQuestion(c: Pick<Corpus, 'id' | 'title' | 'sources'>): string {
  const n = c.sources.length;
  return (
    `❓ SCOPE NEEDED — ask the learner this ONE question in the chat, word for word, then STOP and wait for their answer. Never answer it yourself, never assume it from earlier messages, a prompt, a schedule or a handoff:\n\n` +
    `“Should the Roadmap “${c.title}” teach EVERYTHING in its ${String(n)} source${n === 1 ? '' : 's'}, or will you describe what is relevant?\n` +
    `  1. Everything — every page of every source is read, placed in a step or set aside with a reason, and checked.\n` +
    `  2. Only what is relevant — tell me in your own words which topics, chapters, levels, goals or exclusions matter; I will restate it as a scope statement for your yes.”\n\n` +
    `Then store their words, verbatim: noema_corpus action "scope", corpus_id "${c.id}", mode "everything" or "relevant", learner_reply = the learner's message exactly as they wrote it. No client here can answer for the learner: with no person in the chat (a scheduled run, a subagent), stop with "scope needed".`
  );
}

/** A confirmed scope stored from a learner's reply — the only kind any gate accepts. */
export const scopeSet = (c: Pick<Corpus, 'scope'>): boolean =>
  !!c.scope?.confirmed && c.scope.replies.length > 0 && c.scope.replies.every(r => r.quote.trim().length > 0);

const META =
  /\b(the|a|my|our)\s+(learner|user|student|owner|human|person)\b|\b(learner|user|student|owner)\s+(said|says|wants|asked|agreed|chose|confirmed|replied|prefers)\b|\bas (requested|instructed|agreed|discussed)\b|\b(assume|assumed|assuming|by default|default scope|presumably)\b|\bjust do it\b|\bno (answer|reply|response)\b|\b(not|never) (asked|answered)\b/i;
const BARE_YES =
  /^\s*(y|yes|yeah|yep|ok|okay|k|sure|fine|go|go ahead|proceed|do it|continue|ναι|εντάξει|οκ|да|ок|oui|ja|sí|si)\s*[.!]*\s*$/i;
const NO_FIRST = /^\s*(no|nope|not|don'?t|όχι|οχι|нет|non|nein)(?![\p{L}\p{N}])/iu; // \b knows only Latin letters

/** Why a learner_reply cannot be stored (null: it may). kind: what it answers. */
export function replyProblem(quote: string, kind: 'answer' | 'description' | 'confirm' | 'waiver', question = ''): string | null {
  const q = quote.trim();
  if (!q) return 'learner_reply is empty: ask the learner and pass their message verbatim';
  if (q.length > 4000) return 'learner_reply: at most 4 000 characters (their message, not a transcript)';
  if (META.test(q))
    return 'learner_reply must be the learner’s own words, quoted verbatim — not a report about them (“the user wants…”), an assumption or a default. Ask them in the chat and quote their reply';
  if (question && q.length > 60 && question.includes(q.slice(0, 60)))
    return 'learner_reply repeats the question: pass the learner’s answer, not the question';
  if (/SCOPE NEEDED|noema_corpus|corpus_id/i.test(q)) return 'learner_reply must be the learner’s message, not text of this tool';
  if (kind === 'answer' && BARE_YES.test(q))
    return `“${q}” does not choose between the two options: ask the learner which one (everything, or what is relevant)`;
  if (kind === 'description' && (BARE_YES.test(q) || q.replace(/\s+/g, '').length < 6))
    return 'mode relevant needs the learner’s description of what is relevant (topics, chapters, levels, goals, exclusions), in their words';
  if ((kind === 'confirm' || kind === 'waiver') && NO_FIRST.test(q))
    return `“${q.slice(0, 80)}” is not a yes: change the statement with the learner and ask again`;
  return null;
}

/** The pages of a source a scope keeps (null: all of it; [] : none). */
export function inScope(scope: Scope | null, sourceId: string): readonly PageRange[] | null {
  if (!scope || scope.mode === 'everything') return null;
  const inc = scope.include[sourceId];
  if (inc === undefined || inc === 'all') return null;
  if (inc === 'none') return [];
  return inc;
}
export const excluded = (scope: Scope | null, sourceId: string): boolean => inScope(scope, sourceId)?.length === 0;

/** "12-30" or {from, to} entries → page ranges, checked against the pages of the source (or the problem). */
export function parseInclusion(x: unknown, pages: number): { ok: true; value: Inclusion } | { ok: false; problem: string } {
  if (x === 'all' || x === 'none') return { ok: true, value: x };
  const list = Array.isArray(x) ? (x as unknown[]) : typeof x === 'string' ? x.split(',') : [];
  const out: PageRange[] = [];
  for (const it of list) {
    let a = NaN,
      b = NaN;
    if (typeof it === 'string') {
      const m = /^\s*(\d+)\s*(?:[-–]\s*(\d+))?\s*$/.exec(it);
      if (m) [a, b] = [Number(m[1]), Number(m[2] ?? m[1])];
    } else if (it && typeof it === 'object') {
      const o = it as { from?: unknown; to?: unknown; from_page?: unknown; to_page?: unknown };
      a = Number(o.from ?? o.from_page);
      b = Number(o.to ?? o.to_page);
    }
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < a || (pages && b > pages))
      return { ok: false, problem: `${JSON.stringify(it)} is not a page range inside 1–${String(pages || '?')}` };
    out.push({ from: a, to: b });
  }
  if (!out.length) return { ok: false, problem: 'give "all", "none" or page ranges like ["12-30", "41-60"]' };
  return { ok: true, value: out.sort((p, q) => p.from - q.from) };
}

/** One line per source: what the scope keeps of it. */
export function scopeLines(c: Pick<Corpus, 'sources' | 'scope'>): string[] {
  return c.sources.map(s => {
    const r = inScope(c.scope, s.id);
    const what = r === null ? 'all' : r.length ? `pp. ${r.map(x => `${String(x.from)}–${String(x.to)}`).join(', ')}` : 'EXCLUDED';
    return `- “${s.title}” (${s.id}${s.role === 'background' ? ', background' : ''}): ${what}`;
  });
}

/** A new corpus id: k + 8 letters or digits. */
export function newCorpusId(rand: () => number = Math.random): string {
  let s = 'k';
  for (let i = 0; i < 8; i++) s += '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(rand() * 36)] ?? '0';
  return s;
}

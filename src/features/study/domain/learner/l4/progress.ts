/**
 * The learner's progress (plan task LX-PROG; design doc D §9, Ξ20, Ξ31): what the existing Progress page shows beside its
 * own figures, read from the learner model and nothing else. The learner sees it first; it leaves the device only under a
 * share contract (phase 2). No probability is shown: every learnable is in one of four plain states, and "needs a check"
 * wherever the model has no evidence to say more (never a guess presented as knowledge).
 *  · skills: one row per learnable of the content (or with evidence), its state and the label the model reached;
 *  · mistakes: the open hypotheses by kind (what keeps going wrong, without the posterior);
 *  · retention: the share of what reached "applies" that still holds (from the spaced checks, FSRS on the cards);
 *  · week: this week against last week (answers, right, days with study) — the learner against their own past;
 *  · mastery: how many learnables passed the mastery criteria, and a level test proposed when every one of them did.
 */
import type { LearnableState, MasteryLabel } from '../l2/mastery.ts';
import type { Evidence } from '../l2/evidence.ts';
import type { ContentIndex } from '../l0/content.ts';
import type { Hypothesis } from '../l3/diagnosis.ts';
import { retentionIndex } from '../l3/wellbeing.ts';

export const PROGRESS_VERSION = 1;
const DAY = 86_400_000;

export type SkillStatus = 'mastered' | 'learning' | 'needs_check' | 'not_started';

export interface SkillRow {
  readonly subject: string;
  readonly learnable: string;
  readonly chapter?: string;
  readonly status: SkillStatus;
  /** the highest label in force (the model's own words, ui.mastery.<label>), or null when nothing was seen */
  readonly label: MasteryLabel | null;
  /** counted independent answers */
  readonly n: number;
}

export interface WeekFigures {
  readonly answers: number;
  readonly right: number;
  readonly days: number;
}

export interface Progress {
  readonly v: number;
  readonly skills: readonly SkillRow[];
  readonly mistakes: readonly { readonly kind: Hypothesis['kind']; readonly open: number }[];
  readonly retention: { readonly learnt: number; readonly held: number; readonly share: number | null };
  readonly week: { readonly this: WeekFigures; readonly last: WeekFigures };
  readonly mastery: { readonly mastered: number; readonly total: number; readonly levelTest: boolean };
}

const RANK: readonly MasteryLabel[] = ['seen', 'recognises', 'recalls', 'applies_with_help', 'applies', 'retains'];

/** A learnable is mastered when it applies alone, its posterior passed the threshold and nothing asks for a check. */
export function statusOf(s: LearnableState | undefined, threshold: number): SkillStatus {
  if (!s) return 'not_started';
  if (s.labels.includes('needs_check')) return 'needs_check';
  if (s.n === 0) return 'learning';
  if (s.labels.includes('applies') && s.posterior >= threshold) return 'mastered';
  return 'learning';
}

const topLabel = (s: LearnableState | undefined): MasteryLabel | null => {
  let best: MasteryLabel | null = null;
  for (const l of s?.labels ?? []) if (RANK.includes(l) && (best === null || RANK.indexOf(l) > RANK.indexOf(best))) best = l;
  return best;
};

const week = (evidence: readonly Evidence[], from: number, to: number): WeekFigures => {
  const xs = evidence.filter(e => e.kind === 'answer' && e.at >= from && e.at < to);
  return { answers: xs.length, right: xs.filter(e => e.ok).length, days: new Set(xs.map(e => e.day)).size };
};

export function progressOf(
  i: {
    readonly evidence: readonly Evidence[];
    readonly learnables: readonly LearnableState[];
    readonly hypotheses: readonly Hypothesis[];
    readonly content: ContentIndex;
    /** the subject of the content, when it is one subject's (its keys are then the learnables' own ids) */
    readonly subject?: string;
  },
  o: { readonly threshold: number; readonly now: number },
): Progress {
  const state = new Map(i.learnables.map(s => [`${s.subject}|${s.learnable}`, s]));
  const rows = new Map<string, SkillRow>();
  // every learnable of the content, studied or not ("not started" is an honest state too)
  for (const [key, info] of Object.entries(i.content.learnables)) {
    const [subject, learnable] = key.includes('|') ? (key.split('|') as [string, string]) : [i.subject ?? '', key];
    if (!subject) continue;
    const s = state.get(`${subject}|${learnable}`);
    rows.set(`${subject}|${learnable}`, {
      subject,
      learnable,
      ...(info.chapter !== undefined ? { chapter: info.chapter } : {}),
      status: statusOf(s, o.threshold),
      label: topLabel(s),
      n: s?.n ?? 0,
    });
  }
  // and every learnable with evidence that the content does not know (an older pack, a card)
  for (const s of i.learnables) {
    const k = `${s.subject}|${s.learnable}`;
    if (!rows.has(k))
      rows.set(k, { subject: s.subject, learnable: s.learnable, status: statusOf(s, o.threshold), label: topLabel(s), n: s.n });
  }
  const skills = [...rows.values()].sort((a, b) =>
    a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : a.learnable < b.learnable ? -1 : a.learnable > b.learnable ? 1 : 0,
  );
  const closed = new Set(['resolved', 'rejected', 'invalidated']);
  const kinds = new Map<Hypothesis['kind'], number>();
  for (const h of i.hypotheses) if (!closed.has(h.state) && h.kind !== 'slip') kinds.set(h.kind, (kinds.get(h.kind) ?? 0) + 1);
  const mistakes = [...kinds].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([kind, open]) => ({ kind, open }));
  const start = o.now - 7 * DAY;
  const mastered = skills.filter(s => s.status === 'mastered').length;
  return {
    v: PROGRESS_VERSION,
    skills,
    mistakes,
    retention: retentionIndex(i.learnables),
    week: { this: week(i.evidence, start, o.now + 1), last: week(i.evidence, start - 7 * DAY, start) },
    // a level test is proposed only when there is something to test and all of it passed the criteria
    mastery: { mastered, total: skills.length, levelTest: skills.length > 0 && mastered === skills.length },
  };
}

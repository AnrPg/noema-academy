/**
 * The class picture (plan LX-CLASS part 1, docs/adr/047), worked out from the answers a class's learners share with it
 * (raw answers with the option picked, or daily totals). Pure: the same events give the same picture.
 *
 *  · ClassInsight answers four questions: what the class knows, where it gets stuck, who needs help and what to teach
 *    again. A learner's state on an item is their last answer to it.
 *  · The misconception map counts the wrong answers per item and option, and, with the pack's tags of the options (the
 *    teacher's device sends them), per misconception and per failure subtype of the error ontology.
 *  · k-anonymity: a cell counted over fewer than `k` learners is held back; `hidden` says how many were. Who needs
 *    help, and the groups to teach again, name learners: only the class's teachers and the tenant's managers read the
 *    picture, and they already read each learner's shared events (docs/adr/018). A group is only offered when it has
 *    `k` learners or more.
 */
import { HELP_BP, HELP_MIN_ITEMS, K_MIN, KNOWN_BP, STUCK_BP, type OptionTag } from '../../../contracts/insight.ts';
import { holds, MANAGERS, type Membership, type Tenant } from '../../../contracts/tenancy.ts';
import { stampTime, subjectCovered, type SharedEvent } from '../../../contracts/share.ts';

export type InsightRefusal = 'not_member' | 'tenant_suspended' | 'not_allowed';

/** Read a class's picture: a teacher of the class or a manager of the tenant (once it is switched off, a manager). */
export function mayReadInsight(asker: string, tenant: Tenant | null, m: Membership | null, teacher: boolean): InsightRefusal | null {
  if (!tenant || m?.personId !== asker || m.status !== 'active' || m.tenantId !== tenant.id) return 'not_member';
  if (holds(m, MANAGERS)) return null;
  if (!tenant.enabled || tenant.status !== 'active') return 'tenant_suspended';
  return teacher ? null : 'not_allowed';
}

/** Plan a lesson to teach again: a teacher of the class or a manager, in an active tenant. */
export function mayPlanReteach(asker: string, tenant: Tenant | null, m: Membership | null, teacher: boolean): InsightRefusal | null {
  if (!tenant || m?.personId !== asker || m.status !== 'active' || m.tenantId !== tenant.id) return 'not_member';
  if (tenant.status !== 'active' || !tenant.enabled) return 'tenant_suspended';
  return holds(m, MANAGERS) || teacher ? null : 'not_allowed';
}

export interface InsightFilter {
  /** a subject (or a Roadmap's subjects, by prefix, as share terms name them) */
  readonly subject?: string | null;
  /** epoch ms: answers from then on */
  readonly from?: number | null;
  /** the fewest learners a cell is shown for */
  readonly k?: number;
  /** exercises the content-quality analysis voided (docs/adr/048), by `voidedKey`: their answers count for nothing */
  readonly voided?: ReadonlySet<string>;
}

/** An exercise's key in `InsightFilter.voided`. */
export const voidedKey = (subject: string, item: string): string => `${subject}\u0000${item}`;

interface Answer {
  readonly learner: string;
  readonly subject: string;
  readonly item: string;
  readonly hlc: string;
  readonly id: string;
  readonly ok: boolean;
  readonly choice: string | null;
}
interface Total {
  readonly learner: string;
  readonly subject: string;
  readonly count: number;
  readonly correct: number;
}

const bp = (part: number, whole: number): number => (whole > 0 ? Math.round((part * 10_000) / whole) : 0);
/** how sure a share is: its 95 % Wilson interval, in basis points (few learners, a wide range) */
export function wilson(part: number, whole: number): readonly [number, number] {
  if (whole <= 0) return [0, 10_000];
  const z = 1.96;
  const p = part / whole;
  const d = 1 + (z * z) / whole;
  const centre = (p + (z * z) / (2 * whole)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / whole + (z * z) / (4 * whole * whole))) / d;
  return [Math.max(0, Math.round((centre - half) * 10_000)), Math.min(10_000, Math.round((centre + half) * 10_000))];
}
const choiceOf = (v: unknown): string | null =>
  typeof v === 'number' && Number.isSafeInteger(v) ? String(v) : typeof v === 'string' && v.length > 0 ? v : null;
const count = (v: unknown): number => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : 0);
const cellKey = (subject: string, item: string): string => `${subject}\u0000${item}`;
const byStamp = (a: Answer, b: Answer): number => (a.hlc < b.hlc ? -1 : a.hlc > b.hlc ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The answers and daily totals of the events that fall under the filter. */
function read(events: readonly SharedEvent[], f: InsightFilter): { answers: Answer[]; totals: Total[] } {
  const answers: Answer[] = [];
  const totals: Total[] = [];
  for (const e of events) {
    if (e.type !== 'answer.given' || !e.subject) continue;
    if (f.subject && !subjectCovered({ subjects: [f.subject] }, e.subject)) continue;
    if (f.from != null && !(stampTime(e.hlc) >= f.from)) continue;
    if (e.detail === 'aggregate') {
      const n = count(e.data['count']);
      if (n > 0) totals.push({ learner: e.personId, subject: e.subject, count: n, correct: Math.min(n, count(e.data['correct'])) });
      continue;
    }
    if (!e.item || typeof e.data['ok'] !== 'boolean') continue;
    if (f.voided?.has(voidedKey(e.subject, e.item))) continue;
    answers.push({
      learner: e.personId,
      subject: e.subject,
      item: e.item,
      hlc: e.hlc,
      id: e.eventId,
      ok: e.data['ok'],
      choice: choiceOf(e.data['choice']),
    });
  }
  answers.sort(byStamp);
  return { answers, totals };
}

/** Each learner's last answer to each item. */
function lastAnswers(answers: readonly Answer[]): Map<string, Map<string, Answer>> {
  const by = new Map<string, Map<string, Answer>>();
  for (const a of answers) {
    const k = cellKey(a.subject, a.item);
    const m = by.get(k) ?? new Map<string, Answer>();
    m.set(a.learner, a);
    by.set(k, m);
  }
  return by;
}

export interface ItemCell {
  readonly subject: string;
  readonly item: string;
  /** learners who answered it */
  readonly learners: number;
  /** the share of them whose last answer is right (basis points) */
  readonly right: number;
  /** how sure that share is (its 95 % interval, basis points) */
  readonly range: readonly [number, number];
}
export interface StuckCell extends ItemCell {
  /** the wrong answer most of them last gave, when at least k gave it */
  readonly commonWrong?: { readonly choice: string; readonly learners: number };
}
export interface SubjectCell {
  readonly subject: string;
  readonly learners: number;
  readonly answers: number;
  /** the share of answers that were right (basis points), and how sure it is */
  readonly right: number;
  readonly range: readonly [number, number];
}
export interface HelpNeeded {
  readonly learnerId: string;
  /** items: their last answer per item (raw sharing); answers: every answer counted (daily totals) */
  readonly basis: 'items' | 'answers';
  readonly n: number;
  readonly right: number;
}
export interface ReteachSuggestion {
  readonly subject: string;
  readonly item: string;
  readonly choice: string;
  /** the learners whose last answer to the item is still this wrong one */
  readonly learners: readonly string[];
}
export interface ClassInsight {
  /** the learners enrolled in the class, and how many of them share answers in the filter */
  readonly learners: number;
  readonly sharing: number;
  readonly knows: { readonly items: readonly ItemCell[]; readonly subjects: readonly SubjectCell[] };
  readonly stuck: readonly StuckCell[];
  readonly needHelp: readonly HelpNeeded[];
  readonly reteach: readonly ReteachSuggestion[];
  /** cells held back because fewer than k learners are counted in them */
  readonly hidden: number;
}

/** The four questions, from the class's shared answers; `learners`: the class's enrolled learners. */
export function classInsight(events: readonly SharedEvent[], learners: readonly string[], f: InsightFilter = {}): ClassInsight {
  const k = f.k ?? K_MIN;
  const enrolled = new Set(learners);
  const { answers, totals } = read(
    events.filter(e => enrolled.has(e.personId)),
    f,
  );
  let hidden = 0;
  const last = lastAnswers(answers);

  // items: who answered, and how many of them are right now
  const items: StuckCell[] = [];
  for (const [key, who] of last) {
    const [subject = '', item = ''] = key.split('\u0000');
    const n = who.size;
    if (n < k) {
      hidden++;
      continue;
    }
    const right = [...who.values()].filter(a => a.ok).length;
    const wrongs = new Map<string, number>();
    for (const a of who.values()) if (!a.ok && a.choice !== null) wrongs.set(a.choice, (wrongs.get(a.choice) ?? 0) + 1);
    const top = [...wrongs].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
    items.push({
      subject,
      item,
      learners: n,
      right: bp(right, n),
      range: wilson(right, n),
      ...(top && top[1] >= k ? { commonWrong: { choice: top[0], learners: top[1] } } : {}),
    });
  }
  const order = (a: { subject: string; item: string }, b: { subject: string; item: string }) =>
    a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : a.item < b.item ? -1 : 1;
  const known = items
    .filter(c => c.right >= KNOWN_BP)
    .map(({ subject, item, learners: n, right, range }) => ({ subject, item, learners: n, right, range }))
    .sort((a, b) => b.right - a.right || order(a, b));
  const stuck = items.filter(c => c.right <= STUCK_BP).sort((a, b) => a.right - b.right || b.learners - a.learners || order(a, b));

  // subjects: every answer counted, raw and daily totals together
  const subj = new Map<string, { learners: Set<string>; answers: number; right: number }>();
  const add = (subject: string, learner: string, n: number, right: number) => {
    const s = subj.get(subject) ?? { learners: new Set<string>(), answers: 0, right: 0 };
    s.learners.add(learner);
    s.answers += n;
    s.right += right;
    subj.set(subject, s);
  };
  for (const a of answers) add(a.subject, a.learner, 1, a.ok ? 1 : 0);
  for (const t of totals) add(t.subject, t.learner, t.count, t.correct);
  const subjects: SubjectCell[] = [];
  for (const [subject, s] of subj) {
    if (s.learners.size < k) {
      hidden++;
      continue;
    }
    subjects.push({
      subject,
      learners: s.learners.size,
      answers: s.answers,
      right: bp(s.right, s.answers),
      range: wilson(s.right, s.answers),
    });
  }
  subjects.sort((a, b) => (a.subject < b.subject ? -1 : 1));

  // who needs help: their last answers (raw), or every answer counted (daily totals only)
  const perLearner = new Map<string, { items: number; right: number }>();
  for (const who of last.values())
    for (const a of who.values()) {
      const p = perLearner.get(a.learner) ?? { items: 0, right: 0 };
      p.items++;
      if (a.ok) p.right++;
      perLearner.set(a.learner, p);
    }
  const perTotals = new Map<string, { answers: number; right: number }>();
  for (const t of totals) {
    const p = perTotals.get(t.learner) ?? { answers: 0, right: 0 };
    p.answers += t.count;
    p.right += t.correct;
    perTotals.set(t.learner, p);
  }
  const needHelp: HelpNeeded[] = [];
  for (const learnerId of [...new Set([...perLearner.keys(), ...perTotals.keys()])].sort()) {
    const raw = perLearner.get(learnerId);
    const agg = perTotals.get(learnerId);
    const h: HelpNeeded | null = raw
      ? { learnerId, basis: 'items', n: raw.items, right: bp(raw.right, raw.items) }
      : agg
        ? { learnerId, basis: 'answers', n: agg.answers, right: bp(agg.right, agg.answers) }
        : null;
    if (h && h.n >= HELP_MIN_ITEMS && h.right <= HELP_BP) needHelp.push(h);
  }
  // in the order of their ids: a list of who to help, never a ranking

  // what to teach again: a wrong answer k learners or more still give last
  const reteach: ReteachSuggestion[] = [];
  for (const [key, who] of last) {
    if (who.size < k) continue;
    const [subject = '', item = ''] = key.split('\u0000');
    const groups = new Map<string, string[]>();
    for (const a of who.values()) if (!a.ok && a.choice !== null) groups.set(a.choice, [...(groups.get(a.choice) ?? []), a.learner]);
    for (const [choice, group] of groups) if (group.length >= k) reteach.push({ subject, item, choice, learners: group.sort() });
  }
  reteach.sort((a, b) => b.learners.length - a.learners.length || order(a, b) || (a.choice < b.choice ? -1 : 1));

  return {
    learners: enrolled.size,
    sharing: new Set([...answers.map(a => a.learner), ...totals.map(t => t.learner)]).size,
    knows: { items: known, subjects },
    stuck,
    needHelp,
    reteach,
    hidden,
  };
}

export interface WrongCell {
  readonly choice: string;
  /** learners who ever gave it, and how often it was given */
  readonly learners: number;
  readonly answers: number;
  readonly misconception?: string;
  readonly failure?: string;
}
export interface ItemMap {
  readonly subject: string;
  readonly item: string;
  readonly learners: number;
  readonly answers: number;
  readonly wrong: readonly WrongCell[];
}
export interface MisconceptionCell {
  readonly misconception: string;
  readonly learners: number;
  readonly answers: number;
  /** the options counted in it whose own cell is shown */
  readonly options: readonly { readonly subject: string; readonly item: string; readonly choice: string }[];
  /** how many other options it counts, whose own cells are held back (fewer than k learners) */
  readonly hiddenOptions?: number;
}
export interface FailureCell {
  readonly failure: string;
  readonly learners: number;
  readonly answers: number;
}
export interface MisconceptionMap {
  readonly items: readonly ItemMap[];
  readonly misconceptions: readonly MisconceptionCell[];
  readonly failures: readonly FailureCell[];
  readonly hidden: number;
}

/** The wrong answers of the class per item and option, and with the options' tags per misconception and failure. */
export function misconceptionMap(
  events: readonly SharedEvent[],
  learners: readonly string[],
  tags: readonly OptionTag[] = [],
  f: InsightFilter = {},
): MisconceptionMap {
  const k = f.k ?? K_MIN;
  const enrolled = new Set(learners);
  const { answers } = read(
    events.filter(e => enrolled.has(e.personId)),
    f,
  );
  // a tag that names its subject is for that subject's item only; one without, for the item in every subject
  const tagOf = (subject: string, item: string, choice: string): OptionTag | undefined =>
    tags.find(t => t.item === item && t.choice === choice && t.subject === subject) ??
    tags.find(t => t.item === item && t.choice === choice && t.subject === undefined);
  let hidden = 0;

  const perItem = new Map<string, { learners: Set<string>; answers: number; wrong: Map<string, { learners: Set<string>; n: number }> }>();
  for (const a of answers) {
    const key = cellKey(a.subject, a.item);
    const c = perItem.get(key) ?? {
      learners: new Set<string>(),
      answers: 0,
      wrong: new Map<string, { learners: Set<string>; n: number }>(),
    };
    c.learners.add(a.learner);
    c.answers++;
    if (!a.ok && a.choice !== null) {
      const w = c.wrong.get(a.choice) ?? { learners: new Set<string>(), n: 0 };
      w.learners.add(a.learner);
      w.n++;
      c.wrong.set(a.choice, w);
    }
    perItem.set(key, c);
  }

  const items: ItemMap[] = [];
  const mis = new Map<
    string,
    { learners: Set<string>; answers: number; options: { subject: string; item: string; choice: string }[]; hiddenOptions: number }
  >();
  const fail = new Map<string, { learners: Set<string>; answers: number }>();
  for (const [key, c] of perItem) {
    const [subject = '', item = ''] = key.split('\u0000');
    // misconceptions and failures are counted over every option, shown or not: their own cells are held back alone
    for (const [choice, w] of c.wrong) {
      const t = tagOf(subject, item, choice);
      if (t?.misconception) {
        const m = mis.get(t.misconception) ?? { learners: new Set<string>(), answers: 0, options: [], hiddenOptions: 0 };
        for (const l of w.learners) m.learners.add(l);
        m.answers += w.n;
        // the option itself is named only where its own cell is shown (S2-23); the others are counted
        if (c.learners.size >= k && w.learners.size >= k) m.options.push({ subject, item, choice });
        else m.hiddenOptions++;
        mis.set(t.misconception, m);
      }
      if (t?.failure) {
        const x = fail.get(t.failure) ?? { learners: new Set<string>(), answers: 0 };
        for (const l of w.learners) x.learners.add(l);
        x.answers += w.n;
        fail.set(t.failure, x);
      }
    }
    if (c.learners.size < k) {
      hidden++;
      continue;
    }
    const wrong: WrongCell[] = [];
    for (const [choice, w] of c.wrong) {
      if (w.learners.size < k) {
        hidden++;
        continue;
      }
      const t = tagOf(subject, item, choice);
      wrong.push({
        choice,
        learners: w.learners.size,
        answers: w.n,
        ...(t?.misconception ? { misconception: t.misconception } : {}),
        ...(t?.failure ? { failure: t.failure } : {}),
      });
    }
    wrong.sort((a, b) => b.learners - a.learners || b.answers - a.answers || (a.choice < b.choice ? -1 : 1));
    items.push({ subject, item, learners: c.learners.size, answers: c.answers, wrong });
  }
  items.sort(
    (a, b) =>
      (b.wrong[0]?.learners ?? 0) - (a.wrong[0]?.learners ?? 0) ||
      (a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : a.item < b.item ? -1 : 1),
  );

  const misconceptions: MisconceptionCell[] = [];
  for (const [misconception, m] of mis) {
    if (m.learners.size < k) {
      hidden++;
      continue;
    }
    misconceptions.push({
      misconception,
      learners: m.learners.size,
      answers: m.answers,
      options: m.options,
      ...(m.hiddenOptions ? { hiddenOptions: m.hiddenOptions } : {}),
    });
  }
  misconceptions.sort((a, b) => b.learners - a.learners || b.answers - a.answers || (a.misconception < b.misconception ? -1 : 1));
  const failures: FailureCell[] = [];
  for (const [failure, x] of fail) {
    if (x.learners.size < k) {
      hidden++;
      continue;
    }
    failures.push({ failure, learners: x.learners.size, answers: x.answers });
  }
  failures.sort((a, b) => b.learners - a.learners || b.answers - a.answers || (a.failure < b.failure ? -1 : 1));
  return { items, misconceptions, failures, hidden };
}

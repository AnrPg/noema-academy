/**
 * L2 of the learner model: evidence with its observation condition (ADR 025; design doc D §3, feature Ξ1). The model is
 * not fed "right or wrong" but evidence that knows how it arose:
 *
 *  independent  no hint, nothing revealed, a new case            full weight for mastery
 *  supported    after a hint H1–H5 (or an activity's hints)       counts for autonomy as a level of help, not for mastery
 *  after_reveal the same exercise again after its solution         0 for diagnosis and mastery (practice)
 *  repeat       the same exercise again within 10 minutes          reduced (0.5)
 *  diagnostic   a probe: no teaching move before it                full for diagnosis
 *  graded       an exam (mode exam) or a graded tutor exercise     full
 *  self_report  “I know it already”                               a weak prior, never mastery
 *  invalid      ⚑ in force on the exercise, or “the app got in the way” for that answer   0, and what rested on it is recomputed
 *
 * Every piece also has a family: the same exercise in the same session is one incident, so three actions there count once
 * (only the first counts). Boss and lightning answers are independent (mode boss, lightning); the hints of an activity make
 * it supported. Evidence is a projection: rebuilt from L0 whenever a rule changes; ⚑ simply makes the next rebuild leave
 * the exercise's evidence out.
 */
import { flaggedItems, sessionsOf, type Observation } from '../l0/observations.ts';
import { exerciseIn, type ContentIndex } from '../l0/content.ts';

export const EVIDENCE_VERSION = 1;

export type EvidenceCondition =
  'independent' | 'supported' | 'after_reveal' | 'repeat' | 'diagnostic' | 'graded' | 'self_report' | 'invalid';

export interface Evidence {
  /** the observation's id (the log event) */
  readonly id: string;
  readonly subject: string;
  readonly item: string;
  /** the learnable it is evidence about (the exercise's lr; else the exercise or card itself) */
  readonly learnable: string;
  readonly kind: 'answer' | 'activity' | 'card' | 'tutor';
  readonly at: number;
  readonly day: string;
  readonly ok: boolean;
  readonly condition: EvidenceCondition;
  /** the hint level used (0 none) */
  readonly help: number;
  /** the incident it belongs to: subject|item|session index */
  readonly family: string;
  /** the first of its family (only those count) */
  readonly counted: boolean;
  /** weight for mastery */
  readonly w: number;
  /** why it is invalid, when it is */
  readonly invalid?: 'item_defect' | 'interface_barrier';
}

export const WEIGHT: Readonly<Record<EvidenceCondition, number>> = Object.freeze({
  independent: 1,
  graded: 1,
  diagnostic: 1,
  repeat: 0.5,
  supported: 0,
  after_reveal: 0,
  self_report: 0,
  invalid: 0,
});

const REPEAT_MS = 10 * 60_000;
const SOURCES = new Set(['answer', 'activity', 'card', 'tutor']);

/** The evidence of the observations, in their order. */
export function evidenceOf(obs: readonly Observation[], content?: ContentIndex): Evidence[] {
  const flagged = flaggedItems(obs);
  const interfaceFor = new Set(
    obs.filter(o => o.kind === 'cause' && o.label === 'interface').map(o => o.ref ?? `@${o.subject ?? ''}|${o.item ?? ''}|${o.hlc}`),
  );
  // a cause without its answer's id names the latest answer of that exercise before it
  const latestAnswer = new Map<string, string>();
  for (const o of obs) {
    const k = `${o.subject ?? ''}|${o.item ?? ''}`;
    if (o.kind === 'answer') latestAnswer.set(k, o.id);
    else if (o.kind === 'cause' && o.label === 'interface' && o.ref === undefined) {
      const a = latestAnswer.get(k);
      if (a) interfaceFor.add(a);
    }
  }
  const sources = obs.filter(o => SOURCES.has(o.kind) && o.item !== undefined && o.subject !== undefined && o.ok !== undefined);
  const sessionOf = new Map<string, number>();
  sessionsOf(obs).forEach((s, i) => {
    for (const o of s) sessionOf.set(o.id, i);
  });
  const lastAt = new Map<string, number>();
  const familiesSeen = new Set<string>();
  const out: Evidence[] = [];
  for (const o of sources) {
    const subject = o.subject ?? '',
      item = o.item ?? '';
    const key = `${subject}|${item}`;
    const kind = o.kind as Evidence['kind'];
    const learnable = (kind === 'answer' || kind === 'activity' ? exerciseIn(content, subject, item)?.lr : undefined) ?? item;
    const help = o.hints ?? 0;
    const before = lastAt.get(`${kind}|${key}`);
    let condition: EvidenceCondition;
    let invalid: Evidence['invalid'];
    if (flagged.has(key)) {
      condition = 'invalid';
      invalid = 'item_defect';
    } else if (interfaceFor.has(o.id)) {
      condition = 'invalid';
      invalid = 'interface_barrier';
      // help and a revealed solution come first: an exam or probe answer given with them is no independent evidence
    } else if (help > 0) condition = 'supported';
    else if (o.firstTry === false) condition = 'after_reveal';
    else if (kind === 'tutor' || o.mode === 'exam') condition = 'graded';
    else if (o.probe === true) condition = 'diagnostic';
    else if (kind !== 'card' && before !== undefined && o.at - before < REPEAT_MS && o.mode !== 'boss' && o.mode !== 'lightning')
      condition = 'repeat';
    else condition = 'independent';
    lastAt.set(`${kind}|${key}`, o.at);
    const family = `${key}|${String(sessionOf.get(o.id) ?? 0)}`;
    const counted = condition !== 'invalid' && !familiesSeen.has(family);
    if (counted) familiesSeen.add(family);
    out.push(
      Object.freeze({
        id: o.id,
        subject,
        item,
        learnable,
        kind,
        at: o.at,
        day: o.day,
        ok: o.ok === true,
        condition,
        help,
        family,
        counted,
        w: counted ? WEIGHT[condition] : 0,
        ...(invalid ? { invalid } : {}),
      }),
    );
  }
  return out;
}

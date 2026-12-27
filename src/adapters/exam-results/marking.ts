/**
 * S1-MARK's marking as the other features read an exam's final results (docs/adr/089, 090, 091): one adapter over the
 * TenancyTx's MarkingStore, read only, for memory and postgres alike. Read in the caller's unit of work, so row-level
 * security applies: the exam's staff read every script and response; others read nothing here.
 *
 *  · markingExtension — LX-EXAM's MarkingExtension (src/ports/exam-results.ts). The scores are final once a person
 *    released the results (the setup's status `released`); before that, null. The round is 1 at the release and grows by
 *    one with each upheld appeal (a regrade after the release: the only way a released mark changes), whose decision is
 *    then the finalisation's moment and person. The written responses are the released scripts' items (their final
 *    points, after reconciliation and appeals) with the option a learner chose of a choice item, as an index into the
 *    item version's options in their original order (the response keeps the variant's shuffle). Marking records no help
 *    given while answering, so no response is `supported` (an accommodation shows in the sitting's `comparable`).
 *  · markedResponses — S1-GRD's ItemResponseSource (src/ports/item-responses.ts) for IRT: each released script's item
 *    scores. A right-or-wrong item (choice, short: the key's full points or none) is 0/1; any other item's points are its
 *    categories, in half points when a mark of it has a half (IRT reads whole categories). Whether an item is right or
 *    wrong is its version's kind (or another learner's response to it), so a learner who left it unanswered scores 0
 *    on the same scale.
 */
import type { Finalisation } from '../../contracts/exam-diagnosis.ts';
import type { ItemKind } from '../../contracts/exams.ts';
import type { ItemResponse } from '../../contracts/grades.ts';
import type { Response, Script } from '../../contracts/marking.ts';
import type { MarkingExtension, WrittenResponse } from '../../ports/exam-results.ts';
import type { ItemResponseSource } from '../../ports/item-responses.ts';
import type { TenancyTx } from '../../ports/tenancy.ts';

const at = (code: string, position: number): string => `${code}#${String(position)}`;

/** The released scripts of an exam the person may read, with their responses by code and position. */
async function released(tx: TenancyTx, tenantId: string, examId: string): Promise<{ scripts: Script[]; responses: Map<string, Response> }> {
  const scripts = (await tx.marking.scripts(tenantId, examId)).filter(s => s.status === 'released');
  const responses = new Map<string, Response>();
  if (scripts.length) for (const r of await tx.marking.responses(tenantId, examId)) responses.set(at(r.code, r.position), r);
  return { scripts, responses };
}

/** The option chosen as an index into the version's options (one option only; the variant's order undone). */
function choiceOf(r: Response | undefined): number | null {
  const chosen = r?.kind === 'choice' ? r.answer?.choices : undefined;
  if (!r || chosen?.length !== 1) return null;
  const p = chosen[0] as number;
  return r.order.length ? (r.order[p] ?? null) : p;
}

export const markingExtension: MarkingExtension = {
  async finalisation(tx, tenantId, examId): Promise<Finalisation | null> {
    const setup = await tx.marking.setup(tenantId, examId);
    if (!setup || setup.status !== 'released' || setup.finalisedAt === null) return null;
    const upheld = (await tx.marking.appeals(tenantId, { examId, status: 'upheld' }))
      .filter(a => a.decidedAt !== null)
      .sort((a, b) => (a.decidedAt as number) - (b.decidedAt as number));
    const last = upheld.at(-1);
    return {
      finalisedAt: last?.decidedAt ?? setup.releasedAt ?? setup.finalisedAt,
      finalisedBy: last?.decidedBy ?? setup.releasedBy ?? setup.finalisedBy ?? setup.updatedBy,
      round: 1 + upheld.length,
    };
  },
  async regradedAfter(tx, tenantId, examId, learnerId, since) {
    // the learner's own upheld appeals (row-level security: theirs, their ward's, or the exam's staff's)
    return (await tx.marking.appeals(tenantId, { examId, status: 'upheld' })).some(
      a => a.learnerId === learnerId && a.decidedAt !== null && a.decidedAt > since,
    );
  },
  async written(tx, tenantId, examId): Promise<readonly WrittenResponse[]> {
    const { scripts, responses } = await released(tx, tenantId, examId);
    const out: WrittenResponse[] = [];
    for (const s of scripts)
      for (const i of s.items) {
        const r = responses.get(at(s.code, i.position));
        out.push({
          learnerId: s.learnerId,
          itemId: i.itemId,
          version: i.version,
          points: i.points,
          choice: choiceOf(r),
          supported: false,
        });
      }
    return out;
  },
};

const RIGHT_OR_WRONG: readonly ItemKind[] = ['choice', 'short'];

export const markedResponses: ItemResponseSource = {
  async entries(tx, tenantId, examId) {
    if (!(await tx.marking.setup(tenantId, examId))) return null;
    return new Set((await tx.marking.scripts(tenantId, examId)).flatMap(s => s.entries));
  },
  async responses(tx, tenantId, examId) {
    const setup = await tx.marking.setup(tenantId, examId);
    if (!setup) return null;
    const { scripts, responses } = await released(tx, tenantId, examId);
    // right or wrong is the item version's kind (S2-12), not whether this learner's response row is there: an unanswered
    // choice item scores 0 on the same 0/1 scale as the answered ones
    const kinds = new Map<string, ItemKind>();
    const refs = new Map<string, { itemId: string; version: number }>();
    for (const s of scripts)
      for (const i of s.items) refs.set(`${i.itemId}@${String(i.version)}`, { itemId: i.itemId, version: i.version });
    if (refs.size)
      for (const v of await tx.exams.itemVersions(tenantId, [...refs.values()]))
        kinds.set(`${v.itemId}@${String(v.version)}`, v.content.kind);
    for (const s of scripts)
      for (const i of s.items) {
        const key = `${i.itemId}@${String(i.version)}`;
        const kind = responses.get(at(s.code, i.position))?.kind;
        if (!kinds.has(key) && kind !== undefined) kinds.set(key, kind);
      }
    const marks: { learnerId: string; item: string; points: number; max: number; binary: boolean }[] = [];
    for (const s of scripts)
      for (const i of s.items) {
        const item = `${i.itemId}@${String(i.version)}`;
        const kind = kinds.get(item);
        marks.push({
          learnerId: s.learnerId,
          item,
          points: i.points,
          max: i.max,
          binary: kind !== undefined && RIGHT_OR_WRONG.includes(kind),
        });
      }
    const halves = new Set(marks.filter(m => !Number.isInteger(m.points) || !Number.isInteger(m.max)).map(m => m.item));
    return marks.map((m): ItemResponse => {
      if (m.binary) return { learnerId: m.learnerId, item: m.item, score: m.points >= m.max && m.max > 0 ? 1 : 0, max: 1 };
      const k = halves.has(m.item) ? 2 : 1;
      return { learnerId: m.learnerId, item: m.item, score: Math.round(m.points * k), max: Math.round(m.max * k) };
    });
  },
};

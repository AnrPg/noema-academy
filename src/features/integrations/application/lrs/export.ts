/**
 * integ.export_xapi (plan S1-LRS, docs/adr/097, in S1-REP's exports, docs/adr/095): a class's learning over a term of the
 * school's calendar as xAPI statements, a file the school takes to its learning record store or keeps.
 *
 *  · The same statements the LRS's send queue makes (`statementOf`, src/features/integrations/domain/lrs/statements.ts),
 *    with the same ids: the facts come from LrsStore.exportSource as inst.lrs_enqueue reads them — the kinds the school
 *    chose, no learner an erasure is under way for, and on the basis of consent only learners whose consent to
 *    learning_data is given.
 *  · Data minimisation as the LRS's: the actor is the school's pseudonym of the learner (an HMAC under the school's key,
 *    opened with the server's key only here and never shown) or the learner's id in the school's roster (a learner without
 *    one is left out and counted); never a name or an e-mail.
 *  · S1-REP's `keepExport` keeps the receipt (rows, sha-256, never the content), audits it and emits XapiExportRequested;
 *    `xapiRegenerate` is S1-REP's `ExportDeps.regenerate` for the kind `xapi`, so integ.get_export makes it again (the same,
 *    unless the facts, the settings or the key changed since).
 *  · A manager, a person (an agent's or a service's call is refused: person_acts), behind both switches: `report_exports`
 *    (the exports) and `lrs` (the learning record store). The school's LRS must be connected: its settings say how
 *    learners are named.
 */
import { NoemaError } from '../../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../../kernel/result.ts';
import type { LrsRule, XapiStatement } from '../../../../contracts/lrs.ts';
import { SCHOOL_REPORT_LIMITS as L } from '../../../../contracts/school-reports.ts';
import type { SecretBox } from '../../../../ports/sso.ts';
import type { TenancyTx } from '../../../../ports/tenancy.ts';
import { featureOn, switchedOff } from '../../../org/application/features.ts';
import type { CallContext, OperationBus } from '../../../platform/application/operation-bus.ts';
import { addDays } from '../../../org/domain/calendar.ts';
import { instantOf } from '../../../planning/domain/schedule/time.ts';
import { timeZoneOf } from '../../../assignments/application/workload.ts';
import { isManager, reportKit, type ReportKit, type ReportsDeps } from '../../../analytics/application/report-access.ts';
import { statementOf } from '../../domain/lrs/statements.ts';
import { contentView, keepExport, receiptView, type ExportContent, type Regenerate } from '../exports.ts';

export interface XapiExportDeps extends ReportsDeps {
  /** opens the school's sealed pseudonym key (null: NOEMA_SECRETS_KEY unset) */
  readonly secrets: SecretBox | null;
  /** HMAC-SHA-256 of a message under a hex key, as hex (the pseudonym, as the worker makes it) */
  readonly hmac: (keyHex: string, message: string) => Promise<string>;
}

interface XapiInput {
  readonly tenantId: string;
  readonly classId: string;
  readonly termId: string;
}

type XapiContent = ExportContent & { readonly statements: number; readonly withoutRosterId: number };

/** The statements of a class over a term, after the caller's checks (the switch `lrs`, a manager, the class, the term). */
async function xapiContent(
  tx: TenancyTx,
  ctx: CallContext,
  k: ReportKit,
  d: XapiExportDeps,
  op: string,
  input: XapiInput,
): Promise<Result<XapiContent>> {
  const lrsRefuse = async (rule: LrsRule, message: string): Promise<Result<never>> => {
    await k.denied(tx, ctx, input.tenantId, op, input.classId, rule);
    return err(new NoemaError('input.constraint', message, { params: { rule } }));
  };
  if (!(await featureOn(tx, input.tenantId, 'lrs'))) {
    await k.denied(tx, ctx, input.tenantId, op, null, 'switched_off');
    return err(switchedOff(op));
  }
  if (!(await isManager(tx, input.tenantId))) return k.notAllowed(tx, ctx, input.tenantId, op, input.classId);
  const space = await tx.classroom.space(input.classId);
  if (!space || space.tenantId !== input.tenantId) return k.missing(tx, ctx, input.tenantId, op, 'class', input.classId);
  const term = await tx.school.period(input.tenantId, input.termId);
  if (!term || term.kind !== 'term')
    return k.refuse(tx, ctx, input.tenantId, op, input.termId, 'term_unknown', 'There’s no such term in your school’s calendar.');
  const tz = await timeZoneOf(tx, input.tenantId);
  const from = instantOf(term.startsOn, '00:00', tz);
  const to = instantOf(addDays(term.endsOn, 1), '00:00', tz);
  const src = await tx.lrs.exportSource(input.tenantId, input.classId, from, to, L.maxExportRows + 1);
  if (!src) return lrsRefuse('not_configured', 'The school has no learning record store.');
  if (src.facts.length > L.maxExportRows)
    return k.refuse(tx, ctx, input.tenantId, op, input.classId, 'too_many', 'Too many statements for one export.', {
      max: L.maxExportRows,
    });
  let key: string | null = null;
  if (src.actor === 'pseudonym') {
    key = d.secrets ? await d.secrets.open(src.pseudonymKey) : null;
    if (key === null) return lrsRefuse('no_secrets', 'The server cannot keep secrets now: ask the operator.');
  }
  const statements: XapiStatement[] = [];
  let withoutRosterId = 0;
  for (const f of src.facts) {
    const name = key !== null ? await d.hmac(key, f.learnerId) : f.rosterId;
    if (name === null) {
      withoutRosterId++;
      continue;
    }
    statements.push(statementOf(f, src.homePage, name));
  }
  return ok({
    content: JSON.stringify(statements),
    mediaType: 'application/json',
    rows: statements.length,
    snapshotId: null,
    statements: statements.length,
    withoutRosterId,
  });
}

/** S1-REP's ExportDeps.regenerate for the kind `xapi`: the export made again from its receipt (integ.get_export). */
export const xapiRegenerate =
  (d: XapiExportDeps): Regenerate =>
  (tx, ctx, k, r) =>
    xapiContent(tx, ctx, k, d, 'integ.get_export', {
      tenantId: r.tenantId,
      classId: r.params['classId'] ?? '',
      termId: r.params['termId'] ?? '',
    });

export function handleXapiExportOperations(bus: OperationBus, d: XapiExportDeps): void {
  const k = reportKit(d, '/noema/integ');

  bus.handle('integ.export_xapi', async (input: XapiInput, ctx) => {
    const op = 'integ.export_xapi';
    return d.transact(ctx.principal.id, async tx => {
      const g = await k.gate(tx, ctx, op, input.tenantId, 'report_exports', { write: true, person: true });
      if (!g.ok) return g;
      const c = await xapiContent(tx, ctx, k, d, op, input);
      if (!c.ok) return c;
      const kept = await keepExport(tx, ctx, k, d, {
        op,
        tenantId: input.tenantId,
        kind: 'xapi',
        params: { classId: input.classId, termId: input.termId },
        content: c.value,
        eventType: 'noema.integ.XapiExportRequested.v1',
      });
      return ok({
        data: {
          receipt: receiptView(kept.receipt),
          ...contentView(c.value),
          statements: c.value.statements,
          withoutRosterId: c.value.withoutRosterId,
        },
        events: kept.events,
      });
    });
  });
}

/**
 * Early warnings (docs/adr/091, UI-4 "Early warnings", the owner's choice B): the warning column of a class's gradebook —
 * a suggestion to the class's staff, never shown to the learner or the family. agents.list_warnings for the class gives
 * each learner's warning (new or reviewed, its signals); a press on the column's pill opens the reasons in plain words
 * and the decision (I'll act — with what — , Seen, Not a concern), agents.acknowledge_warning. Nothing is sent by it.
 */
import type { MessageParams } from '../../../ports/i18n.ts';
import { html, nothing, type TemplateResult } from 'lit';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { WARNING_ACTIONS, type SignalKind, type WarningAction, type WarningDecision } from '../../../contracts/grades.ts';

export interface WireSignal {
  readonly kind: SignalKind;
  readonly key: string;
  readonly params: Readonly<Record<string, number>>;
}
export interface WireWarning {
  readonly status: 'new' | 'reviewed';
  readonly signals: readonly WireSignal[];
  readonly review?: { readonly decision: WarningDecision; readonly reviewedAt: string };
}
export type ClassWarnings = ReadonlyMap<string, WireWarning>;

/** a class's warnings by learner (null: the column is not shown — switched off, or not the person's to read) */
export async function classWarnings(ctx: InstContext, classId: string): Promise<ClassWarnings | null> {
  try {
    const r = await ctx.ops.agentsListWarnings({ tenantId: ctx.tenant.id, classId });
    const rows = r.classes[0]?.learners ?? [];
    return new Map(rows.flatMap(l => (l.warning ? [[l.learnerId, l.warning as WireWarning] as const] : [])));
  } catch {
    return null;
  }
}

/** the words of a signal (its key with what was measured) */
export const signalText = (t: (k: string, p?: MessageParams) => string, s: WireSignal): string => t(s.key, s.params);

interface PanelHost {
  t(k: string, p?: MessageParams): string;
  who(id: string): string;
}

/** the pill of the warning column: a button that opens the reasons (or a dash: none) */
export const warningCell = (
  h: PanelHost,
  learnerId: string,
  w: WireWarning | undefined,
  open: string,
  toggle: (learnerId: string) => void,
): TemplateResult =>
  w
    ? html`<button
        type="button"
        class=${w.status === 'new' ? 'ia-pill gr-warn gr-wpill' : 'ia-pill gr-wpill'}
        aria-expanded=${open === learnerId ? 'true' : 'false'}
        aria-controls="gr-wpanel"
        aria-label=${`${h.t(w.status === 'new' ? 'inst.grades.warn.suggested' : 'inst.grades.warning.reviewed')}: ${h.t('inst.grades.warn.open', { learner: h.who(learnerId) })}`}
        @click=${() => {
          toggle(learnerId);
        }}
      >
        ${h.t(w.status === 'new' ? 'inst.grades.warn.suggested' : 'inst.grades.warning.reviewed')}
      </button>`
    : html`<span class="ia-muted">—</span>`;

/** the reasons and the decision of the warning opened */
export function warningPanel(
  h: PanelHost,
  learnerId: string,
  w: WireWarning,
  state: { readonly action: WarningAction | ''; readonly busy: boolean; readonly error: string },
  on: {
    readonly action: (a: WarningAction | '') => void;
    readonly decide: (d: WarningDecision, note: string) => void;
    readonly close: () => void;
  },
): TemplateResult {
  const note = (e: Event): string =>
    ((e.currentTarget as HTMLElement).closest('.gr-wpanel')?.querySelector('textarea')?.value ?? '').trim();
  return html`<div class="ia-card gr-wpanel" id="gr-wpanel" data-learner=${learnerId}>
    <span class="ia-row"
      ><b>${h.who(learnerId)}</b
      ><span class=${w.status === 'new' ? 'ia-pill gr-warn' : 'ia-pill'}>${h.t('inst.grades.warning.' + w.status)}</span></span
    >
    <ul class="gr-reasons">
      ${w.signals.map(s => html`<li>${signalText((k, p) => h.t(k, p), s)}</li>`)}
    </ul>
    <p class="ia-muted">${h.t('inst.grades.warn.only')}</p>
    ${
      w.review
        ? html`<p class="ia-muted">
            ${h.t('inst.grades.warn.lastDecision', { decision: h.t('inst.grades.decision.' + w.review.decision) })}
          </p>`
        : nothing
    }
    <div class="gr-field">
      <label for="gr-wact">${h.t('inst.grades.warn.what')}</label>
      <select
        id="gr-wact"
        @change=${(e: Event) => {
          on.action((e.target as HTMLSelectElement).value as WarningAction | '');
        }}
      >
        <option value="">${h.t('inst.grades.warn.pickAction')}</option>
        ${WARNING_ACTIONS.map(a => html`<option value=${a} ?selected=${state.action === a}>${h.t('inst.grades.action.' + a)}</option>`)}
      </select>
    </div>
    <div class="gr-field">
      <label for="gr-wnote">${h.t('inst.grades.warn.note')}</label>
      <textarea id="gr-wnote" maxlength="1000"></textarea>
    </div>
    ${state.error ? html`<p class="ia-err gr-err" role="alert">${state.error}</p>` : nothing}
    <div class="ia-actions">
      <button
        type="button"
        class="ia-btn gr-primary"
        data-decide="act"
        ?disabled=${state.busy}
        @click=${(e: Event) => {
          on.decide('act', note(e));
        }}
      >
        ${h.t('inst.grades.decision.act')}
      </button>
      <button
        type="button"
        class="ia-btn"
        data-decide="seen"
        ?disabled=${state.busy}
        @click=${(e: Event) => {
          on.decide('seen', note(e));
        }}
      >
        ${h.t('inst.grades.decision.seen')}
      </button>
      <button
        type="button"
        class="ia-btn"
        data-decide="not_a_concern"
        ?disabled=${state.busy}
        @click=${(e: Event) => {
          on.decide('not_a_concern', note(e));
        }}
      >
        ${h.t('inst.grades.decision.not_a_concern')}
      </button>
      <button type="button" class="ia-btn" @click=${on.close}>${h.t('inst.grades.warn.close')}</button>
    </div>
  </div>`;
}

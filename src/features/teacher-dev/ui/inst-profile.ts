/**
 * #/inst/teaching/training/profile — the teacher's diagnostic competence (docs/adr/063): over their completed diagnoses,
 * per criterion (accuracy, probing, reconstruction, assessment) the mean, the mean of the latest three and the latest
 * (tdev.get_diagnostic_profile). Private.
 *
 * The owner's layout (phase 3 choices, "A · Four bars with a tip"): each criterion as a bar with a short line; the ⓘ says
 * what it measures, what raises it and the recent scores. The weakest is named; one button leads to a diagnosis.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { DIAGNOSTIC_CRITERIA } from '../../../contracts/tdev.ts';
import { InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import { linkBtn, muted, row, TrainScreen } from './inst-base.ts';

export class TrainingProfile extends TrainScreen {
  #data = new InstLoad(this, ctx => ctx.ops.tdevGetDiagnosticProfile({ tenantId: ctx.tenant.id }));

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const practise = linkBtn(this.t('inst.tdev.profile.practise'), 'play', c.href('training.practice', {}, { kind: 'diagnosis' }), true);
    return html`<section class="ia-page ia-training it-profile">
      ${this.head(this.t('inst.tdev.profile.title'))}
      ${this.#data.render(this.i18n, p => {
        if (!p.diagnoses) return html`${muted(this.t('inst.tdev.profile.none'))}${row(practise)}`;
        return html`${muted(this.t('inst.tdev.profile.from', { n: p.diagnoses }))}
          <ul class="ia-list">
            ${DIAGNOSTIC_CRITERIA.map(k => {
              const x = p.criteria.find(y => y.criterion === k);
              const tip = html`${this.t('inst.tdev.profile.tip.' + k)}
              ${x?.recent !== undefined ? html`<br />${this.t('inst.tdev.profile.recent', { score: this.score(x.recent) })}` : nothing}
              ${x?.latest !== undefined ? html`<br />${this.t('inst.tdev.profile.latest', { score: this.score(x.latest) })}` : nothing}`;
              const weak = p.weakest === k;
              return html`<li class=${weak ? 'ia-item it-crit it-weak' : 'ia-item it-crit'} data-criterion=${k}>
                <span class="ia-row it-split"
                  ><b>${this.t('inst.tdev.criterion.' + k)}</b>${instTip(this.t.bind(this), tip)}<span class="it-val"
                    >${x?.mean !== undefined ? this.score(x.mean) : '–'}</span
                  ></span
                >
                <span class="it-meter" aria-hidden="true"><i style=${`width:${String(Math.round((x?.mean ?? 0) / 100))}%`}></i></span>
                <span class="ia-muted"
                  >${this.t('inst.tdev.profile.line.' + k)}${weak ? html` · <b>${this.t('inst.tdev.profile.weakest')}</b>` : nothing}</span
                >
              </li>`;
            })}
          </ul>
          ${row(practise)}`;
      })}
    </section>`;
  }
}

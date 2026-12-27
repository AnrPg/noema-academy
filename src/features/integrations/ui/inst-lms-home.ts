/**
 * #/inst/lms — the learning platforms, a card each (docs/adr/103, the owner's choice A · A card per LMS): its four
 * services as lines — launches, content picking, grades back, class lists — each with how it is doing from what Noema
 * keeps (integ.list_lti_platforms), amber when something needs a look; Connect, and Edit (or Take over, when the one who
 * connected it can no longer) on each card — for an owner only: a platform's launches sign people in, so an admin reads
 * the cards and is told who connects one (review 2 S1-R2-04).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { IntegListLtiPlatformsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instEmpty, instTip } from '../../../ui/screens/inst/kit.ts';
import { LmsScreen } from './inst-lms-kit.ts';

type Platform = IntegListLtiPlatformsOutput['platforms'][number];
type Level = 'ok' | 'warn' | 'bad' | 'idle';
interface Line {
  readonly key: string;
  readonly level: Level;
  readonly state: string;
  readonly detail: string;
}

export class LmsHome extends LmsScreen {
  #data = new InstLoad(this, ctx => ctx.ops.integListLtiPlatforms({ tenantId: ctx.tenant.id }));

  #lines(p: Platform): Line[] {
    const h = p.health;
    const n = (k: string, v: number): string => this.w(k, { n: v });
    const launch: Line = !p.registrarActive
      ? { key: 'launch', level: 'bad', state: this.w('svc.gone'), detail: this.w('svc.goneDetail') }
      : h.lastLaunchAt
        ? { key: 'launch', level: 'ok', state: this.w('svc.works'), detail: n('svc.people', h.people) }
        : { key: 'launch', level: 'idle', state: this.w('svc.notYet'), detail: this.w('svc.launchNone') };
    const picks: Line =
      h.picks > 0
        ? { key: 'picks', level: 'ok', state: this.w('svc.works'), detail: n('svc.picksToday', h.picks) }
        : { key: 'picks', level: 'idle', state: n('svc.columns', h.lineItems), detail: this.w('svc.picksNone') };
    const grades: Line =
      h.failed > 0
        ? { key: 'grades', level: 'bad', state: n('svc.failed', h.failed), detail: this.w('svc.failedDetail') }
        : h.pending > 0
          ? {
              key: 'grades',
              level: 'warn',
              state: n('svc.waiting', h.pending),
              detail: h.oldestPendingAt ? this.w('svc.oldest', { when: this.when(h.oldestPendingAt) }) : this.w('svc.retrying'),
            }
          : h.sent > 0
            ? { key: 'grades', level: 'ok', state: this.w('svc.works'), detail: n('svc.sent', h.sent) }
            : { key: 'grades', level: 'idle', state: this.w('svc.notYet'), detail: n('svc.gradeCourses', h.gradeCourses) };
    const roster: Line = h.lastRosterError
      ? { key: 'roster', level: 'warn', state: this.w('svc.rosterFailed'), detail: this.rosterError(h.lastRosterError) }
      : h.lastRosterAt
        ? {
            key: 'roster',
            level: 'ok',
            state: this.w('svc.works'),
            detail: this.w('svc.synced', { when: this.when(h.lastRosterAt), n: h.rosterSyncing }),
          }
        : { key: 'roster', level: 'idle', state: this.w('svc.notYet'), detail: n('svc.rosterCourses', h.rosterCourses) };
    return [launch, picks, grades, roster];
  }

  /** the classes whose grades were refused or wait, each a link to its gradebook (review 2 S2-R2-16) */
  #gradeClasses(p: Platform): TemplateResult | typeof nothing {
    const c = this.ctx;
    const list = p.health.gradeClasses;
    if (!c || !list.length) return nothing;
    return html`<ul class="lm-classes">
      ${list.map(
        g =>
          html`<li>
            <a href=${c.href('grades.book', { classId: g.classId })}>${g.title || this.w('svc.untitled')}</a>
            <span class="ia-muted">${g.failed ? this.w('svc.failed', { n: g.failed }) : this.w('svc.waiting', { n: g.pending })}</span>
          </li>`,
      )}
    </ul>`;
  }

  #card(p: Platform): TemplateResult {
    const lines = this.#lines(p);
    const look = lines.filter(l => l.level === 'warn' || l.level === 'bad').length;
    const c = this.ctx;
    const owner = c?.can('owner') ?? false;
    return html`<li class="ia-card lm-card" data-platform=${p.platformId}>
      <div class="lm-split">
        <h2>${this.platformName(p.issuer)}</h2>
        ${
          p.status === 'disabled'
            ? html`<span class="ia-pill">${this.w('status.off')}</span>`
            : look
              ? html`<span class="ia-pill lm-warn">${this.w('status.look', { n: look })}</span>`
              : html`<span class="ia-pill lm-ok">${this.w('status.fine')}</span>`
        }
      </div>
      <ul class="ia-list" aria-label=${this.w('svc.label')}>
        ${lines.map(
          l =>
            html`<li class="lm-svc" data-svc=${l.key} data-level=${l.level}>
              <span class="lm-split"
                ><b>${this.w('svc.' + l.key)}</b
                ><span
                  class=${'ia-pill' + (l.level === 'ok' ? ' lm-ok' : l.level === 'warn' ? ' lm-warn' : l.level === 'bad' ? ' lm-bad' : '')}
                  >${l.state}</span
                ></span
              >
              <span class="ia-muted">${l.detail}</span>
              ${l.key === 'grades' && (l.level === 'bad' || l.level === 'warn') ? this.#gradeClasses(p) : nothing}
            </li>`,
        )}
      </ul>
      <div class="ia-row">
        <span class="ia-muted"
          >${this.w('deployments', { n: p.deploymentIds.length })}${instTip(k => this.t(k), this.w('deploymentsTip'))}</span
        >
        ${
          c && owner
            ? html`<a class="ia-btn" href=${c.href('lms.connect', {}, { platform: p.platformId })}
                >${icon('edit')}<span>${this.w(p.registrarActive ? 'edit' : 'takeOver')}</span></a
              >`
            : nothing
        }
      </div>
    </li>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const owner = c.can('owner');
    return html`<section class="ia-page ia-lms lm-home">
      <div class="ia-head">
        <h1>${this.w('home.title')}</h1>
        ${owner ? html`<a class="ia-btn" href=${c.href('lms.connect')}>${icon('plus')}<span>${this.w('connect.button')}</span></a>` : nothing}
      </div>
      ${owner ? nothing : html`<p class="lm-note lm-owners" role="note">${icon('lock')}<span>${this.w('ownerOnly')}</span></p>`}
      ${this.#data.render(this.i18n, d =>
        d.platforms.length
          ? html`${d.keysReady ? nothing : html`<p class="lm-note" role="note">${icon('alert')}<span>${this.w('keysUnset')}</span></p>`}
              <ul class="ia-list">
                ${d.platforms.map(p => this.#card(p))}
              </ul>`
          : instEmpty(
              this.w('home.empty'),
              owner
                ? {
                    label: this.w('connect.button'),
                    run: () => {
                      c.go(c.href('lms.connect'));
                    },
                  }
                : undefined,
            ),
      )}
    </section>`;
  }
}

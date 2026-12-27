/**
 * #/inst/teaching/training/badges — the teacher's training badges (docs/adr/100): one per training unit, issued once its
 * criteria are met (learned, practised in at least two counted simulations, its first review done), as an unsigned Open
 * Badges 3.0 credential (tdev.get_progress: `badges`, and the units on their way: `units`). Private: only the teacher sees
 * them; signing and offering one to a wallet come with C1-CRED, so there is no sharing switch yet.
 *
 * The owner's layout (phase 6 choices, "C · Shelf and next", note: and "A · Grid, then the badge" as a switchable view):
 * C (the default) — the earned badges on a shelf, then the next ones with just what is left; A — every badge, earned or on
 * its way, in one grid. In both a badge opens to its criteria and, once earned, its Open Badge data and a download of it.
 */
import { html, type TemplateResult } from 'lit';
import type { TdevGetProgressOutput } from '../../../contracts/generated/ops-sdk.ts';
import { BADGE_MIN_RUNS } from '../../../contracts/tdev-community.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import { btn, muted, row, viewSwitch } from './inst-base.ts';
import { Train6Screen } from './inst-home-kit.ts';

type Progress = TdevGetProgressOutput;
type Badge = Progress['badges'][number];
type Unit = Progress['units'][number];
type View = 'shelf' | 'grid';
const VIEWS: readonly View[] = ['shelf', 'grid'];

/** a badge earned or on its way */
interface Item {
  readonly unit: string;
  readonly name: string;
  readonly badge: Badge | null;
  /** the criteria met: learned, practised (at least BADGE_MIN_RUNS runs), first review */
  readonly met: readonly [boolean, boolean, boolean];
}

const CRITERIA = ['learned', 'practised', 'reviewed'] as const;

export function badgeItems(p: Progress): Item[] {
  const met = (u: Unit | undefined): [boolean, boolean, boolean] => [
    !!u?.learnedAt,
    (u?.practised ?? 0) >= BADGE_MIN_RUNS,
    (u?.reviewed ?? 0) >= 1,
  ];
  const earned = p.badges.map(b => ({ unit: b.unit, name: b.name, badge: b, met: [true, true, true] as const }));
  const next = p.units
    .filter(u => !p.badges.some(b => b.unit === u.unit) && met(u).some(Boolean))
    .map(u => ({ unit: u.unit, name: u.name, badge: null, met: met(u) }))
    .sort((a, b) => b.met.filter(Boolean).length - a.met.filter(Boolean).length || (a.name < b.name ? -1 : 1));
  return [...earned.sort((a, b) => (a.badge.issuedAt < b.badge.issuedAt ? 1 : -1)), ...next];
}

export class TrainingBadges extends Train6Screen {
  #data = new InstLoad(this, ctx => ctx.ops.tdevGetProgress({ tenantId: ctx.tenant.id, locale: this.locale }));
  #open: string | null = null;

  #go(unit: string | null): void {
    const from = this.#open;
    this.#open = unit;
    this.requestUpdate();
    void this.updateComplete.then(() => {
      const to = unit ? this.querySelector<HTMLElement>('#it6-badge-h') : this.querySelector<HTMLElement>(`[data-badge="${from ?? ''}"]`);
      to?.focus();
    });
  }

  #left(i: Item): string {
    const k = CRITERIA[i.met.indexOf(false)] ?? 'reviewed';
    return this.t('inst.tdev.t6home.badges.left.' + k, { runs: BADGE_MIN_RUNS });
  }

  #tile(i: Item): TemplateResult {
    return html`<li>
      <button
        type="button"
        class=${i.badge ? 'it6-badge' : 'it6-badge it6-todo'}
        data-badge=${i.unit}
        @click=${() => {
          this.#go(i.unit);
        }}
      >
        <span class="it6-medal" aria-hidden="true">${icon('star')}</span><b>${i.name}</b
        ><small
          >${i.badge ? this.t('inst.tdev.t6home.badges.earned', { date: this.day(i.badge.issuedAt) }) : this.t('inst.tdev.t6home.badges.of', { n: i.met.filter(Boolean).length })}</small
        >
      </button>
    </li>`;
  }

  #shelf(items: readonly Item[]): TemplateResult {
    const earned = items.filter(i => i.badge);
    const next = items.filter(i => !i.badge);
    return html`<section aria-labelledby="it6-earned-h">
        <h2 id="it6-earned-h">${this.t('inst.tdev.t6home.badges.earnedTitle', { n: earned.length })}</h2>
        ${
          earned.length
            ? html`<ul class="it6-bgrid">
                ${earned.map(i => this.#tile(i))}
              </ul>`
            : muted(this.t('inst.tdev.t6home.badges.noneYet'))
        }
      </section>
      <section aria-labelledby="it6-next-h">
        <h2 id="it6-next-h">${this.t('inst.tdev.t6home.badges.next')}</h2>
        ${
          next.length
            ? html`<ul class="ia-list">
                ${next.map(
                  i =>
                    html`<li class="ia-item it6-next" data-unit=${i.unit}>
                      <span class="ia-row it-split"
                        ><button
                          type="button"
                          class="it6-linkbtn"
                          data-badge=${i.unit}
                          @click=${() => {
                            this.#go(i.unit);
                          }}
                        >
                          ${i.name}</button
                        ><span class="ia-pill">${this.t('inst.tdev.t6home.badges.of', { n: i.met.filter(Boolean).length })}</span></span
                      >
                      <span class="ia-muted">${this.#left(i)}</span>
                    </li>`,
                )}
              </ul>`
            : muted(this.t('inst.tdev.badge.criteria', { runs: BADGE_MIN_RUNS }))
        }
      </section>`;
  }

  #download(b: Badge): void {
    const doc = this.ownerDocument;
    const url = URL.createObjectURL(new Blob([JSON.stringify(b.credential, null, 2)], { type: 'application/json' }));
    const a = doc.createElement('a');
    a.href = url;
    a.download = `badge-${b.unit}.json`;
    doc.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  #detail(i: Item): TemplateResult {
    const b = i.badge;
    return html`${row(
        btn(
          this.t('inst.tdev.t6home.badges.back'),
          'back',
          () => {
            this.#go(null);
          },
          { cls: 'it-sm it6-back' },
        ),
      )}
      <section class="it6-card it6-badge-detail" aria-labelledby="it6-badge-h">
        <span class="it6-badge ${b ? '' : 'it6-todo'}" style="cursor:default"
          ><span class="it6-medal" aria-hidden="true">${icon('star')}</span><b id="it6-badge-h" tabindex="-1">${i.name}</b
          ><small
            >${b ? this.t('inst.tdev.t6home.badges.earned', { date: this.day(b.issuedAt) }) : this.t('inst.tdev.t6home.badges.onItsWay')}</small
          ></span
        >
        <ul class="it6-check" aria-label=${this.t('inst.tdev.t6home.badges.criteria')}>
          ${CRITERIA.map(
            (k, n) =>
              html`<li class=${i.met[n] ? '' : 'it6-no'}>
                ${icon(i.met[n] ? 'done' : 'minus')}<span
                  >${this.t('inst.tdev.t6home.badges.crit.' + k, { runs: BADGE_MIN_RUNS })}<span class="it6-sr"
                    >${i.met[n] ? this.t('inst.tdev.t6home.badges.met') : this.t('inst.tdev.t6home.badges.notMet')}</span
                  ></span
                >
              </li>`,
          )}
        </ul>
        ${
          b
            ? html`<p class="ia-muted">
                  ${this.t('inst.tdev.badge.private')} ${instTip(this.t.bind(this), this.t('inst.tdev.t6home.badges.openTip'))}
                </p>
                ${row(
                  btn(
                    this.t('inst.tdev.t6home.badges.download'),
                    'download',
                    () => {
                      this.#download(b);
                    },
                    { cls: 'it-sm it6-download' },
                  ),
                )}
                <details>
                  <summary>${this.t('inst.tdev.t6home.badges.data')}</summary>
                  <pre class="it6-code">${JSON.stringify(b.credential, null, 2)}</pre>
                </details>`
            : muted(this.#left(i))
        }
      </section>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-training it6 it6-badges">
      ${this.head(this.t('inst.tdev.badge.title'))}
      ${this.show(this.#data, p => {
        const items = badgeItems(p);
        const open = this.#open ? items.find(i => i.unit === this.#open) : undefined;
        if (open) return this.#detail(open);
        const view = this.viewIn(c, VIEWS, 'shelf');
        return html`${viewSwitch(
          this.t.bind(this),
          [
            { id: 'shelf', label: this.t('inst.tdev.t6home.badges.view.shelf') },
            { id: 'grid', label: this.t('inst.tdev.t6home.badges.view.grid') },
          ],
          view,
          v => {
            this.pickView(v);
          },
        )}
        ${muted(this.t('inst.tdev.t6home.badges.lead', { earned: p.badges.length, next: items.length - p.badges.length }))}
        ${
          view === 'shelf'
            ? this.#shelf(items)
            : items.length
              ? html`<ul class="it6-bgrid">
                  ${items.map(i => this.#tile(i))}
                </ul>`
              : muted(this.t('inst.tdev.badge.criteria', { runs: BADGE_MIN_RUNS }))
        }`;
      })}
    </section>`;
  }
}

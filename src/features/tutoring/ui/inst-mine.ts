/**
 * #/inst/tutor/mine — a learner's or a guardian's private lessons (docs/adr/042, 044): tutor.list_my_clients lists the
 * clients the person is the learner or the paying guardian of, each with its tutor and its next lesson (S3-05: no
 * notification scan, one call). Each opens the client's page for them (#/inst/tutor/lessons/:clientId), named by its
 * tutor ("With Nikos"): the client's label is the tutor's name for the learner, shown to a guardian only (S3-02).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { InstLoad, personName } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { TutorScreen, WHEN } from './inst-kit.ts';

async function load(ctx: InstContext) {
  const { items } = await ctx.ops.tutorListMyClients({ tenantId: ctx.tenant.id });
  await ctx.people.load(items.map(x => x.tutorId));
  return items;
}

export class TutorMine extends TutorScreen {
  #data = new InstLoad(this, load);

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-tutor">
      <h1>${this.t('inst.tutor.mine.title')}</h1>
      ${this.#data.render(
        this.i18n,
        list =>
          html`<ul class="ia-list">
            ${list.map(
              x =>
                html`<li>
                  <a class="ia-item" href=${c.href('tutor.lessons', { clientId: x.id })}
                    ><b
                      >${
                        c.people.name(x.tutorId)
                          ? this.t('inst.tutor.mine.tutor', { tutor: personName(c, this.t.bind(this), x.tutorId) })
                          : this.t('inst.tutor.mine.title')
                      }</b
                    >${
                      // the tutor's label of the client names the person themselves: shown to a guardian only (their ward)
                      x.learnerId !== c.person ? html`<span class="ia-muted">${x.name}</span>` : nothing
                    }<span class="ia-muted"
                      >${
                        x.nextBooking
                          ? this.t('inst.tutor.mine.next', { date: this.i18n.format.date(x.nextBooking.startsAt, WHEN) })
                          : this.t('inst.tutor.client.noLessons')
                      }</span
                    ></a
                  >
                </li>`,
            )}
          </ul>`,
        { when: list => !list.length, text: this.t('inst.tutor.mine.empty') },
      )}
    </section>`;
  }
}

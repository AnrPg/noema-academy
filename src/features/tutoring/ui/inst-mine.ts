/**
 * #/inst/tutor/mine — a learner's or a guardian's private lessons (docs/adr/042, 044). No operation lists the clients a
 * person is the learner or the paying guardian of, so the screen finds them in the person's notifications of this tenant
 * (a progress report or a lesson reminder names its client) and reads each one (tutor.get_client: what the server lets
 * them read). Each opens the client's page for them (#/inst/tutor/lessons/:clientId).
 */
import { html, type TemplateResult } from 'lit';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { TutorScreen, WHEN } from './inst-kit.ts';

async function load(ctx: InstContext) {
  const tenantId = ctx.tenant.id;
  const { notifications } = await ctx.ops.commGetNotifications({ limit: 100 });
  const ids = new Set(
    notifications
      .filter(n => n.tenantId === tenantId && n.kind.startsWith('tutor.'))
      .map(n => n.params['clientId'])
      .filter((x): x is string => typeof x === 'string'),
  );
  const found = await Promise.all([...ids].map(clientId => ctx.ops.tutorGetClient({ tenantId, clientId }).catch(() => null)));
  const now = Date.now();
  return found.flatMap(x =>
    x?.client ? [{ client: x.client, next: (x.bookings ?? []).find(b => b.status === 'confirmed' && Date.parse(b.startsAt) > now) }] : [],
  );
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
                  <a class="ia-item" href=${c.href('tutor.lessons', { clientId: x.client.id })}
                    ><b>${x.client.name}</b
                    ><span class="ia-muted"
                      >${
                        x.next
                          ? this.t('inst.tutor.mine.next', { date: this.i18n.format.date(x.next.startsAt, WHEN) })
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

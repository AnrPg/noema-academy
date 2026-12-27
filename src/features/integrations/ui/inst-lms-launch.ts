/**
 * #/inst/lms/launch?launch= — where a launch from a learning platform lands (docs/adr/103), after #/lti adopted its
 * session: integ.lti_launch answers once (its answer is kept for this tab, so a reload shows the same page).
 *
 *   a launch of a link    the first time in this class, a welcome (the owner's choice B) with Start; later, straight on.
 *                         The welcome says what the platform shared (name, e-mail, role). When the teacher asked for a
 *                         new tab and the page sits in the platform's frame, a card opens Noema in its own tab (C), whose
 *                         address carries the platform's return address: a line above each screen leads back to it.
 *   a teacher's pick      what to add to the course, each with its preview (C · Preview before adding): the class or a
 *                         published assignment, its points, whether its grade goes back, whether it opens in a new tab;
 *                         Add sends the choice back to the platform (integ.lti_deep_link, then the platform's form).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { AssignListForClassOutput, IntegLtiLaunchOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstCommand, InstLoad, instEmpty, instStore, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { LmsScreen } from './inst-lms-kit.ts';
import { handOff, LAUNCH_KEPT, withLaunch } from './lti-origin.ts';

type Launch = IntegLtiLaunchOutput;
type Assignment = AssignListForClassOutput['assignments'][number];
interface Pick {
  readonly key: string;
  readonly kind: 'class' | 'assignment';
  readonly assignmentId?: string;
  readonly title: string;
  grade: boolean;
  points: number;
  newTab: boolean;
}
interface Loaded {
  readonly launch: Launch;
  /** a teacher's pick: the class's title and its published assignments */
  readonly classTitle?: string;
  readonly assignments?: readonly Assignment[];
}

const DEFAULT_POINTS = 100;

/** the launch's answer, asked once and kept for this tab (a launch is used once: a reload must not ask again) */
async function launchOnce(ctx: InstContext, launchId: string): Promise<Launch> {
  const key = LAUNCH_KEPT + launchId;
  const store = instStore('session'); // none: a reload asks again, refused as launch_used and shown in its words
  const kept = store?.getItem(key);
  if (kept) return JSON.parse(kept) as Launch;
  const r = await ctx.ops.integLtiLaunch({ tenantId: ctx.tenant.id, launchId }, { idempotencyKey: crypto.randomUUID() });
  try {
    store?.setItem(key, JSON.stringify(r));
  } catch (e) {
    if (!(e instanceof DOMException)) throw e; // full: the page works while it is open
  }
  return r;
}

const inFrame = (): boolean => {
  try {
    return globalThis.top !== globalThis.self;
  } catch {
    return true; // a frame of another origin
  }
};

export class LmsLaunch extends LmsScreen {
  static override properties = { ...LmsScreen.properties, current: { state: true } };
  declare current: string;
  #chosen = new Map<string, Pick>();
  #edits = new Map<string, Pick>();
  #cmd = new InstCommand(this);
  #data = new InstLoad(this, async (ctx): Promise<Loaded> => {
    const launch = await launchOnce(ctx, ctx.query['launch'] ?? '');
    if (launch.messageType !== 'LtiDeepLinkingRequest' || launch.role !== 'teacher' || !launch.classId) {
      if (launch.messageType === 'LtiResourceLinkRequest' && !launch.firstTime && !(launch.presentation === 'window' && inFrame()))
        ctx.go(this.#onward(ctx, launch)); // straight on, as before
      return { launch };
    }
    const [space, list] = await Promise.all([
      ctx.ops.classGetSpace({ tenantId: ctx.tenant.id, classId: launch.classId }),
      ctx.ops.assignListForClass({ tenantId: ctx.tenant.id, classId: launch.classId }),
    ]);
    return { launch, classTitle: space.space.title, assignments: list.assignments.filter(a => a.status === 'published') };
  });

  constructor() {
    super();
    this.current = 'class';
  }

  /** where the launch goes in Noema */
  #target(ctx: InstContext, l: Launch): string {
    const t = l.target;
    if (t.kind === 'assignment' && t.assignmentId && t.classId)
      return l.role === 'learner'
        ? ctx.href('assign.do', { assignmentId: t.assignmentId })
        : ctx.href('assign.item', { classId: t.classId, assignmentId: t.assignmentId });
    const classId = t.classId ?? l.classId;
    if (classId) return ctx.href('class.space', { classId });
    return ctx.href('home.overview');
  }

  /**
   * where the launch goes, marked with the launch when Noema stands in its own tab (the teacher's new tab, or a window
   * the platform opened): the tab's line leads back to the platform (review 1 S2-12, the owner's C). Only the launch's id
   * travels in the address; its platform and return address come from the launch's answer (review 2 S2-R2-06).
   */
  #onward(ctx: InstContext, l: Launch, tab = false): string {
    const to = this.#target(ctx, l);
    return l.returnUrl && (tab || !inFrame()) ? withLaunch(to, l.launchId) : to;
  }

  #lms(l: Launch): string {
    return this.platformKind(l.issuer);
  }

  #back(l: Launch): TemplateResult | typeof nothing {
    return l.returnUrl
      ? html`<a class="ia-btn" href=${l.returnUrl} target="_top" rel="noopener">${icon('back')}<span>${this.w('launch.back')}</span></a>`
      : nothing;
  }

  /* ── a launch of a link ─────────────────────────────────────────────────────────────────────────────────────── */
  #link(c: InstContext, l: Launch): TemplateResult {
    const tab = l.presentation === 'window' && inFrame();
    const to = this.#onward(c, l, tab);
    if (tab)
      return html`<div class="ia-card lm-card lm-newtab">
        <h2>${this.w('launch.tabTitle')}</h2>
        <p class="ia-muted">${this.w('launch.tabDetail')}</p>
        <div class="ia-actions">
          <a
            class="ia-btn lm-open-tab"
            href=${to}
            target="_blank"
            rel="noopener"
            @click=${() => {
              handOff(window, l.launchId, l);
            }}
            >${icon('share')}<span>${this.w('launch.openTab')}</span></a
          >
          ${this.#back(l)}
        </div>
      </div>`;
    if (!l.firstTime) return html`${instEmpty(this.w('launch.going'))}`;
    const learner = l.role === 'learner';
    const lms = this.#lms(l);
    return html`<div class="ia-card lm-card lm-welcome">
      <h2>${this.w(learner ? 'launch.welcomeLearner' : 'launch.welcomeTeacher')}</h2>
      ${this.#shared(l, lms)}
      <ul class="ia-list">
        ${(learner ? ['work', 'grades', 'same'] : ['class', 'grades', 'list']).map(
          k =>
            html`<li class="ia-row">
              ${icon(k === 'grades' ? 'done' : k === 'same' ? 'lock' : 'check')}<span>${this.w('launch.point.' + k)}</span>
            </li>`,
        )}
      </ul>
      <div class="ia-actions">
        <a class="ia-btn lm-start" href=${to}>${icon('forward')}<span>${this.w('launch.start')}</span></a>
        ${this.#back(l)}
      </div>
    </div>`;
  }

  /** what the platform shared with Noema at sign-in: the name, the e-mail and the role it gave (the mockup's B) */
  #shared(l: Launch, lms: string): TemplateResult {
    const facts: [string, string][] = [];
    if (l.shared?.name) facts.push(['name', l.shared.name]);
    if (l.shared?.email) facts.push(['email', l.shared.email]);
    facts.push(['role', this.w('role.' + l.role)]);
    return html`<div class="lm-shared">
      <p class="ia-muted">${this.w('launch.shared', { lms })} ${instTip(k => this.t(k), this.w('launch.sharedTip', { lms }))}</p>
      <dl class="lm-facts">
        ${facts.map(
          ([k, v]) =>
            html`<div>
              <dt>${this.w('launch.fact.' + k)}</dt>
              <dd>${v}</dd>
            </div>`,
        )}
      </dl>
    </div>`;
  }

  /* ── a teacher's pick ───────────────────────────────────────────────────────────────────────────────────────── */
  #picks(d: Loaded): Pick[] {
    const all: Pick[] = [{ key: 'class', kind: 'class', title: d.classTitle ?? '', grade: false, points: 0, newTab: false }];
    for (const a of d.assignments ?? [])
      all.push({
        key: a.id,
        kind: 'assignment',
        assignmentId: a.id,
        title: a.title,
        grade: true,
        points: a.points ?? DEFAULT_POINTS,
        newTab: false,
      });
    return all.map(p => this.#edits.get(p.key) ?? p);
  }

  #edit(p: Pick, change: Partial<Pick>): void {
    const next = { ...p, ...change };
    this.#edits.set(p.key, next);
    if (this.#chosen.has(p.key)) this.#chosen.set(p.key, next);
    this.requestUpdate();
  }

  #toggle(p: Pick, multiple: boolean): void {
    if (this.#chosen.has(p.key)) this.#chosen.delete(p.key);
    else {
      if (!multiple) this.#chosen.clear();
      this.#chosen.set(p.key, p);
    }
    this.#cmd.clear();
    this.requestUpdate();
  }

  async #send(c: InstContext, l: Launch): Promise<void> {
    const items = [...this.#chosen.values()].map(p =>
      p.kind === 'class'
        ? { kind: 'class' as const, newTab: p.newTab }
        : {
            kind: 'assignment' as const,
            assignmentId: p.assignmentId ?? '',
            lineItem: p.grade,
            ...(p.grade ? { scoreMaximum: p.points } : {}),
            newTab: p.newTab,
          },
    );
    const input = { tenantId: c.tenant.id, launchId: l.launchId, items };
    const r = await this.#cmd.run('add', input, key => c.ops.integLtiDeepLink(input, { idempotencyKey: key }), this.explain);
    if (!r) return;
    const form = document.createElement('form');
    form.method = 'post';
    form.action = r.formUrl;
    form.target = '_self';
    const jwt = document.createElement('input');
    jwt.type = 'hidden';
    jwt.name = 'JWT';
    jwt.value = r.jwt;
    form.append(jwt);
    document.body.append(form);
    form.submit();
  }

  #preview(p: Pick, d: Loaded, multiple: boolean): TemplateResult {
    const a = d.assignments?.find(x => x.id === p.assignmentId);
    const chosen = this.#chosen.has(p.key);
    const lms = this.#lms(d.launch);
    return html`<div class="ia-card lm-card lm-preview" aria-live="polite">
      <h2>${p.kind === 'class' ? this.w('pick.wholeClass', { title: p.title }) : p.title}</h2>
      ${
        a
          ? html`<dl class="lm-facts">
                <div>
                  <dt>${this.w('pick.due')}</dt>
                  <dd>${this.when(a.dueAt)}</dd>
                </div>
                <div>
                  <dt>${this.w('pick.tasks')}</dt>
                  <dd>${this.i18n.format.number(a.source.items.length)}</dd>
                </div>
                ${
                  a.estimatedMinutes
                    ? html`<div>
                        <dt>${this.w('pick.minutes')}</dt>
                        <dd>${this.i18n.format.number(a.estimatedMinutes)}</dd>
                      </div>`
                    : nothing
                }
              </dl>
              ${a.instructions ? html`<p class="lm-instr">${a.instructions}</p>` : nothing}`
          : html`<p class="ia-muted">${this.w('pick.classDetail')}</p>`
      }
      ${
        p.kind === 'assignment'
          ? html`<label class="lm-check"
                ><input
                  type="checkbox"
                  name="grade"
                  .checked=${p.grade}
                  @change=${(e: Event) => {
                    this.#edit(p, { grade: (e.target as HTMLInputElement).checked });
                  }}
                /><span>${this.w('pick.grade', { lms })}</span></label
              >
              ${
                p.grade
                  ? html`<div class="ia-field">
                      <span class="ia-row"
                        ><label for="lm-points">${this.w('pick.points')}</label
                        >${instTip(k => this.t(k), this.w('pick.pointsTip', { lms }))}</span
                      >
                      <input
                        id="lm-points"
                        type="number"
                        min="1"
                        max="1000"
                        inputmode="numeric"
                        .value=${String(p.points)}
                        @change=${(e: Event) => {
                          const n = Math.round(Number((e.target as HTMLInputElement).value));
                          this.#edit(p, { points: Number.isFinite(n) && n > 0 ? Math.min(n, 1000) : p.points });
                        }}
                      />
                    </div>`
                  : nothing
              }`
          : nothing
      }
      <label class="lm-check"
        ><input
          type="checkbox"
          name="newTab"
          .checked=${p.newTab}
          @change=${(e: Event) => {
            this.#edit(p, { newTab: (e.target as HTMLInputElement).checked });
          }}
        /><span>${this.w('pick.newTab')}</span>${instTip(k => this.t(k), this.w('pick.newTabTip', { lms }))}</label
      >
      <div class="ia-actions">
        <button
          type="button"
          class="ia-btn lm-choose"
          aria-pressed=${chosen ? 'true' : 'false'}
          @click=${() => {
            this.#toggle(p, multiple);
          }}
        >
          ${icon(chosen ? 'check' : 'plus')}<span>${this.w(chosen ? 'pick.chosen' : 'pick.choose')}</span>
        </button>
      </div>
    </div>`;
  }

  #pick(c: InstContext, d: Loaded): TemplateResult {
    const l = d.launch;
    const multiple = l.deepLinking?.acceptMultiple ?? false;
    const picks = this.#picks(d);
    const now = picks.find(p => p.key === this.current) ?? picks[0];
    const lms = this.#lms(l);
    const n = this.#chosen.size;
    return html`<p class="ia-muted">${this.w(multiple ? 'pick.leadMany' : 'pick.leadOne', { lms })}</p>
      <div class="lm-side">
        <ul class="ia-list" aria-label=${this.w('pick.listLabel')}>
          ${picks.map(
            p =>
              html`<li>
                <button
                  type="button"
                  class="ia-item lm-pick"
                  data-pick=${p.key}
                  aria-current=${p.key === now?.key ? 'true' : 'false'}
                  @click=${() => {
                    this.current = p.key;
                  }}
                >
                  <span class="ia-row"
                    >${icon(p.kind === 'class' ? 'people' : 'doc')}<b>${p.kind === 'class' ? this.w('pick.wholeClass', { title: p.title }) : p.title}</b>${
                      this.#chosen.has(p.key) ? html`<span class="ia-pill lm-ok">${this.w('pick.chosen')}</span>` : nothing
                    }</span
                  >
                </button>
              </li>`,
          )}
        </ul>
        ${now ? this.#preview(now, d, multiple) : nothing}
      </div>
      ${(d.assignments?.length ?? 0) === 0 ? html`<p class="ia-muted">${this.w('pick.noWork')}</p>` : nothing} ${this.#cmd.failure('add')}
      <div class="ia-actions">
        ${this.#back(l)}
        <button
          type="button"
          class="ia-btn lm-add"
          ?disabled=${n === 0 || !!this.#cmd.busy}
          @click=${() => {
            void this.#send(c, l);
          }}
        >
          ${icon('send')}<span>${this.w('pick.add', { n, lms })}</span>
        </button>
      </div>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const s = this.#data.state;
    const picking = s.kind === 'ready' && s.value.launch.messageType === 'LtiDeepLinkingRequest';
    return html`<section class="ia-page ia-lms lm-launch">
      <div class="ia-head"><h1>${this.w(picking ? 'pick.title' : 'launch.title')}</h1></div>
      ${
        s.kind === 'error'
          ? html`<p class="ia-err" role="alert">${this.explain(s.error)}</p>`
          : this.#data.render(this.i18n, d => {
              const l = d.launch;
              if (l.messageType === 'LtiDeepLinkingRequest')
                return l.role === 'teacher' && l.classId
                  ? this.#pick(c, d)
                  : instEmpty(this.w(l.role === 'teacher' ? 'pick.noClass' : 'pick.notTeacher'));
              return this.#link(c, l);
            })
      }
    </section>`;
  }
}

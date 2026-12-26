/**
 * #/inst/teaching/training — the teacher's own training (docs/adr/062, 063, 098, 099, 100), private: nobody else sees it.
 *
 * The owner's layout (phase 6 choices, "A · Tiles in three groups", replacing phase 3's home): Continue where you left off
 * (a rehearsal's timed run kept on this device and not finished, model.ts readRun, then the latest run not yet over,
 * tdev.get_rehearsal `unfinished`); this week's suggestion of the advisor (tdev.get_weekly_suggestion: Plan it, Not now on
 * this device, Why this); then every kind of training as a tile in three groups — Practise (rehearse a plan, short
 * simulations, diagnose a learner, the classroom simulation, the virtual practicum, difficult conversations), Look back
 * (reflect on a lesson, insights, progress & reviews, the diagnostic profile) and With colleagues (observations, practice
 * groups, badges). Each tile is a line icon, its name and a short status in words (how many are done, waiting or due);
 * the diagnostic profile's tile has no number (the teacher-score rule: the profile is words, never "out of ten"). Each
 * status is read on its own; one that cannot be read leaves its tile with its description.
 *
 * The classroom simulation, the practicum, difficult conversations, observations and practice groups are other screens of
 * phase 6 (training.class, .practicum, .talk, .observe, .groups): their tiles link to their addresses.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { TdevGetRehearsalOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon, type IconName } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { runScreen } from './inst-base.ts';
import { advisorCard, readAdvisor, type AdvisorData } from './inst-advisor.ts';
import { putAdvisorOff, Train6Screen } from './inst-home-kit.ts';
import { clockText, deviceStore, readRun, runOpen, sessionStore } from './model.ts';

/** the address of a training screen by its path (the screens other parts of phase 6 register) */
const trainingPath = (path: string): string => '#/inst/teaching/training/' + path;

/** a value of a read that may have failed: null */
const settle = <T>(p: Promise<T>): Promise<T | null> =>
  p.then(
    v => v,
    () => null,
  );

interface Tile {
  readonly key: string;
  readonly icon: IconName;
  readonly href: string;
  /** its status in words; null: its description (nothing to count, or the count could not be read) */
  readonly status: string | null;
  /** something waits there (reviews due, an observation to write, a lesson to reflect on) */
  readonly due?: boolean;
}

export class TrainingHome extends Train6Screen {
  #data = new InstLoad(this, async ctx => {
    const tenantId = ctx.tenant.id;
    const q = { tenantId, locale: this.locale };
    // the core read: its failure (or training switched off) is the screen's; every other part is a tile's
    const [training, profile, advisor, progress, taught, observations, groups] = await Promise.all([
      ctx.ops.tdevGetRehearsal(q),
      settle(ctx.ops.tdevGetDiagnosticProfile({ tenantId })),
      settle(readAdvisor(ctx, this.locale)),
      settle(ctx.ops.tdevGetProgress(q)),
      settle(ctx.ops.tdevListTaughtLessons({ tenantId })),
      settle(ctx.ops.tdevListObservations(q)),
      settle(ctx.ops.tdevListPracticeGroups({ tenantId })),
    ]);
    return { training, profile, advisor, progress, taught, observations, groups };
  });

  #tile(t: Tile): TemplateResult {
    return html`<li>
      <a class=${t.due ? 'it6-tile it6-due' : 'it6-tile'} href=${t.href} data-tile=${t.key}
        ><span class="ia-ico" aria-hidden="true">${icon(t.icon)}</span><b>${this.t('inst.tdev.t6home.tile.' + t.key)}</b
        ><span>${t.status ?? this.t('inst.tdev.t6home.tip.' + t.key)}</span></a
      >
    </li>`;
  }

  #group(key: string, tiles: readonly Tile[]): TemplateResult {
    return html`<section aria-labelledby=${'it6-g-' + key} data-group=${key}>
      <h2 id=${'it6-g-' + key}>${this.t('inst.tdev.t6home.group.' + key)}</h2>
      <ul class="it-tiles it6-tiles">
        ${tiles.map(t => this.#tile(t))}
      </ul>
    </section>`;
  }

  #continue(c: InstContext, t: TdevGetRehearsalOutput): TemplateResult | typeof nothing {
    // a rehearsal timed on this device and left before its end (the latest rehearsals first)
    const store = sessionStore();
    const timed = (t.rehearsals ?? []).flatMap(r => {
      const n = readRun(store, c.person, c.tenant.id, r.id);
      return runOpen(n) ? [{ r, n }] : [];
    })[0];
    if (timed) {
      const spent =
        timed.n.clock.spent.reduce((a, b) => a + b, 0) + (timed.n.clock.since !== null ? (Date.now() - timed.n.clock.since) / 1000 : 0);
      return html`<a class="ia-item it-cont it-cont-rh" href=${c.href('training.rehearsal', { rehearsalId: timed.r.id })}>
        <span class="ia-muted">${this.t('inst.tdev.home.continue')}</span>
        <b>${timed.r.title}</b>
        <span class="ia-muted"
          >${this.t('inst.tdev.rh.one')} · ${this.t('inst.tdev.home.atPhase', { n: timed.n.step + 1, of: timed.n.phases })} ·
          ${clockText(spent)}</span
        >
      </a>`;
    }
    const u = t.unfinished[0];
    if (!u) return nothing;
    return html`<a
      class="ia-item it-cont"
      href=${c.href(runScreen(u.engine, t.scenarios.find(s => s.id === u.scenarioId)?.partner), {
        simulationId: u.simulationId,
      })}
    >
      <span class="ia-muted">${this.t('inst.tdev.home.continue')}</span>
      <b>${u.title}</b>
      <span class="ia-muted">${this.t('inst.tdev.engine.' + u.engine)} · ${this.t('inst.tdev.home.steps', { n: u.step })}</span>
    </a>`;
  }

  #advisor(c: InstContext, a: AdvisorData | null): TemplateResult | typeof nothing {
    if (!a) return nothing;
    return advisorCard(
      (k, p) => this.t(k, p),
      this.i18n.locale(),
      c,
      a,
      () => {
        putAdvisorOff(deviceStore(), c.person, c.tenant.id, a.weekly.week);
        c.toast(this.t('inst.tdev.t6home.advisor.putOffDone'));
        this.requestUpdate();
      },
    );
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-training it6 it-home it6-home">
      ${this.head(this.t('inst.tdev.home.title'))}
      ${this.show(this.#data, d => {
        const { training } = d;
        const engineOf = (scenarioId: string): string | undefined => training.scenarios.find(s => s.id === scenarioId)?.engine;
        const runs = (engine: string): number =>
          training.progress.scenarios.filter(p => engineOf(p.scenarioId) === engine).reduce((a, p) => a + p.completed, 0);
        const open = (engine: string): boolean => training.unfinished.some(u => u.engine === engine);
        const done = (n: number): string => this.t('inst.tdev.t6home.status.done', { n });
        const run = (engine: string): string => (open(engine) ? this.t('inst.tdev.t6home.status.open') : done(runs(engine)));
        const waiting = d.taught ? d.taught.lessons.filter(l => !l.reflection).length : null;
        const due = d.progress?.due.length ?? null;
        const toWrite = d.observations ? d.observations.askedOfMe.filter(o => o.status === 'requested').length : null;
        const mine = d.groups ? d.groups.groups.filter(g => g.mine).length : null;
        const weakest = d.profile?.weakest;
        const practise: Tile[] = [
          {
            key: 'rehearse',
            icon: 'play',
            href: c.href('training.rehearse'),
            status: this.t('inst.tdev.t6home.status.rehearsals', { n: training.progress.rehearsals }),
          },
          {
            key: 'sims',
            icon: 'regenerate',
            href: c.href('training.practice', {}, { kind: 'dialogue' }),
            status: done(runs('dialogue@1')),
          },
          {
            key: 'diagnose',
            icon: 'search',
            href: c.href('training.practice', {}, { kind: 'diagnosis' }),
            status: d.profile ? done(d.profile.diagnoses) : null,
          },
          { key: 'class', icon: 'school', href: trainingPath('class'), status: run('classroom@1') },
          { key: 'practicum', icon: 'map', href: trainingPath('practicum'), status: run('practicum@1') },
          { key: 'talk', icon: 'chat', href: trainingPath('talk'), status: null },
        ];
        const back: Tile[] = [
          {
            key: 'reflect',
            icon: 'bulb',
            href: c.href('training.reflect'),
            status: waiting === null ? null : this.t('inst.tdev.t6home.status.waiting', { n: waiting }),
            due: !!waiting,
          },
          { key: 'insights', icon: 'report', href: c.href('training.insights'), status: null },
          {
            key: 'progress',
            icon: 'progress',
            href: c.href('training.progress'),
            status: due === null ? null : this.t('inst.tdev.t6home.status.due', { n: due }),
            due: !!due,
          },
          {
            key: 'profile',
            icon: 'target',
            href: c.href('training.profile'),
            status: weakest ? this.t('inst.tdev.t6home.status.weakest', { criterion: this.t('inst.tdev.criterion.' + weakest) }) : null,
          },
        ];
        const peers: Tile[] = [
          {
            key: 'observe',
            icon: 'eye',
            href: trainingPath('observe'),
            status: toWrite ? this.t('inst.tdev.t6home.status.toWrite', { n: toWrite }) : null,
            due: !!toWrite,
          },
          {
            key: 'groups',
            icon: 'people',
            href: trainingPath('groups'),
            status: mine === null ? null : this.t('inst.tdev.t6home.status.groups', { n: mine }),
          },
          {
            key: 'badges',
            icon: 'star',
            href: c.href('training.badges'),
            status: d.progress ? this.t('inst.tdev.t6home.status.badges', { n: d.progress.badges.length }) : null,
          },
        ];
        return html`${this.#continue(c, training)} ${this.#advisor(c, d.advisor)} ${this.#group('practise', practise)}
        ${this.#group('back', back)} ${this.#group('peers', peers)}`;
      })}
    </section>`;
  }
}

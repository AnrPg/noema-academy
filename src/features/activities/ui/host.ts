/**
 * The activities in the study pages (docs/INTERACTIVE.md): the theory block { t: 'interactive', activity, caption?, height?,
 * aspect? } (an explorer, not graded), the exercise type sim (the activity, a hint ladder and Check, graded by the exercise's
 * grader) and the text of a block for the AI. The study area reaches them through its ActivitiesPort
 * (src/features/study/ui/host.ts); the activity core (application/core.ts) runs them in an ActivityElement each.
 */
import { html, nothing, StudyElement, tag, unsafeHTML, type TemplateResult } from '../../study/ui/lit/base.ts';
import type { Widget, WidgetApi } from '../../study/ui/exercise/widget.ts';
import type { Exercise } from '../../study/domain/pack.ts';
import { fmt } from '../../study/ui/text.ts';
import { hintBonus, type CheckVerdict } from '../domain/grading.ts';
import type { ActivityCore, MountOptions, Session } from '../application/core.ts';
import { ActivityElement, type ActivityViewDeps } from './activity.ts';

/* i18n-ignore-start */ // class names and the AI's context (English, like its prompts), not text a learner reads

/** what the study pages' activities need from the page */
export interface ActivitiesUiDeps extends ActivityViewDeps {
  t(key: string, vars?: Readonly<Record<string, string | number>>): string;
  /** the study domain's grade of an answer (src/composition/study-grade.ts) → its verdict */
  grade(ex: Readonly<Record<string, unknown>>, answer: { readonly ok: boolean; readonly score?: number }): { readonly ok: boolean | null };
}

/** the options of a block or an exercise, as the study pages give them */
export interface UiMountOptions extends MountOptions {
  readonly caption?: unknown;
}

type Rec = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Rec => v != null && typeof v === 'object' && !Array.isArray(v);

/** exercise type sim: the activity + a hint ladder; Check grades with the exercise's grader (reported: the activity's own result) */
export class SimExercise extends StudyElement {
  readonly #core: ActivityCore<HTMLElement>;
  readonly #deps: ActivitiesUiDeps;
  readonly #ex: Rec & { readonly id: string };
  readonly #api: WidgetApi;
  readonly #hints: readonly string[];
  readonly #shown: string[] = [];
  #checks: readonly CheckVerdict[] | null = null;
  #revealed = false;
  #locked = false;
  readonly sess: Session<HTMLElement>;

  constructor(core: ActivityCore<HTMLElement>, deps: ActivitiesUiDeps, ex: Rec & { readonly id: string }, api: WidgetApi) {
    super();
    this.#core = core;
    this.#deps = deps;
    this.#ex = ex;
    this.#api = api;
    this.#hints = Array.isArray(ex['hints']) ? (ex['hints'] as unknown[]).filter((x): x is string => typeof x === 'string') : [];
    this.redraw();
    const holder = this.querySelector<HTMLElement>('.act-exwrap');
    if (!holder) throw new Error('the activity holder is not drawn');
    const task = isObj(ex['task']) ? ex['task'] : null;
    this.sess = mountIn(core, deps, holder, String(ex['activity']), { ex, task, start: true });
    this.sess.nextHint = () => this.#hint();
  }

  get used(): number {
    return this.#shown.length;
  }
  #hint(): string | null {
    if (this.used >= this.#hints.length || this.#api.locked()) return null;
    const t = this.#hints[this.used] ?? '';
    this.#shown.push(t);
    this.sess.hintsUsed = this.used;
    this.redraw();
    return t;
  }
  override render(): TemplateResult {
    const left = this.#hints.length - this.used;
    const T = this.#checks ? (this.#strings() ?? {}) : {};
    return html`<div class="act-exwrap"></div>
      ${
        this.#hints.length
          ? html`<div class="row" style="margin-top:8px">
              <button
                class="btn ghost small"
                type="button"
                .textContent=${'💡 ' + this.#deps.t('engine.act.hint', { left })}
                ?disabled=${this.#locked || left <= 0 || this.#api.locked()}
                @click=${() => this.#hint()}
              ></button>
            </div>`
          : nothing
      }
      <div class="act-hints">${this.#shown.map(t => html`<div class="fb">${unsafeHTML(fmt(t))}</div>`)}</div>
      <div class="act-checks">${this.#checks ? checksT(this.#deps, this.#checks, T) : nothing}</div>
      ${
        this.#revealed && this.sess.result?.passed && typeof this.#ex['reveal'] === 'string' && this.#ex['reveal']
          ? html`<div class="explain"><div>${unsafeHTML(fmt(this.#ex['reveal']))}</div></div>`
          : nothing
      }`;
  }
  #strings(): Rec | null {
    const a = this.sess.act;
    return a ? this.#core.strings(a).table : null;
  }

  /* ---------- the card's contract (src/features/study/ui/exercise/widget.ts Widget) ---------- */
  answer(): { ok?: boolean; score?: number } {
    const g = this.sess.grade();
    return g ? { ok: g.ok, score: g.score } : {};
  }
  check(): boolean | null {
    const g = this.sess.grade();
    if (!g) return null;
    if (Array.isArray(g.checks)) {
      this.#checks = g.checks;
      this.redraw();
    }
    this.sess.saveAttempt();
    return this.#deps.grade(this.#ex, { ok: g.ok, score: g.score }).ok;
  }
  reveal(): void {
    this.#locked = true;
    try {
      this.sess.port?.reveal?.();
    } catch (e) {
      this.#deps.report(e, 'engine.act.reveal');
    }
    this.#revealed = true;
    this.redraw();
  }
  /** each hint used: score × 0.85, never below × 0.5 (docs/adr/001 D8) */
  bonus(): number {
    return hintBonus(typeof this.#ex['difficulty'] === 'number' ? this.#ex['difficulty'] : 1, this.used);
  }
  given(): string {
    const r = this.sess.result;
    return r
      ? `(the activity reported: ${r.passed ? 'passed' : 'not passed'}, score ${String(r.score)}${r.detail ? ', ' + r.detail : ''})`
      : '';
  }
}
tag('noema-sim-exercise', SimExercise);

/** the checks grader's verdict per check (its label from the activity's strings), so the learner sees which condition failed */
function checksT(deps: ActivitiesUiDeps, per: readonly CheckVerdict[], T: Rec): TemplateResult {
  const met = per.filter(x => x.ok).length;
  return html`<div class="act-checks-sum">${deps.t('engine.act.sim.checks', { met, total: per.length })}</div>
    <ul>
      ${per
        .filter(x => x.label && typeof T[x.label] === 'string')
        .map(x => html`<li class=${x.ok ? 'ok' : 'bad'}>${(x.ok ? '✓ ' : '✗ ') + String(T[x.label ?? ''])}</li>`)}
    </ul>`;
}

function mountIn(
  core: ActivityCore<HTMLElement>,
  deps: ActivitiesUiDeps,
  el: Element,
  actId: string,
  ctx: UiMountOptions,
): Session<HTMLElement> {
  const view = new ActivityElement(deps, actId, { exercise: !!ctx.ex, caption: ctx.caption });
  el.append(view);
  return core.mount(view, actId, ctx);
}

/** The activities of the open pack in the study pages, on one core. */
export function activitiesUi(core: ActivityCore<HTMLElement>, deps: ActivitiesUiDeps) {
  return {
    /** Mount an activity into an element (the core's session; the author's preview, the suites) */
    mount: (el: Element, actId: string, ctx: UiMountOptions = {}): Session<HTMLElement> => mountIn(core, deps, el, actId, ctx),
    /** { t: 'interactive', activity, caption?, height?, aspect? } — an explorer in the theory (not graded); its state is kept per
        section (sectionId) */
    block(b: Rec, sectionId: string): HTMLElement {
      const wrap = document.createElement('div');
      wrap.className = 'act-blk';
      mountIn(core, deps, wrap, String(b['activity']), {
        place: sectionId,
        height: b['height'],
        aspect: b['aspect'],
        caption: b['caption'],
      });
      return wrap;
    },
    /** The text of an interactive block for the AI and for search: its fallback text (what it shows and teaches). */
    asText(b: Rec): string {
      const a = core.ITEMS[String(b['activity'])];
      const f = isObj(a?.['fallback']) ? a['fallback'] : {};
      const caption = typeof b['caption'] === 'string' && b['caption'] ? '\nCaption: ' + b['caption'] : '';
      return `[Interactive activity ${String(b['activity'])}] ${typeof f['text'] === 'string' ? f['text'] : ''}${caption}`;
    },
    /** can this app run the exercise (a type or runtime it knows)? */
    runnable: (ex: Exercise): boolean => core.runnable(ex),
    /** an activity exercise's answer area (the sim type); null: not an activity's type */
    exercise(ex: Exercise, api: WidgetApi): Widget | null {
      if (ex.type !== 'sim') return null;
      const w = new SimExercise(core, deps, ex, api);
      return {
        el: w,
        answer: () => w.answer(),
        check: () => w.check(),
        reveal: () => {
          w.reveal();
        },
        bonus: () => w.bonus(),
        given: () => w.given(),
      };
    },
  };
}
export type ActivitiesUi = ReturnType<typeof activitiesUi>;
/* i18n-ignore-end */

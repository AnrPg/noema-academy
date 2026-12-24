/**
 * The character's reactions on the page (docs/UI_MAP.md §Reactions): the small one on the tutor button and the big ones
 * on their stage in #ns-fx (Lit, in light DOM), by the rules of ../domain/reactions.ts. A big one never takes clicks,
 * leaves by itself (3″, the treasure 5″), Esc closes it; while one shows, body.celeon hides the tutor button on phones.
 * window.NoemaReact is this module's object (src/composition/ui.ts), the API engine/react.js had.
 */
import { html, nothing, render } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import {
  bigDecision,
  COOLDOWN,
  dayStartOccasion,
  EV,
  MILESTONE,
  newReactionState,
  onAnswer,
  pickOne,
  played,
  restDue,
  SMALL,
  type GameMode,
  type Moment,
  type ReactionState,
} from '../domain/reactions.ts';
import { variants, type PropsContext, type Variant } from './reaction-props.ts';

export interface ReactionsDeps {
  readonly doc: Document;
  /** The character on the page, its game mode ('playful' | 'calm' | 'off') and tone ('strict' for Prism). */
  readonly character: () => string;
  readonly game: () => string;
  readonly tone: () => string;
  /** The character's face as SVG markup, and one of its collection items. */
  readonly mascot: (character: string) => string;
  readonly item: PropsContext['item'];
  /** A text of the reactions: sh.rx.<key> with its variables. */
  readonly say: (key: string, vars?: Readonly<Record<string, unknown>>) => string;
  readonly now: () => number;
  readonly random: () => number;
  /** The learner's day ("YYYY-MM-DD"), the device's store and the streak (dayStart). */
  readonly today: () => string;
  readonly kv: { get(key: string): string | null; set(key: string, value: string): void };
  readonly streak: () => number;
  /** A failure that is only reported (the store unreadable at the day's start). */
  readonly report: (where: string, e: unknown) => void;
}

export interface Reactions {
  react(kind: string, text?: string): void;
  big(ev: string, text?: string | null, vars?: Readonly<Record<string, unknown>>): string | null;
  play(variant: string, text: string, o?: { still?: boolean; arg?: number }): string;
  end(): void;
  tick(n: number): void;
  answered(right: boolean, o?: { hard?: boolean }): void;
  dayStart(acc: string): void;
  readonly VARS: Readonly<Record<string, Variant>>;
  readonly EV: typeof EV;
  readonly COOLDOWN: number;
  readonly MILESTONE: ReadonlySet<string>;
  readonly state: ReactionState;
}

export function createReactions(d: ReactionsDeps): Reactions {
  const G = newReactionState(d.now());
  const VARS = variants({ character: d.character, item: d.item, say: k => d.say(k) });
  const fx = (): HTMLElement | null => d.doc.getElementById('ns-fx');
  const fab = (): Element | null => d.doc.querySelector('#ns-fab .ns-fabface');
  const view = d.doc.defaultView;
  const typing = (): boolean =>
    !!d.doc.activeElement?.matches('textarea, input:not([type=checkbox]):not([type=radio]), [contenteditable="true"]'); // i18n-ignore (a selector)
  const reduced = (): boolean => !!view?.matchMedia('(prefers-reduced-motion: reduce)').matches; // i18n-ignore (a media query)
  const mode = (): GameMode => {
    const g = d.game() || 'playful';
    return reduced() ? 'off' : g === 'calm' || g === 'off' ? g : 'playful';
  };
  const strict = (): boolean => d.tone() === 'strict';
  const moment = (): Moment => ({ now: d.now(), mode: mode(), typing: typing(), random: d.random });
  const timers = {
    say: 0,
    end: 0,
    count: 0,
    wait: 0,
  };
  const later = (f: () => void, ms: number): number => view?.setTimeout(f, ms) ?? 0;
  const every = (f: () => void, ms: number): number => view?.setInterval(f, ms) ?? 0;
  const stopTimer = (h: number): void => {
    view?.clearTimeout(h);
    view?.clearInterval(h);
  };

  /* ---------- small ---------- */
  function react(kind: string, text?: string): void {
    const f = fab();
    if (f && mode() !== 'off') {
      f.classList.remove('hop', 'tilt', 'wiggle');
      if ((f as HTMLElement).offsetWidth < 0) return; // reading the width restarts the animation
      for (const a of (SMALL[kind] ?? 'hop').split(' ')) f.classList.add(a);
      later(() => {
        f.classList.remove('hop', 'tilt', 'wiggle');
      }, 1900);
    }
    const box = fx();
    if (text && box) {
      const s = d.doc.createElement('div');
      s.className = 'ns-say';
      s.setAttribute('role', 'status');
      s.textContent = text;
      box.querySelector('.ns-say')?.remove();
      box.append(s);
      stopTimer(timers.say);
      timers.say = later(() => {
        s.remove();
      }, 2600);
    }
  }

  /* ---------- big ---------- */
  /** Several texts per occasion, "|"-separated: one at random. */
  const textFor = (ev: string, v: string, vars: Readonly<Record<string, unknown>>): string =>
    pickOne(d.say(ev === 'wrong' ? 'wrong.' + v : ev, vars).split('|'), d.random) ?? '';
  let pending: [string, string | null | undefined, Readonly<Record<string, unknown>>] | null = null;
  function big(ev: string, text?: string | null, vars: Readonly<Record<string, unknown>> = {}): string | null {
    if (!EV[ev] || !fx()) return null;
    const v = bigDecision(G, ev, moment());
    if (v === 'wait') {
      pending = [ev, text, vars];
      waitTyping();
      return null;
    }
    if (!v) return null;
    const n = vars['n'];
    return play(v, text || textFor(ev, v, vars), { still: mode() === 'off' || strict(), ...(typeof n === 'number' ? { arg: n } : {}) });
  }
  /** A milestone while typing plays once the learner stops typing. */
  function waitTyping(): void {
    stopTimer(timers.wait);
    timers.wait = every(() => {
      if (!pending) {
        stopTimer(timers.wait);
        return;
      }
      if (!typing()) {
        stopTimer(timers.wait);
        const p = pending;
        pending = null;
        big(...p);
      }
    }, 1500);
  }
  function play(v: string, text: string, o: { still?: boolean; arg?: number } = {}): string {
    const variant = VARS[v];
    const box0 = fx();
    if (!variant || !box0) return v;
    const [dur, props] = variant,
      still = !!o.still;
    played(G, v, d.now());
    const box = d.doc.createElement('div');
    box.className = `ns-cele v-${v}${still ? ' still' : ''}`;
    box.setAttribute('role', 'status');
    box.setAttribute('aria-live', 'polite');
    render(
      html`<div class="cb">${text}</div>
        ${
          still
            ? nothing
            : html`<div class="stage">
                <span class="ns-face ${v === 'dance' ? 'wiggle' : ''}">${unsafeHTML(d.mascot(d.character()))}</span
                >${unsafeHTML(props(o.arg))}
              </div>`
        }`,
      box,
    );
    box0.querySelectorAll('.ns-cele').forEach(x => {
      x.remove();
    });
    box0.append(box);
    stopTimer(timers.end);
    stopTimer(timers.count);
    if (v === 'timer' && !still) {
      let n = 5;
      timers.count = every(() => {
        n--;
        const s = box.querySelector('.swn');
        if (s && n > 0) s.textContent = String(n);
        else stopTimer(timers.count);
      }, 1000);
    }
    d.doc.body.classList.add('celeon');
    timers.end = later(end, still ? 2600 : dur);
    return v;
  }
  function end(): void {
    stopTimer(timers.count);
    stopTimer(timers.end);
    const c = fx()?.querySelector('.ns-cele');
    if (!c) return;
    c.classList.add('out');
    later(() => {
      c.remove();
      if (!fx()?.querySelector('.ns-cele')) d.doc.body.classList.remove('celeon');
    }, 450);
  }
  /** The countdown of a running timer drill drives the stopwatch's number (5, 4, 3…). */
  function tick(n: number): void {
    stopTimer(timers.count);
    const s = fx()?.querySelector('.ns-cele .swn');
    if (s && n > 0) s.textContent = String(n);
  }

  function answered(right: boolean, o: { hard?: boolean } = {}): void {
    const small = onAnswer(G, right, !!o.hard, moment(), (ev, key) => !!big(ev, key ? d.say(key) : undefined));
    if (!small) return;
    react(small);
    if (restDue(G, d.now())) big('rest');
  }

  d.doc.addEventListener('keydown', e => {
    if (e.key === 'Escape' && fx()?.querySelector('.ns-cele')) end();
  });

  /** The first open of the day: a 7/30-day streak, or coming back after 3+ days. Called once by the shell. */
  function dayStart(acc: string): void {
    try {
      const k = `noema1:${acc}:meta:lastOpen`,
        last = Number(d.kv.get(k)) || 0,
        now = d.now(),
        day = d.today();
      if (d.kv.get(k + 'Day') === day) return;
      d.kv.set(k, String(now));
      d.kv.set(k + 'Day', day);
      const o = dayStartOccasion(last, now, d.streak());
      if (o?.ev === 'back')
        later(() => {
          big('back');
        }, 1200);
      else if (o?.ev === 'streak')
        later(() => {
          big('streak', null, { n: o.n });
        }, 1200);
    } catch (e) {
      d.report('react.dayStart', e);
    }
  }

  return { react, big, play, end, tick, answered, dayStart, VARS, EV, COOLDOWN, MILESTONE, state: G };
}

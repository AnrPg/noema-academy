/**
 * The open subject's small feedback on the page: a modal box (the older screens' dialogs: `.modal` › `.box`), a yes/no
 * question in one, the confetti of a win, and the colour theme the learner chose (S.settings.theme). Toasts go through
 * the Notifier port (the composition hands them over).
 */
import { h } from './dom.ts';

export interface FeedbackDeps {
  /** the words of the interface */
  readonly t: (key: string) => string;
  /** marks a box whose texts the plain-language switch may rewrite (Noema.plain.watch) */
  readonly watch: (box: HTMLElement) => void;
}

export interface Feedback {
  /** opens a modal box: build(box, close) fills it → close */
  readonly modal: (build: (box: HTMLElement, close: () => void) => void) => () => void;
  /** asks a yes/no question; onYes runs on yes */
  readonly confirmBox: (text: string, onYes: () => void) => void;
  /** confetti from the middle of the screen (none when the learner asked for less motion) */
  readonly confetti: (n?: number) => void;
  /** the colour theme: 'auto' follows the system */
  readonly applyTheme: (theme: unknown) => void;
}

const COLOURS = ['#ff6b6b', '#ffb020', '#2ec4b6', '#4d7cfe', '#a35cff', '#40c057', '#e64fa5'];
const CONFETTI_FRAMES = 140;

export function createFeedback(d: FeedbackDeps): Feedback {
  function modal(build: (box: HTMLElement, close: () => void) => void): () => void {
    const m = h('div', {
      class: 'modal',
      onclick: (e: Event) => {
        if (e.target === m) close();
      },
    });
    const box = h('div', { class: 'box' });
    m.append(box);
    const close = (): void => {
      m.remove();
    };
    build(box, close);
    d.watch(box);
    document.body.append(m);
    return close;
  }
  return {
    modal,
    confirmBox(text, onYes) {
      modal((b, close) => {
        b.append(
          h('h3', {}, text),
          h(
            'div',
            { class: 'row', style: { marginTop: '18px', justifyContent: 'flex-end' } },
            h('button', { class: 'btn', onclick: close }, d.t('engine.core.cancel')),
            h(
              'button',
              {
                class: 'btn primary',
                onclick: () => {
                  close();
                  onYes();
                },
              },
              d.t('engine.core.yes'),
            ),
          ),
        );
      });
    },
    confetti(n = 120) {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; // i18n-ignore
      let cv = document.querySelector<HTMLCanvasElement>('#confetti');
      if (!cv) {
        cv = h('canvas', { id: 'confetti' }) as HTMLCanvasElement;
        document.body.append(cv);
      }
      const canvas = cv,
        ctx = canvas.getContext('2d');
      if (!ctx) return;
      canvas.width = innerWidth;
      canvas.height = innerHeight;
      const ps = Array.from({ length: n }, () => ({
        x: innerWidth / 2 + (Math.random() - 0.5) * 200,
        y: innerHeight * 0.35,
        vx: (Math.random() - 0.5) * 16,
        vy: -Math.random() * 14 - 4,
        s: Math.random() * 7 + 4,
        c: COLOURS[Math.floor(Math.random() * COLOURS.length)] ?? COLOURS[0] ?? '',
        r: Math.random() * 6,
        vr: (Math.random() - 0.5) * 0.4,
      }));
      let fr = 0;
      const tick = (): void => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        for (const p of ps) {
          p.vy += 0.35;
          p.vx *= 0.99;
          p.x += p.vx;
          p.y += p.vy;
          p.r += p.vr;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.r);
          ctx.fillStyle = p.c;
          ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
          ctx.restore();
        }
        if (++fr < CONFETTI_FRAMES) requestAnimationFrame(tick);
        else ctx.clearRect(0, 0, canvas.width, canvas.height);
      };
      tick();
    },
    applyTheme(theme) {
      const root = document.documentElement;
      if (theme === 'auto') delete root.dataset.theme;
      else root.dataset.theme = String(theme);
    },
  };
}

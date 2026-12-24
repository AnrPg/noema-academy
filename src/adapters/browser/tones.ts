/**
 * The answers' short sounds in the browser (Web Audio): ✓ two rising notes, a win four, a tap one, ✗ two low ones. The
 * AudioContext is made on the first sound (a browser lets a page start one only after the learner touched it).
 */
import type { ErrorReporter } from '../../ports/error-reporter.ts';

export type ToneKind = 'ok' | 'bad' | 'win' | 'tap';

interface AudioWindow {
  readonly AudioContext?: typeof AudioContext;
  readonly webkitAudioContext?: typeof AudioContext;
}

const NOTES: Readonly<Record<ToneKind, readonly number[]>> = { ok: [660, 880], win: [523, 659, 784, 1046], tap: [540], bad: [220, 180] };

/** → play(kind): nothing when `on()` says the learner turned the sounds off */
export function browserTones(on: () => boolean, errors: ErrorReporter): { play(kind: ToneKind): void } {
  let ac: AudioContext | null = null;
  return {
    play(kind) {
      if (!on()) return;
      try {
        const w = globalThis as unknown as AudioWindow,
          Ctx = w.AudioContext ?? w.webkitAudioContext;
        if (!Ctx) return;
        const ctx = (ac ??= new Ctx());
        NOTES[kind].forEach((f, i) => {
          const o = ctx.createOscillator(),
            g = ctx.createGain();
          o.type = kind === 'bad' ? 'triangle' : 'sine';
          o.frequency.value = f;
          const t = ctx.currentTime + i * 0.09;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(0.08, t + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
          o.connect(g).connect(ctx.destination);
          o.start(t);
          o.stop(t + 0.2);
        });
      } catch (e) {
        errors.report(e, { where: 'engine.sound', severity: 'debug' });
      }
    },
  };
}

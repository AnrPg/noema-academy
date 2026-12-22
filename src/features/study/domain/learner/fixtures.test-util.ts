/**
 * Test helpers of the learner model: events made through the real contract (makeEvent), at given minutes and days, and
 * three synthetic learners whose truth is known (signals_replay in learner.test.ts).
 */
import { makeEvent, type EventDataMap, type EventType, type LearningEvent } from '../events/index.ts';

export const T0 = Date.UTC(2026, 11, 1, 8);
export const MIN = 60_000;
export const DAY = 86_400_000;
const stamp = (wall: number, n: number): string => `${String(wall).padStart(15, '0')}-${String(n).padStart(5, '0')}-dev1`;
const dayOf = (wall: number): string => new Date(wall).toISOString().slice(0, 10);

export class Log {
  readonly events: LearningEvent[] = [];
  #n = 0;
  add<T extends EventType>(type: T, at: number, data: EventDataMap[T], where: { subject?: string; item?: string } = {}): LearningEvent<T> {
    const id = `evt-${String(++this.#n).padStart(6, '0')}`;
    const r = makeEvent({ type, data, ...where }, { id, hlc: stamp(at, this.#n), day: dayOf(at), device: 'dev1', account: 'me' });
    if (!r.ok) throw r.error;
    this.events.push(r.value as LearningEvent);
    return r.value;
  }
  answer(
    at: number,
    item: string,
    ok: boolean,
    extra: Partial<EventDataMap['answer.given']> = {},
    subject = 's1',
  ): LearningEvent<'answer.given'> {
    return this.add('answer.given', at, { ok, ...extra }, { subject, item });
  }
}

/** A deterministic pseudo-random stream (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Persona = 'steady' | 'overconfident' | 'tiring';

/** A learner over 10 days, 30 answers a day on 20 exercises, plus card reviews, whose behaviour is known:
    steady — right 85 %, confidence matches, steady pace;
    overconfident — right 55 %, says "sure" on most answers, fast;
    tiring — right 90 % early in each session, 40 % in its second half, slower as it goes, low energy said. */
export function persona(kind: Persona, seed = 7): LearningEvent[] {
  const log = new Log();
  const r = rng(seed);
  for (let d = 0; d < 10; d++) {
    const start = T0 + d * DAY;
    for (let i = 0; i < 30; i++) {
      const at = start + i * MIN;
      const item = `ex${String(Math.floor(r() * 20))}`;
      const late = i >= 15;
      const p = kind === 'steady' ? 0.85 : kind === 'overconfident' ? 0.55 : late ? 0.4 : 0.9;
      const ok = r() < p;
      const conf =
        kind === 'overconfident' ? (r() < 0.85 ? 'sure' : 'think') : ok ? (r() < 0.7 ? 'sure' : 'think') : r() < 0.6 ? 'guess' : 'think';
      const ms = Math.round((kind === 'overconfident' ? 2500 : kind === 'tiring' && late ? 14000 : 7000) * (0.7 + r() * 0.6));
      log.answer(at, item, ok, { firstTry: true, conf, ms, mode: 'round', choice: ok ? 0 : 1 + Math.floor(r() * 3) });
    }
    for (let c = 0; c < 5; c++)
      log.add(
        'card.reviewed',
        start + 40 * MIN + c * MIN,
        { rating: r() < (kind === 'overconfident' ? 0.6 : 0.9) ? 3 : 1 },
        { subject: 's1', item: `card${String(c)}` },
      );
    if (kind === 'tiring') log.add('reflection.recorded', start + 50 * MIN, { at: 'session_end', energy: 2, mood: 3 });
  }
  return log.events;
}

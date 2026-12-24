/**
 * The character's reactions to what the learner did (docs/UI_MAP.md §Reactions): the rules, without the page.
 *   · small: always, on the tutor button (a hop when right, a tilt when wrong);
 *   · big: a little stage with the character and its props. At random at most once every 3 minutes; milestones (timer,
 *     chapter, step, treasure, medal, boss won, level, streak…) always play;
 *   · never while typing (milestones wait until the learner stops typing), never the same variant twice in a row;
 *   · game mode "calm" → only milestones; "off" or reduced motion → only the message, without moving;
 *   · a strict character (Prism) shows only the message, never props.
 * The state is one plain object the page keeps (and the suites read); these functions change it as the rules say.
 */
export const COOLDOWN = 180e3;
export const MILESTONE: ReadonlySet<string> = new Set([
  'timer',
  'timerwin',
  'chapter',
  'node',
  'treasure',
  'medal',
  'bosswin',
  'level',
  'streak',
  'goal',
  'gym',
  'hello',
]);
/** The small reaction's animation classes, per kind. */
export const SMALL: Readonly<Record<string, string>> = { ok: 'hop', wrong: 'tilt', node: 'hop', gym: 'hop wiggle' };
/** When each set of big variants plays (the texts are sh.rx.<occasion>, several per occasion, "|"-separated). */
export const EV: Readonly<Record<string, readonly string[]>> = {
  correct: ['boing', 'spin', 'wobble', 'zoom', 'hearts'],
  wrong: ['faint', 'dizzy', 'sweat'],
  wrong3: ['sign'],
  timer: ['timer'],
  timerwin: ['fireworks', 'trophy'],
  boss: ['drum'],
  bosswin: ['trophy', 'fireworks'],
  chapter: ['dance', 'spin', 'fireworks', 'chest'],
  node: ['map', 'zoom'],
  treasure: ['treasure'],
  gym: ['flex', 'boing'],
  streak: ['cake', 'fireworks'],
  goal: ['highfive', 'hearts'],
  level: ['balloons', 'spin'],
  medal: ['trophy', 'chest'],
  perfect: ['hearts', 'dance'],
  back: ['peek'],
  rest: ['zzz'],
  hello: ['peek', 'balloons'],
};

export type GameMode = 'playful' | 'calm' | 'off';

export interface ReactionState {
  streak: number;
  wrongRun: number;
  lastBig: number;
  oops: boolean;
  last: string;
  started: number;
  restShown: boolean;
}
export const newReactionState = (now: number): ReactionState => ({
  streak: 0,
  wrongRun: 0,
  lastBig: 0,
  oops: false,
  last: '',
  started: now,
  restShown: false,
});

export interface Moment {
  readonly now: number;
  readonly mode: GameMode;
  readonly typing: boolean;
  /** A number in [0, 1). */
  readonly random: () => number;
}

export const pickOne = <T>(a: readonly T[], random: () => number): T | undefined => a[Math.floor(random() * a.length)];

/** A big reaction for an occasion: the variant to play, 'wait' (a milestone while typing) or null (the rules say no). */
export function bigDecision(s: ReactionState, ev: string, m: Moment): string | null {
  const vs = EV[ev];
  if (!vs) return null;
  const milestone = MILESTONE.has(ev);
  if (!milestone && (m.mode !== 'playful' || m.now - s.lastBig < COOLDOWN)) return null;
  if (m.typing && ev !== 'timer') return milestone ? 'wait' : null;
  const pool = vs.length > 1 ? vs.filter(v => v !== s.last) : vs;
  return pickOne(pool, m.random) ?? null;
}

/** A variant starts playing. */
export function played(s: ReactionState, variant: string, now: number): void {
  s.last = variant;
  s.lastBig = now;
}

/** After every answer (big ones are rare; hard = a difficult exercise, or 8/10+ on an open one): tries the big ones
    through `tryBig` (true when one played) → the small one to play, or null when a big one played. */
export function onAnswer(
  s: ReactionState,
  right: boolean,
  hard: boolean,
  m: Moment,
  tryBig: (ev: string, textKey?: string) => boolean,
): 'ok' | 'wrong' | null {
  const calm = m.now - s.lastBig > COOLDOWN;
  if (right) {
    s.wrongRun = 0;
    s.streak++;
    s.oops = false;
    const five = s.streak % 5 === 0;
    if (!m.typing && m.mode === 'playful' && calm && (five || hard || m.random() < 1 / 8))
      if (tryBig('correct', five ? 'correct.five' : hard ? 'correct.hard' : undefined)) return null;
    return 'ok';
  }
  s.streak = 0;
  s.wrongRun++;
  if (s.wrongRun === 3 && m.mode === 'playful' && calm && tryBig('wrong3')) return null;
  if (!m.typing && !s.oops && m.mode === 'playful' && m.now - s.lastBig > COOLDOWN && m.random() < 1 / 10) {
    s.oops = true;
    if (tryBig('wrong')) return null;
  }
  s.oops = false;
  return 'wrong';
}

/** 40 minutes of study without a break: once per session. */
export function restDue(s: ReactionState, now: number): boolean {
  if (s.restShown || now - s.started <= 40 * 60e3) return false;
  s.restShown = true;
  return true;
}

/** The first open of a day: coming back after 3+ days, or a 7/30-day streak (and every 30 after). */
export function dayStartOccasion(lastOpen: number, now: number, streak: number): { ev: 'back' } | { ev: 'streak'; n: number } | null {
  if (lastOpen && now - lastOpen > 3 * 864e5) return { ev: 'back' };
  if (streak === 7 || streak === 30 || (streak > 30 && streak % 30 === 0)) return { ev: 'streak', n: streak };
  return null;
}

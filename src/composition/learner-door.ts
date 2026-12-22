/**
 * NoemaCore.learner — the learning loop and the learning helpers for the screens (Today, Progress): their operations
 * (learn.*, agents.*) run in the lazy piece build/learner.js (src/composition/learner-loop.ts), loaded the first time a
 * screen asks. Plain values and promises; an operation's refusal is thrown as its NoemaError.
 *
 *   NoemaCore.learner.call(op, input) → Promise<the operation's data>     (the learner of the open log calls it)
 *   NoemaCore.learner.planToday() → Promise   today's session planned once a day on this device (agents.plan_session;
 *                                    the day is kept in noema-plan:<account>)
 *   NoemaCore.learner.study(subject) → the study pages' port (src/features/study/ui/host.ts LearningLoopPort): hints one
 *                                    level at a time, "what happened?" after a mistake, the open patterns of mistakes
 *   NoemaCore.learner.content(fn) → the subject's pack for the helpers: fn(subject) → Promise<{ chapters } | null>
 *                                    (null, or unset: the pack this device keeps for the account, `packs` <account>|<subject>)
 */
import { NoemaError } from '../kernel/errors.ts';
import type { OperationBus } from '../features/platform/application/operation-bus.ts';
import type { LearningLog } from '../features/study/application/learning-log.ts';
import type { LearningLoopPort, MistakePattern } from '../features/study/ui/host.ts';
import type { BridgeExtension } from './bridge.ts';
import { token } from './container.ts';
import type { LearnerPiece, PackReader } from './learner-loop.ts';
import { randomId } from './sync.ts';
import { CLOCK, LEARNING, STORAGE } from './tokens.ts';

/** Where build/learner.js leaves its module (src/composition/learner-piece.ts). */
export const LEARNER_PIECE_KEY = '__noemaLearnerPiece';
/** the load of build/learner.js (registered by the browser root, next to build/app.js) */
export const LEARNER_PIECE = token<() => Promise<LearnerPiece>>('learner.piece', 'the load of build/learner.js');

/** NoemaCore.learner: the learning loop for the screens. */
export const learnerLoopBridge: BridgeExtension = {
  name: 'learner',
  build(r) {
    let bus: Promise<OperationBus> | null = null;
    let reader: PackReader | null = null;
    const L = (): LearningLog => r.get(LEARNING);
    const stored: PackReader = async subject => {
      const a = L().account;
      if (!a) return null;
      const x = await r.get(STORAGE).docs.get<{ chapters?: unknown }>('packs', `${a}|${subject}`);
      return x.ok ? (x.value ?? null) : null;
    };
    const B = (): Promise<OperationBus> =>
      (bus ??= r
        .get(LEARNER_PIECE)()
        .then(piece =>
          piece.learnerLoopBus(
            {
              log: L(),
              docs: r.get(STORAGE).docs,
              clock: r.get(CLOCK),
              newId: () => 'op-' + randomId(),
              local: now => {
                const t = new Date(now);
                return { day: r.get(CLOCK).today(), minutes: t.getHours() * 60 + t.getMinutes() };
              },
            },
            () => async subject => (reader ? await reader(subject).catch(() => null) : null) ?? stored(subject),
          ),
        )).catch((e: unknown) => {
        bus = null; // a failed load may be tried again
        throw e;
      });
    const call = async (op: string, input: unknown = {}): Promise<unknown> => {
      const account = L().account;
      if (!account) throw new NoemaError('dependency.unavailable', 'no learning log is open', { params: { dependency: 'log' } });
      const x = await (await B()).call(op, input, { principal: { id: account, kind: 'learner', scopes: ['learn:*', 'agents:*'] } });
      if (!x.ok) throw x.error;
      return x.value.data;
    };
    return Object.freeze({
      call,
      /** the study pages' port for one subject: a refused hint comes back as its reason, every other failure is thrown */
      study(subject: string): LearningLoopPort {
        return {
          async hint(item, current, thinkingMs) {
            try {
              return (await call('learn.request_hint', { subject, item, current, thinkingMs: Math.max(0, Math.round(thinkingMs)) })) as {
                level: number;
                form: 'notice' | 'element' | 'principle' | 'worked_example' | 'solution';
              };
            } catch (e) {
              // (build/learner.js has its own copy of the kernel: its errors are told by their code, not their class)
              const x = e as { code?: unknown; params?: { rule?: unknown } } | null;
              const rule = x?.code === 'input.constraint' ? x.params?.rule : undefined;
              if (rule === 'think_first' || rule === 'exam' || rule === 'no_more') return { refused: rule };
              throw e;
            }
          },
          async whatHappened(item, cause) {
            await call('learn.answer_what_happened', { subject, item, cause });
          },
          async patterns() {
            const r = (await call('learn.list_hypotheses', { subject, open: true })) as { hypotheses: readonly MistakePattern[] };
            return r.hypotheses.map(h => ({ id: h.id, kind: h.kind, learnable: h.learnable, target: h.target, support: h.support }));
          },
        };
      },
      /** today's session planned once a day on this device: the helpers' decisions recorded, the blueprint read after */
      async planToday(): Promise<void> {
        const account = L().account;
        if (!account) return;
        const kv = r.get(STORAGE).kv,
          key = `noema-plan:${account}`,
          day = r.get(CLOCK).today();
        const had = kv.get(key);
        if (had.ok && had.value === day) return;
        const x = await (
          await B()
        ).call('agents.plan_session', {}, { principal: { id: account, kind: 'learner', scopes: ['learn:*', 'agents:*'] } });
        if (!x.ok) throw x.error;
        kv.set(key, day);
      },
      content(fn: PackReader | null) {
        reader = fn;
        bus = null;
      },
    });
  },
};

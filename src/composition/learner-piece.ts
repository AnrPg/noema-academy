/**
 * The entry of build/learner.js (tools/esbuild.mjs, kind "lazy"): the learning loop and the learning helpers' operations
 * (src/composition/learner-loop.ts). NoemaCore.learner (src/composition/learner-door.ts) runs it the first time a screen
 * asks; the one-file bundle keeps it as text. The only module with a side effect on import; tests import learner-loop.ts.
 */
import { LEARNER_PIECE_KEY } from './learner-door.ts';
import { learnerLoopBus, type LearnerPiece } from './learner-loop.ts';

const piece: LearnerPiece = { learnerLoopBus };
(globalThis as Record<string, unknown>)[LEARNER_PIECE_KEY] = piece;

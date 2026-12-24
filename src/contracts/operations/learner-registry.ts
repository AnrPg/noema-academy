/**
 * The registry the learning loop on the device carries (build/learner.js, src/composition/learner-loop.ts): only the
 * learner's operations (learn.*, library.tag_distractor) and the learning helpers' (agents.*), which are all that bus
 * handles. Every other context's descriptors (the institutions' plans, training, policies …) stay out of the learner's
 * bundle (phase-3 review S1-14); the full registry is defaultRegistry() in ./index.ts.
 */
import { EVENT_NAMES } from '../events/cloudevents.ts';
import { AGENT_OPERATIONS } from './catalog/agents.ts';
import { LEARNER_LOOP_OPERATIONS, LEARNER_OPERATIONS } from './catalog/learner.ts';
import { createOperationRegistry, type OperationRegistry } from './registry.ts';

/** the operations the device's learning loop handles */
export const LEARNER_BUS_OPERATIONS = [...LEARNER_OPERATIONS, ...LEARNER_LOOP_OPERATIONS, ...AGENT_OPERATIONS] as const;

/** A registry of the learning loop's operations alone (each checked against the event catalogue, as in defaultRegistry). */
export function learnerRegistry(): OperationRegistry {
  const r = createOperationRegistry({ events: EVENT_NAMES });
  for (const d of LEARNER_BUS_OPERATIONS) {
    const x = r.register(d);
    if (!x.ok) throw x.error;
  }
  return r;
}

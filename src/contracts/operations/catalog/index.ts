/** Every operation noema-lite has declared, in the order of the packages that added them (the registry sorts by name). */
import type { OperationDescriptor } from '../descriptor.ts';
import { FOUNDATION_OPERATIONS } from './foundation.ts';
import { LEARNER_OPERATIONS } from './learner.ts';

export const OPERATIONS: readonly OperationDescriptor[] = [...FOUNDATION_OPERATIONS, ...LEARNER_OPERATIONS];

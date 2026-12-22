/**
 * What a decision ends as once people have had their word (ADR 019: a record's own status is never rewritten; overrides
 * are added to it). learn's agents.decide_proposal adds an override to a status (applied / rejected); agents.override
 * adds one to an action ("none" takes the decision away, another action replaces it and applies). The last word wins.
 */
import type { DecisionRecord, DecisionStatus } from '../../compliance/domain/decision-record.ts';

const STATUSES: ReadonlySet<string> = new Set<DecisionStatus>(['applied', 'observed', 'deferred', 'rejected']);

export interface Effective {
  readonly status: DecisionStatus;
  /** the action that ends up shown, or null when none */
  readonly action: string | null;
  /** a person replaced the agent's action with another one */
  readonly replaced: boolean;
  /** when the effective status was set (the record's time, or the override's) */
  readonly at: string;
}

export function effectiveOf(r: Pick<DecisionRecord, 'status' | 'chosen' | 'overrides' | 'at'>): Effective {
  let status: DecisionStatus = r.status;
  let action: string | null = r.chosen?.action ?? null;
  let replaced = false;
  let at = r.at;
  for (const o of r.overrides) {
    at = o.at;
    if (STATUSES.has(o.to)) status = o.to as DecisionStatus;
    else if (o.to === 'none') {
      status = 'rejected';
      action = null;
    } else {
      status = 'applied';
      replaced = replaced || o.to !== r.chosen?.action;
      action = o.to;
    }
  }
  return { status, action, replaced, at };
}

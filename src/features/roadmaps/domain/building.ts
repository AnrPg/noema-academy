/* A Roadmap as the Roadmap builder holds it (curriculum.ts re-exports this): a module of its own, so the screens' bundle
   (build/ui.js) can fill an older record's fields without carrying the builder. */
import type { Roadmap } from './model.ts';

export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/** A Roadmap as the builder holds it: the record with the fields the four agents fill. */
export interface BuildingRoadmap extends Roadmap {
  goal: string;
  title: string;
  stage: string;
  status: string;
  log?: { t: number; m: string; via?: string }[];
  usage?: Usage;
  goalId: string | null;
  synthesisId?: string | null;
  bottlenecks?: { node: string; why: string }[];
  coveragePlan?: string[];
  audit?: unknown[];
}

/** A saved Roadmap as the builder holds it: the same object, the builder's fields filled where an older record lacks them
    (a record made by blank() has them all, so nothing changes for it). */
export function asBuilding(c: Roadmap): BuildingRoadmap {
  const goal = c.goal ?? c.title ?? '';
  return Object.assign(c, {
    goal,
    title: c.title ?? goal,
    stage: c.stage ?? 'dag',
    status: c.status ?? 'building',
    goalId: typeof c['goalId'] === 'string' ? c['goalId'] : null,
  });
}

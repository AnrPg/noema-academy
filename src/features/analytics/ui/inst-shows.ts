/**
 * Who sees the nav entries of the reports area that a role of the tenant alone does not decide (InstScreenDef.shows,
 * docs/adr/073): learning across the school (a manager, or a unit role allowing `learning.overview`, docs/adr/096) and the
 * wellbeing alerts (the school counsellor and the wellbeing alert reviewer only, docs/adr/097). Each asks the server once;
 * a refusal hides the entry. Kept apart from the screens: build/inst.js carries the registry, not the screens.
 */
import type { InstContext } from '../../../ui/screens/inst/registry.ts';

export const learningShows = (ctx: InstContext): Promise<boolean> =>
  ctx.ops.reportGetProgrammeLearning({ tenantId: ctx.tenant.id, limit: 1 }).then(
    () => true,
    () => false,
  );

export const wellbeingShows = (ctx: InstContext): Promise<boolean> =>
  ctx.can('owner', 'admin', 'teacher', 'staff')
    ? ctx.ops.agentsListWellbeingAlerts({ tenantId: ctx.tenant.id, limit: 1 }).then(
        () => true,
        () => false,
      )
    : Promise.resolve(false);

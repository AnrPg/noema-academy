/**
 * The institutions area's screens of "load" (docs/adr/086; phase 4, the owner's choices in CHOICES.md "Homework load"):
 * the homework load across a learner's classes and the short oral check of authenticity. The warning when work is
 * published (the owner's choice A) is on the assignment's own screen (area "assign", inst-teach.ts); here are the views
 * B and C of the load (a class's or a learner's week, one meter per day), the heat map of a year group, the oral checks
 * (C: after the talk, notes; B: the list of open checks) with a hand-in's writing history, and a learner's own week.
 * Words: i18n/inst-assign (inst.assign.load.…, inst.assign.oral.…). Paths start with 'load'; nav order 32–35. They sit in
 * the Work section (Work & exams for the staff, Work for a learner: src/ui/screens/inst/spaces.ts).
 */
import type { Role } from '../../../contracts/tenancy.ts';
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';

const TEACH: readonly Role[] = ['owner', 'admin', 'teacher'];

export const LOAD_SCREENS: readonly InstScreenDef[] = [
  {
    id: 'load.week',
    area: 'load',
    path: 'load',
    tag: 'noema-inst-load-week',
    title: 'inst.assign.load.week.title',
    roles: TEACH,
    nav: { label: 'inst.assign.load.nav', icon: 'progress', order: 34, sub: 'inst.assign.load.navSub' },
  },
  {
    id: 'load.units',
    area: 'load',
    path: 'load/units',
    tag: 'noema-inst-load-units',
    title: 'inst.assign.load.heat.title',
    roles: TEACH,
    nav: { label: 'inst.assign.load.heat.nav', icon: 'level', order: 35, sub: 'inst.assign.load.heat.navSub' },
  },
  {
    id: 'load.oral',
    area: 'load',
    path: 'load/oral',
    tag: 'noema-inst-load-oral',
    title: 'inst.assign.oral.list',
    roles: TEACH,
    nav: { label: 'inst.assign.oral.nav', icon: 'chat', order: 36, sub: 'inst.assign.oral.navSub' },
  },
  {
    id: 'load.history',
    area: 'load',
    path: 'load/history/:submissionId',
    tag: 'noema-inst-load-history',
    title: 'inst.assign.oral.history',
    roles: TEACH,
    parent: 'load.oral',
  },
  {
    id: 'load.mine',
    area: 'load',
    path: 'load/mine',
    tag: 'noema-inst-load-mine',
    title: 'inst.assign.load.mine.title',
    roles: ['learner'],
    nav: { label: 'inst.assign.load.mine.nav', icon: 'progress', order: 37, sub: 'inst.assign.load.mine.navSub' },
  },
];

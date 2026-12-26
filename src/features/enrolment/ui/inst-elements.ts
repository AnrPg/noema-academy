/**
 * The elements of the institutions area's screens of "enrol" (phase 4, UI-4): the lazy piece build/inst-enrol.js
 * (src/composition/inst-enrol-piece.ts) hands them to the area's frame, which defines them the first time a screen of
 * "enrol" opens. The screens' entries (path, roles, nav) are in ./inst.ts, which build/inst.js carries.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { EnrolApps } from './inst-apps.ts';
import { EnrolChange } from './inst-change.ts';
import { EnrolLearners, EnrolRecord } from './inst-record.ts';

export const ENROL_ELEMENTS: InstElements = {
  'noema-inst-enrol-apps': EnrolApps,
  'noema-inst-enrol-learners': EnrolLearners,
  'noema-inst-enrol-record': EnrolRecord,
  'noema-inst-enrol-change': EnrolChange,
};

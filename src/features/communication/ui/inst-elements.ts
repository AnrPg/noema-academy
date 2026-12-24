/**
 * The elements of the institutions area's screens of "notify" (docs/adr/054): the lazy piece build/inst-notify.js
 * (src/composition/inst-notify-piece.ts) hands them to the area's frame, which defines them the first time a screen of
 * "notify" opens. The screens' entries (path, roles, nav) are in ./inst.ts, which build/inst.js carries.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { NotifyHooks } from './inst-hooks.ts';
import { NotifyInbox } from './inst-inbox.ts';
import { NotifySettings } from './inst-settings.ts';

export const NOTIFY_ELEMENTS: InstElements = {
  'noema-inst-notify-inbox': NotifyInbox,
  'noema-inst-notify-settings': NotifySettings,
  'noema-inst-notify-hooks': NotifyHooks,
};

/**
 * The institutions area's screens of "notify" (docs/adr/053, docs/handoff/ui2-screens.md): the person's notifications
 * from the server with their unread count on the nav, their notification settings with push on this device (docs/adr/033),
 * and the tenant's webhooks for its managers (docs/adr/034). Words: i18n/inst-notify (inst.notify.…). Paths start with
 * 'notify'; nav order 60–69.
 */
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';
import { NotifyHooks } from './inst-hooks.ts';
import { NotifyInbox } from './inst-inbox.ts';
import { NotifySettings } from './inst-settings.ts';

const EVERYONE = ['owner', 'admin', 'teacher', 'staff', 'learner', 'guardian'] as const;

export const NOTIFY_SCREENS: readonly InstScreenDef[] = [
  {
    id: 'notify.inbox',
    area: 'notify',
    path: 'notify',
    tag: 'noema-inst-notify-inbox',
    element: NotifyInbox,
    title: 'inst.notify.inbox.title',
    roles: EVERYONE,
    nav: {
      label: 'inst.notify.nav',
      icon: 'bell',
      order: 60,
      sub: 'inst.notify.navSub',
      badge: {
        count: ctx => ctx.ops.commGetNotifications({ unreadOnly: true, limit: 1 }).then(r => r.unread),
        label: 'inst.notify.badge',
      },
    },
  },
  {
    id: 'notify.settings',
    area: 'notify',
    path: 'notify/settings',
    tag: 'noema-inst-notify-settings',
    element: NotifySettings,
    title: 'inst.notify.settings.title',
    roles: EVERYONE,
    parent: 'notify.inbox',
  },
  {
    id: 'notify.hooks',
    area: 'notify',
    path: 'notify/hooks',
    tag: 'noema-inst-notify-hooks',
    element: NotifyHooks,
    title: 'inst.notify.hooks.title',
    roles: ['owner', 'admin'],
    nav: { label: 'inst.notify.hooks.nav', icon: 'link', order: 61, sub: 'inst.notify.hooks.navSub' },
  },
];

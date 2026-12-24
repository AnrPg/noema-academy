/**
 * Opening a Roadmap dialog: an overlay of the older screens (`.noema-overlay > .noema-ovbox` with the dialog's classes) with
 * the dialog in it; the overlay's close is the dialog's. One StepAttach per app (its re-plans that run are the app's).
 */
import type { I18n } from '../../../../ports/i18n.ts';
import { createStepAttach, type AttachNews, type StepAttach } from '../../application/attach.ts';
import type { RoadmapsData } from '../data.ts';
import type { RoadmapDialog } from './base.ts';
import type { DialogsPort } from './port.ts';

export function openIn<E extends RoadmapDialog>(port: DialogsPort, el: E, classes: readonly string[], o?: { closable?: boolean }): E {
  port.overlay((box, close) => {
    box.classList.add(...classes);
    el.close = close;
    box.append(el);
  }, o);
  return el;
}

/** A dialog element with its properties set. */
export const make = <E extends RoadmapDialog>(el: E, props: Partial<E>): E => Object.assign(el, props);

/** The news of attaching a subject, in the learner's words. */
export function attachWords(i18n: I18n, n: AttachNews): [string, number] {
  const t = (k: string, p?: Record<string, string | boolean>): string => i18n.t('roadmap.map.att.' + k, p);
  switch (n.kind) {
    case 'error':
      return ['⚠️ ' + i18n.err(n.error), 6000];
    case 'teaches':
      return ['📦 ' + t('teaches', { subject: n.subject, title: n.title }), 3500];
    case 'attachedApp':
      return ['📦 ' + t('attachedApp', { title: n.title }), 6000];
    case 'attachedNoKey':
      return ['📦 ' + t('attachedNoKey', { title: n.title }), 7000];
    case 'attachedNow':
      return ['📦 ' + t('attachedNow', { title: n.title }), 3500];
    case 'appReplans':
      return ['🔄 ' + t('appReplans', { title: n.title }), 5000];
    case 'newPlan':
      return ['✅ ' + t('newPlan', { title: n.title, assigned: n.assigned ? 'yes' : 'no' }), 4000];
    case 'replanFail':
      return ['⚠️ ' + t('replanFail', { title: n.title, err: i18n.err(n.error) }), 7000];
  }
}

const attaches = new WeakMap<RoadmapsData, StepAttach>();
/** The app's StepAttach over this data port (its news as toasts). */
export function stepAttach(data: RoadmapsData, i18n: I18n): StepAttach {
  let a = attaches.get(data);
  if (!a) {
    const port = data.dialogs;
    a = createStepAttach(
      {
        get: (acc, cid) => data.roadmap(acc, cid),
        save: (acc, c) => {
          port.save(acc, c);
        },
        assign: (acc, cid, nid, sid, o) => port.edit.assign(acc, cid, nid, sid, o),
        plan: (acc, cid, ids) => port.edit.plan(acc, cid, ids),
        detach: (acc, cid, nid) => port.edit.detach(acc, cid, nid),
        keyReady: (acc, provider) => !!port.pick(acc, provider),
      },
      news => {
        const [text, ms] = attachWords(i18n, news);
        port.toast(text, ms);
      },
    );
    attaches.set(data, a);
  }
  return a;
}

/* Settings › Devices (#/me/devices, docs/UI_MAP.md; the owner's pick M3 A of the phase 6 mockups, 2026-12-26): the computers
   where the Noema Helper lets this account use the learner's own programs (Fusion, Blender). The page sees the Helper of THIS
   computer only (nothing about the pairing syncs: the key stays in this browser and in the Helper), so it lists this computer
   when this browser is paired with it: its system, the Helper's version, the programs found (Fusion with its add-in), the site,
   "Last seen now", and Unpair… (asked first: this browser forgets its key and the Helper forgets this site; work and scores
   stay). Not paired: "No computer is paired." and Add this computer, the three steps of the task (helper.ts setupCard). Below,
   where each course's Blender tasks run (this computer or our server, M5 A), changed here as from the task's ⋮.
   Mounted by the frame's page (src/composition/shell/devices-page.ts) from build/tools.js. */
import type { ToolLinks, ToolPlace } from '../../ports/tool.ts';
import { h } from '../dom.ts';
import { icon } from './icons.ts';
import { btn, chip, spinner, toolName, tooltips, type T } from './kit.ts';
import {
  OS_NAMES,
  detectOs,
  notePaired,
  setupCard,
  wasPaired,
  type HelperDownloads,
  type HelperReading,
  type LocalHelper,
} from './helper.ts';

export interface DevicesDeps {
  readonly t: T;
  /** the Helper on this computer; null where the page cannot reach one */
  readonly helper: LocalHelper | null;
  readonly downloads: HelperDownloads;
  /** the courses' choices (where each course's Blender tasks run) */
  readonly links: ToolLinks | null;
  /** a subject's name, or its id */
  readonly subjectName: (id: string) => string;
}

/* i18n-ignore-start */ // the programs' own names
const PROGRAM_NAMES: Readonly<Record<string, string>> = { fusion: 'Fusion', blender: 'Blender' };
/* i18n-ignore-end */

/** draws the page into box; → a function that removes what it added beyond box (its tooltip) */
export function mountDevices(box: HTMLElement, d: DevicesDeps): () => void {
  const { t } = d;
  const root = h('div', { class: 'tt-set tt-devices' });
  box.replaceChildren(root);
  const drop = tooltips(root);
  const status = h('p', { class: 'tt-sr', role: 'status', 'aria-live': 'polite' });
  const say = (text: string): void => {
    status.textContent = '';
    status.textContent = text;
  };
  const list = h('div', { class: 'tt-devlist' });
  let adding = false;
  let asking = false;
  let reading: HelperReading | null = d.helper?.state() ?? null;
  let gone = false;

  const progRows = (r: HelperReading): HTMLElement =>
    h(
      'div',
      { class: 'tt-progs' },
      ...(['fusion', 'blender'] as const).map(id => {
        const p = r.programs.find(x => x.id === id);
        const nm = PROGRAM_NAMES[id] ?? id;
        if (!p?.found)
          return h(
            'div',
            { class: 'gone' },
            icon(document, 'cube'),
            h('span', {}, t('engine.act.tool.local.devices.notFound', { program: nm })),
          );
        const b = p.bridge;
        return h(
          'div',
          {},
          icon(document, 'cube'),
          h('span', {}, `${nm} ${p.version ?? ''}`.trim()),
          id === 'fusion' && b
            ? chip(
                t(
                  b === 'connected'
                    ? 'engine.act.tool.local.devices.addinConnected'
                    : b === 'installed'
                      ? 'engine.act.tool.local.devices.addinInstalled'
                      : b === 'outdated'
                        ? 'engine.act.tool.local.devices.addinOutdated'
                        : 'engine.act.tool.local.devices.addinAbsent',
                ),
                { cls: b === 'connected' ? 'ok' : 'warn' },
              )
            : '',
        );
      }),
    );
  const unpairBtn = (): HTMLButtonElement => {
    const u = btn(t('engine.act.tool.local.devices.unpair'), { cls: 'sm ghost' });
    u.dataset.k = 'unpair';
    // what it unpairs, for a screen reader (phase 6 review 2, D12): this computer, by its system
    u.setAttribute('aria-label', t('engine.act.tool.local.devices.unpairLabel', { device: OS_NAMES[reading?.status.os ?? detectOs()] }));
    u.addEventListener('click', askUnpair);
    return u;
  };
  const row = (r: HelperReading | null): HTMLElement => {
    const os = r?.status.os ?? detectOs();
    const here = r?.status.state === 'paired';
    const kv: (string | Node)[] = [
      h('dt', {}, t('engine.act.tool.local.devices.system')),
      h('dd', {}, OS_NAMES[os]),
      h('dt', {}, t('engine.act.tool.local.devices.helper')),
      h('dd', {}, r?.status.version ?? '—'),
    ];
    if (r && here) kv.push(h('dt', {}, t('engine.act.tool.local.devices.programs')), h('dd', {}, progRows(r)));
    kv.push(
      h('dt', {}, t('engine.act.tool.local.devices.sites')),
      h('dd', {}, h('span', { class: 'tt-mono' }, box.ownerDocument.location.host)),
    );
    const tryB = btn(t('engine.act.tool.term.tryAgain'), { cls: 'sm', ico: 'refresh' });
    tryB.dataset.k = 'try';
    tryB.addEventListener('click', () => void load(true));
    return h(
      'div',
      { class: 'tt-drow', 'data-k': 'device' },
      h(
        'div',
        { class: 'hd' },
        icon(document, 'laptop'),
        h('b', {}, OS_NAMES[os]),
        chip(t('engine.act.tool.local.devices.thisOne'), { cls: 'c' }),
        h('span', { class: 'grow' }),
        h('span', { class: 'tt-ctx' }, here ? t('engine.act.tool.local.devices.seenNow') : t('engine.act.tool.local.devices.notRunning')),
      ),
      h('dl', { class: 'tt-kv' }, ...kv),
      here ? '' : h('p', { class: 'tt-note' }, icon(document, 'info'), t('engine.act.tool.local.devices.notRunningText')),
      h('div', { class: 'tt-acts' }, here ? '' : tryB, h('span', { class: 'grow' }), unpairBtn()),
    );
  };
  function askUnpair(): void {
    if (asking) return;
    asking = true;
    const cancel = btn(t('engine.act.tool.term.cancel'), { cls: 'sm ghost' });
    cancel.dataset.k = 'unpair-cancel';
    const go = btn(t('engine.act.tool.local.devices.unpairGo'), { cls: 'sm danger' });
    go.dataset.k = 'unpair-go';
    const ask = h(
      'div',
      { class: 'tt-confirm', role: 'alertdialog', 'aria-labelledby': 'tt-unp-h', 'aria-describedby': 'tt-unp-p' },
      h('div', { class: 'hd', id: 'tt-unp-h' }, icon(document, 'alert'), t('engine.act.tool.local.devices.unpairQ')),
      h('p', { id: 'tt-unp-p' }, t('engine.act.tool.local.devices.unpairText')),
      h('div', { class: 'tt-acts' }, h('span', { class: 'grow' }), cancel, go),
    );
    const done = (): void => {
      asking = false;
      ask.remove();
      list.querySelector<HTMLElement>('[data-k=unpair]')?.focus();
    };
    cancel.addEventListener('click', done);
    ask.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        done();
      }
    });
    go.addEventListener('click', () => {
      go.setAttribute('aria-disabled', 'true');
      void (async () => {
        await d.helper?.companion.unpair();
        notePaired(false);
        asking = false;
        ask.remove();
        await load(false);
        say(t('engine.act.tool.local.devices.unpaired'));
        list.querySelector<HTMLElement>('[data-k=add]')?.focus();
      })();
    });
    list.prepend(ask);
    cancel.focus();
  }
  const draw = (): void => {
    const r = reading;
    if (!d.helper) {
      list.replaceChildren(h('div', { class: 'tt-lpanel' }, h('p', {}, t('engine.act.tool.local.devices.cannot'))));
      return;
    }
    if (!r) {
      list.replaceChildren(h('p', { class: 'tt-ctx' }, spinner(), ' ', t('engine.act.tool.local.reading')));
      return;
    }
    const st = r.status.state;
    if (st === 'paired' || (st === 'absent' && wasPaired())) {
      list.replaceChildren(row(r));
      return;
    }
    if (adding) {
      const helper = d.helper;
      list.replaceChildren(
        setupCard({
          t,
          helper,
          program: null,
          downloads: d.downloads,
          start: st === 'unpaired' || st === 'outdated' || st === 'refused' || st === 'rekeyed' ? 1 : 0,
          ...(st === 'rekeyed' ? { rekeyed: true } : {}),
          say,
          warn: () => undefined,
          onPaired: () => {
            adding = false;
            void load(false).then(() => {
              say(t('engine.act.tool.local.setup.okbar'));
              list.querySelector<HTMLElement>('[data-k=device]')?.setAttribute('tabindex', '-1');
              list.querySelector<HTMLElement>('[data-k=device]')?.focus();
            });
          },
        }),
      );
      return;
    }
    const add = btn(t('engine.act.tool.local.devices.add'), { cls: 'sm', ico: 'laptop' });
    add.dataset.k = 'add';
    add.addEventListener('click', () => {
      adding = true;
      draw();
      list.querySelector<HTMLElement>('h4')?.setAttribute('tabindex', '-1');
      list.querySelector<HTMLElement>('h4')?.focus();
    });
    if (st === 'rekeyed') notePaired(false);
    list.replaceChildren(
      h(
        'div',
        { class: 'tt-lpanel', 'data-k': 'none' },
        // the Helper's key changed since this browser paired: pair again (phase 6 review 2, D1)
        st === 'rekeyed' ? h('p', { 'data-k': 'rekeyed' }, t('engine.act.tool.local.setup.rekeyed')) : '',
        h('p', {}, t('engine.act.tool.local.devices.none')),
      ),
      h('div', { class: 'tt-acts' }, add),
    );
  };
  async function load(ask: boolean): Promise<void> {
    if (!d.helper) return;
    reading = await d.helper.refresh(ask ? { ask: true } : {}).catch(() => reading);
    if (!gone) draw();
  }

  /* where each course's Blender tasks run (M5 A), as Settings › Accounts › AWS lists AWS's */
  const placesBox = (): HTMLElement | string => {
    const links = d.links;
    if (!links) return '';
    const tool = 'blender@1';
    const all = links.places();
    const ids = Object.keys(all).filter(s => all[s]?.[tool] === 'computer' || all[s]?.[tool] === 'server');
    const sec = h(
      'section',
      { class: 'tt-block', 'aria-labelledby': 'tt-dpl-h' },
      h('h3', { id: 'tt-dpl-h' }, t('engine.act.tool.local.devices.placesTitle', { program: toolName(tool) })),
    );
    if (!ids.length) {
      sec.append(h('p', { class: 'tt-ctx' }, t('engine.act.tool.local.devices.placesNone', { program: toolName(tool) })));
      return sec;
    }
    for (const s of ids) {
      const sel = h('select', { class: 'tt-select', id: `tt-dpl-${s}` });
      for (const [v, k] of [
        ['computer', 'engine.act.tool.local.where.computer'],
        ['server', 'engine.act.tool.local.where.server'],
      ] as const) {
        const o = h('option', { value: v }, t(k));
        o.selected = all[s]?.[tool] === v;
        sel.append(o);
      }
      sel.addEventListener('change', () => {
        links.setPlace(s, tool, sel.value as ToolPlace);
        say(t('engine.act.tool.set.saved'));
      });
      sec.append(h('div', { class: 'tt-placerow' }, h('label', { for: `tt-dpl-${s}` }, d.subjectName(s)), sel));
    }
    return sec;
  };

  root.append(
    h('p', { class: 'tt-ctx' }, t('engine.act.tool.local.devices.lead')),
    list,
    h(
      'details',
      { class: 'tt-fold' },
      h('summary', {}, icon(document, 'chev', 'chev'), t('engine.act.tool.local.devices.how')),
      h('p', {}, t('engine.act.tool.local.devices.howText')),
    ),
    placesBox(),
    status,
  );
  draw();
  void load(false);
  return () => {
    gone = true;
    drop();
  };
}

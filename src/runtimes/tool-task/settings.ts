/* Settings › Accounts (#/me/tools, docs/UI_MAP.md; the owner's pick 2 C and its own Accounts item): the learner's own accounts,
   used only to check tool tasks. Its section "Linked tools": the list of the four tools (AWS, Databricks, Microsoft Fabric, Palantir Foundry), each with whether
   it is linked; a tool's page: what is kept (the key shown only by its ends), its host, folder or tenant, when it expires (when
   the token says), when it was last used and by how many tasks, then Test again · Replace · Unlink (asked first). AWS also has
   LocalStack's endpoint on this device and the choice of each course (LocalStack or my AWS, pick 3 B). The keys stay on this
   device, encrypted (DeviceSecrets), for this account only, and leave it when the learner logs out; the page never shows one.
   A device store that fails (a private window, IndexedDB blocked, a full disk) shows what to do and a Try again (review T18).
   Mounted by the frame's page (src/composition/shell/tools-page.ts) from build/tools.js. */
import type { ToolLinkInfo, ToolLinks, ToolPlace } from '../../ports/tool.ts';
import { h } from '../dom.ts';
import { icon } from './icons.ts';
import { btn, chip, field, info, LINKABLE, lockLine, spinner, tile, toolName, tooltips, type T } from './kit.ts';
import { linkError, linkForm, howTo, localstackHelp, thrownError } from './link.ts';

export interface ToolSettingsDeps {
  readonly t: T;
  readonly links: ToolLinks;
  /** one tool's page, or the list (null) */
  readonly tool: string | null;
  /** to another address of the app (#/me/tools/<tool>) */
  readonly go: (hash: string) => void;
  /** a date and time in the learner's format */
  readonly when: (ms: number) => string;
  /** a subject's name (the courses' choices), or its id */
  readonly subjectName: (id: string) => string;
}

/** draws the page into box; → a function that removes what it added beyond box (its tooltip) */
export function mountToolSettings(box: HTMLElement, d: ToolSettingsDeps): () => void {
  const { t, links } = d;
  const root = h('div', { class: 'tt-set' });
  box.replaceChildren(root);
  const drop = tooltips(root);
  const status = h('p', { class: 'tt-sr', role: 'status', 'aria-live': 'polite' });
  const say = (text: string): void => {
    status.textContent = text;
  };
  /** the store of keys failed: what to do, and Try again */
  const broken = (thrown: unknown, again: () => void): void => {
    const retry = btn(t('engine.act.tool.set.retry'), { cls: 'sm', ico: 'refresh', on: again });
    root.replaceChildren(
      h('div', { class: 'tt-err', role: 'alert' }, h('p', {}, linkError(t, thrownError(thrown))), h('div', { class: 'tt-acts' }, retry)),
      status,
      ...[...root.querySelectorAll('.tt-tip')],
    );
    retry.focus();
  };
  const run = (f: () => Promise<void>): void => {
    f().catch((thrown: unknown) => {
      broken(thrown, () => {
        run(f);
      });
    });
  };

  const list = async (): Promise<void> => {
    const linked = new Map((await links.list()).map(l => [l.tool, l] as const));
    const rows = LINKABLE.map(tool => {
      const l = linked.get(tool);
      const sub =
        tool === 'aws@1'
          ? [
              t('engine.act.tool.set.awsLocal', { url: links.localstack() }),
              l ? t('engine.act.tool.set.linkedAs', { label: l.label }) : null,
            ]
              .filter(Boolean)
              .join(' · ')
          : l
            ? t('engine.act.tool.set.linkedAs', { label: l.label }) +
              (l.expiresAt ? ' · ' + t('engine.act.tool.set.expires', { when: d.when(l.expiresAt) }) : '')
            : t('engine.act.tool.set.notLinked');
      const row = h(
        'a',
        { class: 'tt-row', href: `#/me/tools/${encodeURIComponent(tool)}` },
        tile(tool),
        h('span', { class: 'nm' }, h('b', {}, toolName(tool)), h('small', {}, sub)),
        l ? chip(t('engine.act.tool.set.linked'), { cls: 'ok', ico: 'check' }) : null,
        icon(document, 'chev'),
      );
      return h('li', {}, row);
    });
    root.replaceChildren(
      h('h2', { class: 'tt-sech', id: 'tt-set-linked' }, t('engine.act.tool.set.title')),
      h('p', { class: 'tt-ctx' }, t('engine.act.tool.set.intro'), ' ', info(t('engine.act.tool.link.keptTip'))),
      h('ul', { class: 'tt-tl', 'aria-labelledby': 'tt-set-linked' }, ...rows),
      h('p', { class: 'tt-note' }, icon(document, 'lock'), t('engine.act.tool.set.perDevice'), ' ', t('engine.act.tool.set.logoutWipe')),
      status,
      ...[...root.querySelectorAll('.tt-tip')],
    );
  };

  const page = async (tool: string): Promise<void> => {
    const l = (await links.list()).find(x => x.tool === tool) ?? null;
    const body = h('div', { class: 'tt-setbody' });
    const head = h('div', { class: 'tt-head' }, tile(tool), h('div', { class: 'grow' }, h('h2', { tabindex: '-1' }, toolName(tool))));
    if (l) body.append(linked(tool, l));
    else body.append(h('div', { class: 'tt-fields' }, howTo(t, tool)), form(tool, null));
    if (tool === 'aws@1') body.append(localstackBox(), placesBox());
    root.replaceChildren(head, body, status, ...[...root.querySelectorAll('.tt-tip')]);
    root.querySelector<HTMLElement>('h2')?.focus();
  };

  const form = (tool: string, cancel: (() => void) | null): HTMLElement =>
    linkForm({
      t,
      links,
      tool,
      onLinked: () => {
        say(t('engine.act.tool.set.nowLinked', { tool: toolName(tool) }));
        run(() => page(tool));
      },
      ...(cancel ? { onCancel: cancel } : {}),
    });

  const linked = (tool: string, l: ToolLinkInfo): HTMLElement => {
    const box2 = h('div', { class: 'tt-fields' });
    const dl = h('dl', { class: 'tt-dl' });
    const row = (k: string, v: string | Node): void => {
      dl.append(h('dt', {}, t(k)), h('dd', {}, v));
    };
    row(
      l.kind === 'aws-keys'
        ? 'engine.act.tool.set.keyId'
        : l.kind === 'entra-client'
          ? 'engine.act.tool.set.app'
          : 'engine.act.tool.set.token',
      h('span', { class: 'mono' }, l.label),
    );
    if (l.host) row('engine.act.tool.set.host', h('span', { class: 'mono' }, l.host));
    if (l.scope) row('engine.act.tool.set.scope', h('span', { class: 'mono' }, l.scope));
    if (l.tenant) row('engine.act.tool.set.tenant', h('span', { class: 'mono' }, l.tenant));
    row('engine.act.tool.set.expiresK', l.expiresAt ? d.when(l.expiresAt) : t('engine.act.tool.set.unknown'));
    row('engine.act.tool.set.lastUsed', l.lastUsedAt ? d.when(l.lastUsedAt) : t('engine.act.tool.set.never'));
    row('engine.act.tool.set.usedBy', t('engine.act.tool.set.tasks', { n: l.usedBy.length }));
    const err = h('p', { class: 'tt-err', role: 'alert' });
    const acts = h('div', { class: 'tt-acts' });
    const test = btn(t('engine.act.tool.set.testAgain'), { cls: 'sm', ico: 'refresh' });
    test.addEventListener('click', () => {
      test.disabled = true;
      test.replaceChildren(spinner(), t('engine.act.tool.link.testing'));
      err.textContent = '';
      void links.test(tool).then(r => {
        if (r.ok) {
          say(t('engine.act.tool.set.testOk'));
          run(() => page(tool));
        } else {
          test.disabled = false;
          test.replaceChildren(icon(document, 'refresh'), t('engine.act.tool.set.testAgain'));
          err.textContent = linkError(t, r.error);
        }
      });
    });
    const replace = btn(t('engine.act.tool.set.replace'), { cls: 'sm', ico: 'key' });
    replace.addEventListener('click', () => {
      const f = form(tool, () => {
        run(() => page(tool));
      });
      box2.replaceChildren(f);
      f.querySelector('input')?.focus();
    });
    const unlink = btn(t('engine.act.tool.set.unlink'), { cls: 'sm ghost', ico: 'unlink' });
    unlink.addEventListener('click', () => {
      // asked first, in place: what unlinking does, and what it does not (the token itself stays valid at the vendor)
      const keep = btn(t('engine.act.tool.set.keep'), { cls: 'sm ghost' });
      const remove = btn(t('engine.act.tool.set.remove'), { cls: 'sm danger', ico: 'trash' });
      const ask = h(
        'div',
        { class: 'tt-confirm', role: 'alertdialog', 'aria-labelledby': 'tt-unlink-q', 'aria-describedby': 'tt-unlink-d' },
        h('div', { class: 'hd', id: 'tt-unlink-q' }, icon(document, 'unlink'), t('engine.act.tool.set.unlinkQ')),
        h('p', { id: 'tt-unlink-d' }, t('engine.act.tool.set.unlinkWhat', { tool: toolName(tool) })),
        h('div', { class: 'tt-acts' }, h('span', { class: 'grow' }), keep, remove),
      );
      keep.addEventListener('click', () => {
        ask.replaceWith(acts);
        unlink.focus();
      });
      remove.addEventListener('click', () => {
        links.unlink(tool).then(
          () => {
            say(t('engine.act.tool.set.unlinked', { tool: toolName(tool) }));
            run(() => page(tool));
          },
          (thrown: unknown) => {
            broken(thrown, () => {
              run(() => page(tool));
            });
          },
        );
      });
      acts.replaceWith(ask);
      keep.focus();
    });
    acts.append(test, replace, h('span', { class: 'grow' }), unlink);
    box2.append(
      h('div', { class: 'tt-okline' }, chip(t('engine.act.tool.set.linked'), { cls: 'ok', ico: 'check' })),
      dl,
      lockLine(t),
      err,
      acts,
    );
    return box2;
  };

  const localstackBox = (): HTMLElement => {
    const f = field(t, { id: 'tt-ls', label: t('engine.act.tool.set.lsLabel'), placeholder: 'http://localhost:4566' });
    f.input.value = links.localstack();
    const err = h('p', { class: 'tt-err', role: 'alert' });
    const save = btn(t('engine.act.tool.set.save'), { cls: 'sm' });
    save.addEventListener('click', () => {
      links.setLocalstack(f.input.value).then(
        okk => {
          err.textContent = okk ? '' : t('engine.act.tool.set.lsBad');
          if (okk) {
            f.input.value = links.localstack();
            say(t('engine.act.tool.set.saved'));
          }
        },
        (thrown: unknown) => {
          err.textContent = linkError(t, thrownError(thrown));
        },
      );
    });
    return h(
      'section',
      { class: 'tt-block', 'aria-labelledby': 'tt-ls-h' },
      h('h3', { id: 'tt-ls-h' }, t('engine.act.tool.set.lsTitle')),
      h('p', { class: 'tt-ctx' }, t('engine.act.tool.set.lsIntro'), ' ', info(t('engine.act.tool.set.lsTip'))),
      f.el,
      err,
      h('div', { class: 'tt-acts' }, h('span', { class: 'grow' }), save),
      localstackHelp(t, box.ownerDocument.location.origin),
    );
  };

  const placesBox = (): HTMLElement => {
    const all = links.places();
    const ids = Object.keys(all).filter(s => all[s]?.['aws@1']);
    const sec = h(
      'section',
      { class: 'tt-block', 'aria-labelledby': 'tt-pl-h' },
      h('h3', { id: 'tt-pl-h' }, t('engine.act.tool.set.placesTitle')),
    );
    if (!ids.length) {
      sec.append(h('p', { class: 'tt-ctx' }, t('engine.act.tool.set.placesNone')));
      return sec;
    }
    for (const s of ids) {
      const sel = h('select', { class: 'tt-select', id: `tt-pl-${s}` });
      for (const [v, k] of [
        ['emulator', 'engine.act.tool.place.emulator'],
        ['account', 'engine.act.tool.place.account'],
      ] as const) {
        const o = h('option', { value: v }, t(k, { tool: toolName('aws@1') }));
        o.selected = all[s]?.['aws@1'] === v;
        sel.append(o);
      }
      sel.addEventListener('change', () => {
        links.setPlace(s, 'aws@1', sel.value as ToolPlace);
        say(t('engine.act.tool.set.saved'));
      });
      sec.append(h('div', { class: 'tt-placerow' }, h('label', { for: `tt-pl-${s}` }, d.subjectName(s)), sel));
    }
    return sec;
  };

  const tool = d.tool;
  if (tool && (LINKABLE as readonly string[]).includes(tool)) run(() => page(tool));
  else run(list);
  return drop;
}

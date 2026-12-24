/* Linking a tool (docs/TOOL_TASKS.md §16, the owner's pick 2 C): the form of each tool's key — AWS: an access key of a read-only
   IAM user; Databricks: the workspace's address and a personal access token; Microsoft Fabric: a delegated Entra token, or an
   Entra app (tenant, client id, secret); Palantir Foundry: the stack's address, a token and the folder of the work — with the
   steps to get it. Used twice: inside a task the first time (two steps: get the key, then paste and test), and on Settings ›
   Accounts (test, replace, unlink). Nothing here keeps the key: ToolLinks.link tests it through our API and keeps it on the
   device, encrypted, only when the tool answers. The fields are never a <form>, and a password field only where the browser cannot draw a text field as dots (review T11, review 2 U9: the browser’s
   password manager would offer to save the key and sync it); Enter in a field tests, like the button. */
import { isErrorCode, NoemaError } from '../../kernel/errors.ts';
import type { ToolCredential } from '../../contracts/tool-task.ts';
import type { ToolLinkInfo, ToolLinks } from '../../ports/tool.ts';
import { h } from '../dom.ts';
import { icon } from './icons.ts';
import { btn, field, info, lockLine, spinner, toolName, type T } from './kit.ts';

/* i18n-ignore-start */ // addresses of the vendors' consoles (code, not text)
const CONSOLE: Readonly<Record<string, string>> = {
  'aws@1': 'https://console.aws.amazon.com/iam/home#/users',
  'fabric@1': 'https://app.fabric.microsoft.com/',
};
/* i18n-ignore-end */

/** the steps to get a tool's key (keys of i18n/engine) */
const HOW: Readonly<Record<string, readonly string[]>> = {
  'aws@1': ['engine.act.tool.how.aws1', 'engine.act.tool.how.aws2', 'engine.act.tool.how.aws3'],
  'databricks@1': ['engine.act.tool.how.dbx1', 'engine.act.tool.how.dbx2', 'engine.act.tool.how.dbx3'],
  'fabric@1': ['engine.act.tool.how.fab1', 'engine.act.tool.how.fab2', 'engine.act.tool.how.fab3'],
  'foundry@1': ['engine.act.tool.how.fdy1', 'engine.act.tool.how.fdy2', 'engine.act.tool.how.fdy3'],
};

/** a refusal of the key itself (wrong, revoked or expired: src/composition/tool-tasks-device.ts markKeyRefused), not of a
    permission the key lacks */
export const keyRefused = (e: NoemaError): boolean => e.code === 'tool.denied' && e.params.refused === 'key';

/** the words of a failed link or test */
export function linkError(t: T, e: NoemaError): string {
  const field = typeof e.params.field === 'string' ? e.params.field : '';
  if (e.code === 'input.invalid' && e.params.rule === 'tool.link')
    return t(
      field === 'id'
        ? 'engine.act.tool.link.badId'
        : field === 'host'
          ? 'engine.act.tool.hostRefused'
          : field === 'scope'
            ? 'engine.act.tool.link.badScope'
            : field === 'tenant'
              ? 'engine.act.tool.link.badApp'
              : 'engine.act.tool.link.empty',
    );
  if (e.code === 'input.invalid' && e.params.rule === 'tool.host') return t('engine.act.tool.hostRefused');
  if (keyRefused(e)) return t('engine.act.tool.keyRefused');
  if (e.code === 'tool.denied') return t('engine.act.tool.denied');
  if (e.code === 'tool.unreachable') return t('engine.act.tool.unreachableAccount');
  if (e.code === 'storage.quota') return t('engine.act.tool.storageFull');
  if (e.code === 'storage.unavailable' || e.code === 'storage.failed' || e.code === 'storage.corrupt')
    return t('engine.act.tool.storageOff');
  if (e.code === 'dependency.unavailable') return t('engine.act.tool.link.noServer');
  if (e.code === 'auth.not_signed_in') return t('engine.act.tool.link.signIn');
  return t('engine.act.tool.cannotCheck');
}

/** the names of the DOMExceptions a device store (IndexedDB, WebCrypto) throws when it cannot be used here */
const STORE_REFUSALS: ReadonlySet<string> = new Set([
  'InvalidStateError',
  'SecurityError',
  'UnknownError',
  'NotFoundError',
  'NotAllowedError',
  'NotSupportedError',
  'TransactionInactiveError',
  'ReadOnlyError',
  'VersionError',
  'DataError',
  'DataCloneError',
  'OperationError',
  'InvalidAccessError',
]);

/** a thrown failure as a NoemaError the words above know (review 2 U13): a NoemaError (or its shape) as it is; a store's own
    refusal (a DOMException by its name) as storage.quota / storage.unavailable; anything else is a bug: internal.unexpected,
    shown with the generic words and logged (`warn`), never dressed up as "this browser does not keep keys" */
export function thrownError(
  thrown: unknown,
  warn: (...a: unknown[]) => void = (...a) => {
    console.warn(...a);
  },
): NoemaError {
  if (thrown instanceof NoemaError) return thrown;
  const o = thrown !== null && typeof thrown === 'object' ? (thrown as { code?: unknown; params?: unknown; name?: unknown }) : null;
  if (o && typeof o.code === 'string' && isErrorCode(o.code) && o.params && typeof o.params === 'object') return NoemaError.from(thrown);
  const name = typeof o?.name === 'string' ? o.name : '';
  if (name === 'QuotaExceededError') return new NoemaError('storage.quota', 'the device has no room left', { cause: thrown });
  if (STORE_REFUSALS.has(name)) return new NoemaError('storage.unavailable', 'the device’s store cannot be used here', { cause: thrown });
  warn('[tool-task] unexpected', thrown); // i18n-ignore (a console line)
  return NoemaError.from(thrown, 'internal.unexpected');
}

/* i18n-ignore-start */ // a command the learner runs, the same in every language
/** the command that starts LocalStack so that this site may reach it (LocalStack checks the Origin of every call: review T5) */
export const localstackCommand = (origin: string): string =>
  `docker run --rm -p 4566:4566 -e LOCALSTACK_AUTH_TOKEN=<your-token> -e EXTRA_CORS_ALLOWED_ORIGINS=${origin} localstack/localstack`;
/* i18n-ignore-end */

/** "How to start LocalStack for Noema": the command with this site's origin filled in, a Copy button, and the browser's prompt */
export function localstackHelp(t: T, origin: string, open = false): HTMLElement {
  const cmd = localstackCommand(origin);
  const copy = btn(t('engine.act.tool.ls.copy'), { cls: 'ghost sm', ico: 'copy' });
  const said = h('span', { class: 'tt-sr', role: 'status' });
  copy.addEventListener('click', () => {
    const clip = (globalThis as { navigator?: Navigator }).navigator?.clipboard;
    void (clip ? clip.writeText(cmd) : Promise.reject(new Error('no clipboard'))).then(
      () => {
        said.textContent = t('engine.act.tool.ls.copied');
      },
      () => {
        said.textContent = '';
      },
    );
  });
  const d = h(
    'details',
    { class: 'tt-fold tt-lshelp' },
    h('summary', {}, icon(document, 'chev', 'chev'), t('engine.act.tool.ls.how')),
    h('p', {}, t('engine.act.tool.ls.run')),
    h('pre', { class: 'tt-cmd' }, h('code', {}, cmd)),
    h('div', { class: 'tt-acts' }, copy, said),
    h('p', { class: 'tt-ctx' }, t('engine.act.tool.ls.origin', { origin })),
    h('p', { class: 'tt-ctx' }, t('engine.act.tool.ls.token')),
    h('p', { class: 'tt-ctx' }, t('engine.act.tool.ls.prompt')),
  );
  d.open = open;
  return d;
}

/** the steps to get the key, as a list (and the console's address where it is one for everyone) */
export function howTo(t: T, tool: string): HTMLElement {
  return h('ol', { class: 'tt-how' }, ...(HOW[tool] ?? []).map(k => h('li', {}, t(k))));
}
export function consoleLink(t: T, tool: string): HTMLElement | null {
  const url = CONSOLE[tool];
  if (!url) return null;
  return h(
    'a',
    { class: 'tt-btn sm', href: url, target: '_blank', rel: 'noopener noreferrer', 'data-tip': t('engine.act.tool.link.opensTab') },
    icon(document, 'ext'),
    t('engine.act.tool.link.open', { tool: toolName(tool) }),
  );
}

let uid = 0;

export interface LinkFormOptions {
  readonly t: T;
  readonly links: ToolLinks;
  readonly tool: string;
  /** the short "kept on this device" line (inside a task) */
  readonly short?: boolean;
  readonly onLinked: (info: ToolLinkInfo) => void;
  readonly onCancel?: () => void;
}

/** has the learner typed anything into these fields (Esc then asks before the key is thrown away)? */
export const typedIn = (root: ParentNode): boolean => [...root.querySelectorAll<HTMLInputElement>('.tt-form input')].some(i => !!i.value);

/** the form of one tool's key: its fields, the line about where it is kept, Test and link (and Cancel) */
export function linkForm(o: LinkFormOptions): HTMLElement {
  const { t, tool } = o;
  const id = `tt-l${String(++uid)}`;
  const box = h('div', { class: 'tt-form', role: 'group', 'aria-label': t('engine.act.tool.link.title', { tool: toolName(tool) }) });
  const fields = h('div', { class: 'tt-fields' });
  const err = h('p', { class: 'tt-err', role: 'alert' });
  const go = btn(t('engine.act.tool.link.test'), { cls: 'pri', ico: 'link' });
  let read: () => { credential: ToolCredential; host?: string; scope?: string } | null = () => null;
  const host = (label: string, placeholder: string) => field(t, { id: id + '-h', label, placeholder });
  if (tool === 'aws@1') {
    const kid = field(t, { id: id + '-i', label: t('engine.act.tool.link.awsId'), placeholder: 'AKIA…' });
    const sec = field(t, { id: id + '-s', label: t('engine.act.tool.link.awsSecret'), secret: true });
    fields.append(kid.el, sec.el, h('p', { class: 'tt-note' }, icon(document, 'info'), t('engine.act.tool.link.awsAdvice')));
    read = () => ({ credential: { kind: 'aws-keys', id: kid.input.value.trim(), secret: sec.input.value.trim() } });
  } else if (tool === 'databricks@1') {
    const hs = host(t('engine.act.tool.link.dbxHost'), 'https://adb-1234….azuredatabricks.net');
    const tok = field(t, { id: id + '-s', label: t('engine.act.tool.link.dbxToken'), placeholder: 'dapi…', secret: true });
    fields.append(hs.el, tok.el);
    read = () => ({ credential: { kind: 'token', secret: tok.input.value.trim() }, host: hostText(hs.input.value) });
  } else if (tool === 'fabric@1') {
    // an Entra app (it keeps working) first, or a delegated token (it lasts about an hour): a radio pair, each with its fields
    const mode = h('div', { class: 'tt-seg', role: 'radiogroup', 'aria-label': t('engine.act.tool.link.fabMode') });
    const tok = field(t, {
      id: id + '-s',
      label: t('engine.act.tool.link.fabToken'),
      placeholder: 'eyJ…',
      secret: true,
      hint: t('engine.act.tool.link.fabTokenHour'),
    });
    const ten = field(t, { id: id + '-t', label: t('engine.act.tool.link.fabTenant'), placeholder: 'contoso.onmicrosoft.com' });
    const cid = field(t, { id: id + '-c', label: t('engine.act.tool.link.fabClient') });
    const csec = field(t, { id: id + '-cs', label: t('engine.act.tool.link.fabSecret'), secret: true });
    const app = h('div', { class: 'tt-fields' }, h('p', { class: 'tt-ctx' }, t('engine.act.tool.link.fabAppWhy')), ten.el, cid.el, csec.el);
    let isApp = true;
    const pick = (a: boolean): void => {
      isApp = a;
      for (const [i, b] of [...mode.querySelectorAll('button')].entries()) {
        b.classList.toggle('on', (i === 0) === a);
        b.setAttribute('aria-checked', String((i === 0) === a));
        b.tabIndex = (i === 0) === a ? 0 : -1;
      }
      tok.el.hidden = a;
      app.hidden = !a;
    };
    for (const [i, k] of ['engine.act.tool.link.fabUseApp', 'engine.act.tool.link.fabUseToken'].entries()) {
      const b = h('button', { type: 'button', role: 'radio' }, t(k));
      b.addEventListener('click', () => {
        pick(i === 0);
      });
      b.addEventListener('keydown', e => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          pick(!isApp);
          mode.querySelectorAll('button')[isApp ? 0 : 1]?.focus();
        }
      });
      mode.append(b);
    }
    fields.append(mode, app, tok.el);
    pick(true);
    read = () =>
      isApp
        ? {
            credential: {
              kind: 'entra-client',
              id: cid.input.value.trim(),
              secret: csec.input.value.trim(),
              tenant: ten.input.value.trim().toLowerCase(),
            },
          }
        : { credential: { kind: 'token', secret: tok.input.value.trim() } };
  } else if (tool === 'foundry@1') {
    const hs = host(t('engine.act.tool.link.fdyHost'), 'https://yourstack.palantirfoundry.com');
    const tok = field(t, { id: id + '-s', label: t('engine.act.tool.link.fdyToken'), placeholder: 'eyJ…', secret: true });
    const sc = field(t, { id: id + '-f', label: t('engine.act.tool.link.fdyScope'), placeholder: 'ri.compass.main.folder.…' });
    fields.append(hs.el, tok.el, sc.el);
    read = () => {
      const scope = sc.input.value.trim();
      return { credential: { kind: 'token', secret: tok.input.value.trim() }, host: hostText(hs.input.value), ...(scope ? { scope } : {}) };
    };
  }
  const acts = h('div', { class: 'tt-acts' }, h('span', { class: 'grow' }));
  if (o.onCancel) acts.append(btn(t('engine.act.tool.link.cancel'), { cls: 'ghost', on: o.onCancel }));
  acts.append(go);
  box.append(fields, lockLine(t, o.short), err, acts);
  let busy = false;
  const idle = (): void => {
    busy = false;
    go.removeAttribute('aria-disabled');
    go.replaceChildren(icon(document, 'link'), t('engine.act.tool.link.test'));
  };
  const submit = (): void => {
    if (busy) return;
    const input = read();
    if (!input) return;
    err.textContent = '';
    busy = true;
    // aria-disabled, not disabled: the button keeps the focus while the test runs
    go.setAttribute('aria-disabled', 'true');
    go.replaceChildren(spinner(), t('engine.act.tool.link.testing'));
    o.links.link(tool, input).then(
      r => {
        idle();
        if (r.ok) {
          // the key leaves the page's fields at once: only the device's store holds it now
          for (const i of box.querySelectorAll('input')) i.value = '';
          o.onLinked(r.value);
        } else err.textContent = linkError(t, r.error);
      },
      (thrown: unknown) => {
        // a store that failed (a private window, a full disk): the spinner stops and the learner is told what to do (T18)
        idle();
        err.textContent = linkError(t, thrownError(thrown));
      },
    );
  };
  go.addEventListener('click', submit);
  box.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
      e.preventDefault();
      submit();
    }
  });
  return box;
}

/** what a learner pasted into an address field, as the host the check needs */
function hostText(v: string): string {
  return v
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/\.$/, '');
}

/** the first time with a tool, inside the task: 1 get the key, 2 paste and test (the owner's pick 2 C) */
export function linkHelper(o: LinkFormOptions & { readonly settingsWhere: string; readonly start?: 1 | 2 }): HTMLElement {
  const { t, tool } = o;
  const root = h('section', { class: 'tt-linkhelp', 'aria-label': t('engine.act.tool.link.title', { tool: toolName(tool) }) });
  const head = h(
    'div',
    { class: 'tt-blocked' },
    icon(document, 'key'),
    h(
      'div',
      { class: 'grow' },
      h('b', {}, t('engine.act.tool.link.title', { tool: toolName(tool) })),
      h('div', { class: 'tt-ctx' }, t('engine.act.tool.link.once'), ' ', info(o.settingsWhere)),
    ),
  );
  const steps = h('div', { class: 'tt-seg', role: 'group', 'aria-label': t('engine.act.tool.link.steps') });
  const body = h('div', { class: 'tt-linkbody' });
  const s1 = h('button', { type: 'button' }, t('engine.act.tool.link.step1'));
  const s2 = h('button', { type: 'button' }, t('engine.act.tool.link.step2'));
  steps.append(s1, s2);
  const show = (n: 1 | 2): void => {
    s1.classList.toggle('on', n === 1);
    s2.classList.toggle('on', n === 2);
    if (n === 1) {
      s1.setAttribute('aria-current', 'step');
      s2.removeAttribute('aria-current');
    } else {
      s2.setAttribute('aria-current', 'step');
      s1.removeAttribute('aria-current');
    }
    if (n === 1) {
      const next = btn(t('engine.act.tool.link.haveIt'), { cls: 'pri sm' });
      next.append(icon(document, 'next'));
      next.addEventListener('click', () => {
        show(2);
        body.querySelector<HTMLInputElement>('input')?.focus();
      });
      body.replaceChildren(howTo(t, tool), h('div', { class: 'tt-acts' }, consoleLink(t, tool), h('span', { class: 'grow' }), next));
    } else body.replaceChildren(linkForm({ ...o, short: true }));
  };
  s1.addEventListener('click', () => {
    show(1);
  });
  s2.addEventListener('click', () => {
    show(2);
  });
  show(o.start ?? 1);
  root.append(head, steps, body);
  return root;
}

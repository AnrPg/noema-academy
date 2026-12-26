/* The Noema Helper on the learner's computer, as tool-task@1's screens show it (docs/adr/083, 084; the owner's picks among the
   phase 6 mockups, 2026-12-26, and O1: the Companion is called "Noema Helper" in the app's words, its code keeps "companion"):
     M1 A  three steps inside the task, the same in Settings › Devices › Add this computer: 1 download the Noema Helper for this
           system (detected; "Other systems" beside it), 2 open it and press Connect (the browser asks to allow this site to
           reach it), 3 type the 6-digit code it shows. A wrong code says how many tries are left; a code that expired, or no
           tries left, goes back to Connect.
   What the page knows of the Helper comes from the Companion port (src/ports/companion.ts) through the device's tools
   (src/composition/tool-tasks-device.ts LocalTools): its status, read at most every 10 s, and the programs it found. The
   Helper is never asked before the learner's click while the browser would ask first (status `unasked`). This device notes
   that it was paired (localStorage, no secret: the token stays in DeviceSecrets), so a Helper that stopped answering later is
   told apart from one never installed. Every word comes through the host's t() (engine.act.tool.local.*, err.companion.*). */
import type { NoemaError } from '../../kernel/errors.ts';
import type { AsyncResult } from '../../kernel/result.ts';
import type { LocalOs, LocalProgram } from '../../contracts/companion.ts';
import type { Companion, CompanionStatus } from '../../ports/companion.ts';
import { h } from '../dom.ts';
import { icon } from './icons.ts';
import { btn, spinner, type T } from './kit.ts';

/** what the device last read of the Helper (src/composition/tool-tasks-device.ts LocalState) */
export interface HelperReading {
  readonly status: CompanionStatus;
  readonly programs: readonly LocalProgram[];
  readonly at: number;
}
/** the Helper on this computer, as the device's tools give it (src/composition/tool-tasks-device.ts LocalTools) */
export interface LocalHelper {
  readonly companion: Companion;
  state(): HelperReading | null;
  refresh(opts?: { readonly ask?: boolean }): Promise<HelperReading>;
  /** a task's starting files into its folder on the computer (src/composition/tool-tasks-device.ts LocalTools.startFiles) */
  startFiles?(req: {
    readonly grant: string;
    readonly folder: string;
    readonly blobs: Readonly<Record<string, { readonly sha256: string; readonly bytes: number }>>;
  }): AsyncResult<{
    readonly placed: readonly string[];
    readonly kept: readonly string[];
    readonly refused: readonly { readonly path: string; readonly code: string }[];
  }>;
}
/** where the Helper's installers are (config.js NOEMA_CONFIG.tools.helper; the composition's default otherwise) */
export interface HelperDownloads {
  /** the installer for a system */
  url(os: LocalOs): string;
  /** every system's installers */
  readonly all: string;
}

/* i18n-ignore-start */ // the systems' and browsers' own names, and a storage key
export const OS_NAMES: Readonly<Record<LocalOs, string>> = { mac: 'macOS', windows: 'Windows', linux: 'Linux' };
const PAIRED_KEY = 'noema.helper.paired';
/** the link that starts the Helper (its deep link only brings it forward: it carries no data; docs/adr/083) */
export const HELPER_LINK = 'noema-companion://open';
/* i18n-ignore-end */

/** this computer's system, from the browser (the Helper's own answer is better, when there is one) */
export function detectOs(nav: Navigator | undefined = globalThis.navigator): LocalOs {
  const n = nav as (Navigator & { userAgentData?: { platform?: string } }) | undefined;
  const p = `${n?.userAgentData?.platform ?? ''} ${n?.platform ?? ''} ${n?.userAgent ?? ''}`;
  if (/mac|iphone|ipad/i.test(p)) return 'mac';
  if (/win/i.test(p)) return 'windows';
  return 'linux';
}

/** "Chrome · macOS": how the Helper's window names the browser that asks to pair (its own words, at most 64 characters) */
export function deviceLabel(nav: Navigator | undefined = globalThis.navigator): string {
  const ua = (nav as Navigator | undefined)?.userAgent ?? '';
  /* i18n-ignore-start */
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : 'Browser';
  /* i18n-ignore-end */
  return `${browser} · ${OS_NAMES[detectOs(nav)]}`.slice(0, 64);
}

/** was this browser paired with the Helper on this computer (a note, no secret) */
export function wasPaired(): boolean {
  try {
    return globalThis.localStorage.getItem(PAIRED_KEY) === '1';
  } catch {
    return false;
  }
}
export function notePaired(on: boolean): void {
  try {
    if (on) globalThis.localStorage.setItem(PAIRED_KEY, '1');
    else globalThis.localStorage.removeItem(PAIRED_KEY);
  } catch {
    // a page without storage: the screens only lose the hint "it was set up before"
    return;
  }
}

/** the learner's words of a refusal of the Helper (err.companion.*), or null when it is not the Helper's */
export function helperErrorWords(t: T, e: NoemaError): string | null {
  return e.code.startsWith('companion.') ? t('err.' + e.code, { left: Number(e.params.left ?? 0) }) : null;
}

export interface SetupDeps {
  readonly t: T;
  readonly helper: LocalHelper;
  /** the program's name ("Fusion", "Blender"), or null in Settings (any program) */
  readonly program: string | null;
  readonly downloads: HelperDownloads;
  /** the first step to show: 1 when the Helper is already there (an earlier pairing ended), else 0 */
  readonly start: 0 | 1;
  /** the Helper's key changed since this browser paired (phase 6 review 2, D1): the card says so first */
  readonly rekeyed?: boolean;
  readonly say: (words: string) => void;
  readonly warn: (code: string) => void;
  /** the pairing is made */
  readonly onPaired: () => void;
}

/** M1 A: the three steps. → the card (it draws itself again as the learner goes) */
export function setupCard(d: SetupDeps): HTMLElement {
  const { t } = d;
  const os = detectOs();
  const osName = OS_NAMES[os];
  let at: 0 | 1 | 2 = d.start;
  let err = '';
  let busy = false;
  let found = '';
  let pairingId: string | null = null;
  /** the Helper's key as its window shows it (review C4): the learner compares the two */
  let fingerprint = '';
  let code = '';
  const card = h('div', { class: 'tt-setup', 'data-k': 'setup' });

  const fail = (words: string, back?: 1): void => {
    err = words;
    if (back) {
      at = back;
      pairingId = null;
    }
    busy = false;
    draw();
    d.say(words);
  };
  const connect = async (): Promise<void> => {
    if (busy) return;
    busy = true;
    err = '';
    draw();
    // the learner's click: the browser may ask to allow this site to reach the Helper now
    const r = await d.helper.refresh({ ask: true }).catch(() => null);
    const st = r?.status.state ?? 'absent';
    if (st === 'blocked') {
      fail(t('engine.act.tool.local.setup.blocked'));
      return;
    }
    if (st === 'outdated') {
      fail(t('engine.act.tool.local.setup.tooOld'));
      return;
    }
    if (st === 'refused') {
      // a Helper answers, but its build does not serve this site: the browser's switch cannot help (review C9)
      fail(t('engine.act.tool.local.setup.refused'));
      return;
    }
    if (st === 'absent' || st === 'unasked') {
      fail(t('engine.act.tool.local.setup.noAnswer', { os }));
      return;
    }
    found = r?.status.version ?? '';
    if (st === 'paired') {
      busy = false;
      notePaired(true);
      d.onPaired();
      return;
    }
    const p = await d.helper.companion.pair({ deviceLabel: deviceLabel() });
    if (!p.ok) {
      d.warn(p.error.code);
      fail(helperErrorWords(t, p.error) ?? t('engine.act.tool.cannotCheck'));
      return;
    }
    pairingId = p.value.pairingId;
    fingerprint = p.value.fingerprint ?? '';
    at = 2;
    busy = false;
    code = '';
    draw();
    card.querySelector<HTMLInputElement>('input')?.focus();
    d.say(t('engine.act.tool.local.setup.codeText'));
  };
  const pair = async (): Promise<void> => {
    if (busy || !pairingId) return;
    const typed = code.replace(/\D/g, '');
    if (typed.length !== 6) {
      fail(t('engine.act.tool.local.setup.sixDigits'));
      card.querySelector<HTMLInputElement>('input')?.focus();
      return;
    }
    busy = true;
    err = '';
    draw();
    const r = await d.helper.companion.confirm(pairingId, typed);
    if (!r.ok) {
      d.warn(r.error.code);
      const e = r.error;
      const left = Number(e.params.left ?? 0);
      // no tries left, or the code expired: back to Connect for a new one
      const again = e.code === 'companion.pair_expired' || (e.code === 'companion.pair_code' && left <= 0);
      fail(helperErrorWords(t, e) ?? t('engine.act.tool.cannotCheck'), again ? 1 : undefined);
      card.querySelector<HTMLInputElement>('input')?.focus();
      return;
    }
    notePaired(true);
    busy = false;
    await d.helper.refresh().catch(() => null);
    d.say(t('engine.act.tool.local.setup.okbar'));
    d.onPaired();
  };

  const step = (i: 0 | 1 | 2, title: string, text: (string | Node)[], inner: (string | Node)[], okWords: string): HTMLElement => {
    const done = at > i,
      now = at === i;
    return h(
      'li',
      { class: done ? 'done' : now ? 'now' : 'later', ...(now ? { 'aria-current': 'step' } : {}) },
      h('span', { class: 'sn', 'aria-hidden': 'true' }, done ? icon(document, 'check') : String(i + 1)),
      h(
        'div',
        {},
        h('span', { class: 'tt' }, title),
        done ? h('span', { class: 'okl' }, okWords) : now ? h('span', { class: 'dd' }, ...text) : '',
        ...(now ? inner : []),
      ),
    );
  };
  const errBox = (): HTMLElement | string =>
    err ? h('div', { class: 'tt-lerr', role: 'alert' }, icon(document, 'alert'), h('span', {}, err)) : '';

  function draw(): void {
    const was = card.contains(document.activeElement)
      ? (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-k]')?.dataset.k
      : undefined;
    // 1 download
    const dl = h(
      'a',
      { class: 'tt-btn sm pri', href: d.downloads.url(os), target: '_blank', rel: 'noopener', 'data-k': 'download' },
      icon(document, 'dl'),
      t('engine.act.tool.local.setup.dlBtn', { os: osName }),
    );
    dl.addEventListener('click', () => {
      at = 1;
      err = '';
      draw();
    });
    const others = h(
      'a',
      { class: 'tt-lnk', href: d.downloads.all, target: '_blank', rel: 'noopener', 'data-k': 'other-systems' },
      t('engine.act.tool.local.setup.otherSystems'),
    );
    const have = h('button', { type: 'button', class: 'tt-lnk', 'data-k': 'have-it' }, t('engine.act.tool.local.setup.haveIt'));
    have.addEventListener('click', () => {
      at = 1;
      err = '';
      draw();
      card.querySelector<HTMLElement>('[data-k=connect]')?.focus();
    });
    // 2 open it, Connect
    const con = btn(t('engine.act.tool.local.setup.connect'), { cls: 'sm pri', ico: 'plug' });
    con.dataset.k = 'connect';
    if (busy && at === 1) {
      con.setAttribute('aria-disabled', 'true');
      con.replaceChildren(spinner(), t('engine.act.tool.local.setup.connect'));
    }
    con.addEventListener('click', () => void connect());
    // 3 the code
    const input = h('input', {
      class: 'tt-codein',
      inputmode: 'numeric',
      maxlength: '6',
      autocomplete: 'one-time-code',
      placeholder: '······',
      'aria-label': t('engine.act.tool.local.setup.codeLabel'),
      'data-k': 'code',
    });
    input.value = code;
    input.addEventListener('input', () => {
      code = input.value.replace(/\D/g, '').slice(0, 6);
      if (input.value !== code) input.value = code;
    });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void pair();
      }
    });
    const go = btn(t('engine.act.tool.local.setup.pair'), { cls: 'sm pri' });
    go.dataset.k = 'pair';
    if (busy && at === 2) {
      go.setAttribute('aria-disabled', 'true');
      go.replaceChildren(spinner(), t('engine.act.tool.local.setup.pair'));
    }
    go.addEventListener('click', () => void pair());
    card.replaceChildren(
      h(
        'h4',
        {},
        icon(document, 'laptop'),
        d.program ? t('engine.act.tool.local.setup.title', { program: d.program }) : t('engine.act.tool.local.devices.add'),
      ),
      d.rekeyed ? h('p', { class: 'tt-note', 'data-k': 'rekeyed' }, icon(document, 'alert'), t('engine.act.tool.local.setup.rekeyed')) : '',
      h('p', {}, t('engine.act.tool.local.setup.lead')),
      h(
        'ol',
        { class: 'tt-ssteps' },
        step(
          0,
          t('engine.act.tool.local.setup.dlTitle', { os: osName }),
          [
            d.program ? t('engine.act.tool.local.setup.dlText', { program: d.program }) : t('engine.act.tool.local.setup.dlTextAny'),
            ' ',
            others,
          ],
          [h('div', { class: 'tt-acts' }, dl, have)],
          t('engine.act.tool.local.setup.downloaded'),
        ),
        step(
          1,
          t('engine.act.tool.local.setup.openTitle'),
          [t('engine.act.tool.local.setup.openText', { os })],
          [h('div', { class: 'tt-acts' }, con), at === 1 ? errBox() : ''],
          found ? t('engine.act.tool.local.setup.found', { version: found }) : t('engine.act.tool.local.setup.foundAny'),
        ),
        step(
          2,
          t('engine.act.tool.local.setup.codeTitle'),
          [t('engine.act.tool.local.setup.codeText')],
          [
            fingerprint ? h('p', { class: 'tt-ctx', 'data-k': 'key' }, t('engine.act.tool.local.setup.keyText', { fingerprint })) : '',
            h('div', { class: 'tt-coderow' }, input, go),
            at === 2 ? errBox() : '',
          ],
          t('engine.act.tool.local.setup.paired'),
        ),
      ),
    );
    if (was) card.querySelector<HTMLElement>(`[data-k="${was}"]`)?.focus();
  }
  draw();
  return card;
}

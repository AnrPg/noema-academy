/* code@1 and the code workshop, server languages (docs/INTERACTIVE_CODE.md "The server runner: the screens", the owner's picks 1 A
   and 2 B of the server-runner mockups): the words and the small pieces both screens draw —
     · the cloud mark of a language that runs on our server, and the ⓘ that tells where a language runs and its limits (from the one
       table, RUN_LANGUAGES);
     · ONE status line at the top of the console: "Running on our server…" while it runs, then how it ended — Done (exit, run time;
       queued, compiled and ran with their times in the ⓘ), a compile error (its line, and "Go to line N"), the time or memory
       limit, the output cut, too many runs, no connection.
   The operation answers once, at the end, so the line says "Running on our server…" until then and gives every phase's time after.
   No state: each call draws anew. */
import { languageLimits, RUN_LANGUAGES, RUN_LIMITS, runLanguage } from '../../contracts/code-runner.ts';
import type { ServerRun } from './types.ts';

export type Words = (key: string, vars?: Record<string, string | number>) => string;
type Num = (n: number) => string;
const K = 'engine.act.code.srv.';

/* i18n-ignore-start (SVG paths) */
const PATHS: Readonly<Record<string, string>> = {
  cloud: 'M7 18a5 5 0 1 1 1.1-9.9A6 6 0 0 1 19 10a4 4 0 0 1-1 8z',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8h.01',
  check: 'M5 12l4 4 10-10',
  x: 'M7 7l10 10M17 7L7 17',
  alert: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  wifioff:
    'M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5-2.7M14.5 10.4A10 10 0 0 1 19 13M2 9.5a15 15 0 0 1 4.3-2.6M10.5 5.1A15 15 0 0 1 22 9.5M12 20h.01',
};
/* i18n-ignore-end */

/** a line icon (aria-hidden): cloud, info, check, x, alert, clock, wifioff */
export function srvIcon(name: string, cls = 'code-srvic'): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', cls);
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', PATHS[name] ?? '');
  s.append(p);
  return s;
}

/** a language's name as people write it (the table's), or its id */
export const langName = (id: string): string => runLanguage(id)?.name ?? id;

/** seconds, one decimal (two under a tenth: 0.04 s) */
const secs = (ms: number, num: Num): string => num(ms < 95 ? Math.round(ms / 10) / 100 : Math.round(ms / 100) / 10);

/** the ⓘ of the group "On our server", or of the picked language: where it runs and its limits (the defaults with no language) */
export function serverTip(t: Words, num: Num, lang?: string): string {
  const l = lang ? runLanguage(lang) : null;
  const lim = l ? languageLimits(l) : RUN_LIMITS;
  const v = { run: secs(lim.wallMs, num), compile: secs(lim.compileMs, num), mb: num(lim.memoryMb), kb: num(lim.outputKb) };
  return t(K + (lim.compileMs > 0 ? 'serverTip' : 'serverTipNoCompile'), v);
}
/** the ⓘ of the group "In your browser" */
export const browserTip = (t: Words): string => t(K + 'browserTip');

/** the browser languages' names, as a list in the learner's language ("Python, JavaScript, TypeScript and SQL") */
function browserList(): string {
  const names = RUN_LANGUAGES.filter(l => l.where === 'browser').map(l => l.name);
  try {
    const lang = typeof document !== 'undefined' ? document.documentElement.lang || undefined : undefined;
    return new Intl.ListFormat(lang, { type: 'conjunction' }).format(names);
  } catch {
    return names.join(', ');
  }
}

/** how a run on our server ended, in words: the line's text, a muted detail, the ⓘ's tip, its tone and icon, the line to go to */
export interface Verdict {
  readonly text: string;
  readonly detail: string;
  readonly tip: string;
  readonly tone: 'ok' | 'warn' | 'bad' | '';
  readonly icon: string;
  readonly line?: number;
  readonly file?: string;
}

export function serverVerdict(s: ServerRun, t: Words, num: Num): Verdict {
  const language = langName(s.language);
  const L = s.limits;
  if (s.blocked) {
    if (s.blocked === 'rate') {
      const ms = s.retryAfterMs ?? 60_000;
      return {
        text: ms < 10_000 ? t(K + 'rateBusy') : t(K + 'rate', { n: num(Math.max(1, Math.ceil(ms / 60_000))) }),
        detail: '',
        tip: t(K + 'rateTip'),
        tone: 'warn',
        icon: 'clock',
      };
    }
    const key = s.blocked === 'signin' ? 'signin' : s.blocked === 'unavailable' ? 'unavailable' : 'offline';
    return { text: t(K + key, { language }), detail: '', tip: t(K + 'offlineTip', { list: browserList() }), tone: '', icon: 'wifioff' };
  }
  const q = secs(s.queuedMs ?? 0, num),
    c = secs(s.compileMs ?? 0, num),
    r = secs(s.runMs ?? 0, num);
  const doneTip = L.compileMs > 0 ? t(K + 'doneTip', { q, c, r }) : t(K + 'doneTipNoCompile', { q, r });
  if (s.phase === 'compile' && s.timedOut)
    return {
      text: t(K + 'compileTime', { s: secs(L.compileMs, num) }),
      detail: '',
      tip: t(K + 'compileTimeTip', { s: secs(L.compileMs, num) }),
      tone: 'warn',
      icon: 'alert',
    };
  if (s.oom)
    return {
      text: t(K + 'memory', { mb: num(L.memoryMb) }),
      detail: t(K + 'memoryDetail'),
      tip: t(K + 'memoryTip', { language, mb: num(L.memoryMb) }),
      tone: 'warn',
      icon: 'alert',
    };
  if (s.timedOut)
    return {
      text: t(K + 'time', { s: secs(L.wallMs, num) }),
      detail: t(K + 'timeDetail'),
      tip:
        L.compileMs > 0
          ? t(K + 'timeTip', { run: secs(L.wallMs, num), compile: secs(L.compileMs, num) })
          : t(K + 'timeTipNoCompile', { run: secs(L.wallMs, num) }),
      tone: 'warn',
      icon: 'alert',
    };
  if (s.compile) {
    const line = s.compile.line;
    return {
      text: line ? t(K + 'compile', { line: num(line) }) : t(K + 'compileNoLine'),
      detail: t(K + 'nothingRan'),
      tip: line ? t(K + 'compileTip', { line: num(line) }) : t(K + 'compileTipNoLine'),
      tone: 'bad',
      icon: 'x',
      ...(line ? { line, ...(s.compile.file ? { file: s.compile.file } : {}) } : {}),
    };
  }
  if (s.exitCode === null || s.exitCode === undefined)
    return { text: t(K + 'killed', { signal: s.signal ?? 'SIGKILL' }), detail: '', tip: doneTip, tone: 'warn', icon: 'alert' };
  if (s.exitCode !== 0)
    return { text: t(K + 'exited', { code: s.exitCode }), detail: t(K + 'runDetail', { s: r }), tip: doneTip, tone: 'warn', icon: 'alert' };
  if (s.truncated)
    return {
      text: t(K + 'cut', { kb: num(L.outputKb) }),
      detail: t(K + 'doneDetail', { code: 0, s: r }),
      tip: t(K + 'cutTip', { kb: num(L.outputKb) }) + ' ' + doneTip,
      tone: 'warn',
      icon: 'alert',
    };
  return { text: t(K + 'done'), detail: t(K + 'doneDetail', { code: 0, s: r }), tip: doneTip, tone: 'ok', icon: 'check' };
}

/** an ⓘ that opens its text under it (a tooltip on hover too: title): a tap works on a phone */
export function infoButton(tip: string, cls = 'code-srvinfo'): { button: HTMLButtonElement; text: HTMLElement } {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.title = tip;
  b.setAttribute('aria-label', tip);
  b.setAttribute('aria-expanded', 'false');
  b.append(srvIcon('info'));
  const text = document.createElement('p');
  text.className = 'code-srvtip';
  text.textContent = tip;
  text.hidden = true;
  text.id = 'srvtip-' + Math.random().toString(36).slice(2, 9);
  b.setAttribute('aria-controls', text.id);
  b.addEventListener('click', () => {
    text.hidden = !text.hidden;
    b.setAttribute('aria-expanded', String(!text.hidden));
  });
  return { button: b, text };
}

/** the cloud mark beside a server language's name (its title: "Runs on our server") */
export function cloudMark(t: Words): HTMLElement {
  const s = document.createElement('span');
  s.className = 'code-cloud';
  s.title = t(K + 'onServer');
  s.append(srvIcon('cloud'));
  const sr = document.createElement('span');
  sr.className = 'code-sr';
  sr.textContent = t(K + 'onServer');
  s.append(sr);
  return s;
}

/** the console's status line: "Running on our server…" (busy), or how the run ended; goto: "Go to line N" was pressed */
export function serverLine(s: ServerRun | 'busy', o: { t: Words; num: Num; goto?: (line: number, file?: string) => void }): HTMLElement {
  const box = document.createElement('div');
  const line = document.createElement('div');
  box.append(line);
  if (s === 'busy') {
    box.className = 'code-srv busy';
    line.className = 'code-srvline';
    const spin = document.createElement('span');
    spin.className = 'code-spin';
    spin.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.className = 'code-srvtext';
    text.textContent = o.t(K + 'running');
    line.append(spin, text);
    return box;
  }
  const v = serverVerdict(s, o.t, o.num);
  box.className = 'code-srv' + (v.tone ? ' ' + v.tone : '');
  box.dataset.srv = s.blocked ?? (s.compile ? 'compile' : s.oom ? 'memory' : s.timedOut ? 'time' : s.truncated ? 'cut' : 'done');
  line.className = 'code-srvline';
  const text = document.createElement('span');
  text.className = 'code-srvtext';
  text.textContent = v.text;
  line.append(srvIcon(v.icon), text);
  if (v.detail) {
    const d = document.createElement('span');
    d.className = 'code-srvdetail';
    d.textContent = '· ' + v.detail;
    line.append(d);
  }
  const info = infoButton(v.tip);
  line.append(info.button);
  if (v.line && o.goto) {
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'code-srvgoto';
    go.textContent = o.t(K + 'goto', { line: o.num(v.line) });
    const at = v.line,
      file = v.file;
    go.addEventListener('click', () => {
      o.goto?.(at, file);
    });
    line.append(go);
  }
  box.append(info.text);
  return box;
}

/** the mark at the end of output cut at the limit */
export const cutMark = (s: ServerRun, t: Words, num: Num): string => t(K + 'cutMark', { kb: num(s.limits.outputKb) });

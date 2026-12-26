/* tool-task@1's screen for a program on the learner's own computer (environment companion: fusion@1, and blender@1 where the
   course picked this computer; docs/adr/084, docs/TOOL_TASKS.md §24 and §25), the owner's picks among the phase 6 mockups
   (2026-12-26):
     M2 C  the usual task layout — a slim rail of the steps with Check as its last stop, the step folded into one line — and,
           where a streamed picture would be, a strip "Fusion on this computer · connected" and a panel "Work in Fusion on this
           computer…": nothing is streamed. In a narrow window (and from ⋮) Pop out puts the step and Check in a small window
           that stays on top of the program (Document Picture-in-Picture, Chrome and Edge; hidden where the browser has none);
     M1 A  before the Helper is paired: the three steps inside the task (helper.ts setupCard), without the rail and the footer;
     M4 B  when something is missing — the Helper not running, the browser blocking it, the Helper outdated, the program or
           Fusion's add-in missing, no folder chosen (Blender) — ONE card with the one thing to do, Try again, and a way out
           below it: the same task on our server (a course whose tasks run there too: Blender), or Skip this task;
     M7 B  the result's line "Checked the design open in Fusion, <name>, at 14:02" with "has unsaved changes" when the design had
           any (SavedFile.live, modified); Blender's line names the saved file, as on our server (result.ts savedLines).
   Check my work asks the Helper for the probe's line through the gateway (src/composition/tool-tasks-device.ts: a published
   task while online is graded by our API, else on this device). Every word comes through the host's t()
   (engine.act.tool.local.*; the Helper's refusals err.companion.*). */
import type { NoemaError } from '../../kernel/errors.ts';
import {
  COMPANION_GRANT_PURPOSES,
  COMPANION_LIM,
  LOCAL_PROBES,
  localTaskFolder,
  type CompanionEvent,
  type CompanionGrant,
} from '../../contracts/companion.ts';
import type { Companion } from '../../ports/companion.ts';
import { TOOL_CATALOG, type Assertion } from '../../contracts/tool-task.ts';
import type { ToolCheckRequest } from '../../ports/tool.ts';
import { h } from '../dom.ts';
import { icon } from './icons.ts';
import { TOOL_NAMES, btn, chip, dayAndTime, info, menuButton, spinner, tile, type T } from './kit.ts';
import {
  HELPER_LINK,
  OS_NAMES,
  detectOs,
  helperErrorWords,
  notePaired,
  setupCard,
  wasPaired,
  type HelperDownloads,
  type LocalHelper,
} from './helper.ts';
import { resultList, savedLines, scoreWords, verdictWords } from './result.ts';
import { gradedChecks, type TaskModel, type TaskSession } from './session.ts';

export interface LocalTaskDeps {
  readonly t: T;
  readonly tt: (key: string | null) => string;
  readonly num: (n: number) => string;
  readonly now: () => number;
  readonly at: (ms: number) => string;
  readonly title: string;
  readonly task: TaskModel;
  readonly session: TaskSession;
  /** the Helper on this computer; null where the page cannot reach one */
  readonly helper: LocalHelper | null;
  readonly downloads: HelperDownloads;
  /** the open course (the task folder is named by it), or null */
  readonly subject: string | null;
  readonly label: (key: string | null, a: Assertion | undefined) => string;
  readonly saveState: () => void;
  readonly out: (type: string, payload?: Readonly<Record<string, unknown>>) => void;
  readonly say: (words: string) => void;
  readonly shut: () => void;
  readonly warn: (code: string) => void;
  /** the course's other place, our server (a task that runs there too: Blender): the way out of a blocker (M4 B) */
  readonly toServer: (() => void) | null;
  /** ⋮ › Where I do the tasks… (a course that asks: M5 A) */
  readonly reask: (() => void) | null;
  /** ⋮ › Devices: Settings › Devices */
  readonly devices: (() => void) | null;
}

/** the one thing the learner must do (M4) */
type Blocker = 'stopped' | 'blocked' | 'refused' | 'outdated' | 'os' | 'noprog' | 'noaddin' | 'addinOld' | 'fusionClosed' | 'folder';
/** the task's starting files on the computer (Blender, phase 6 review 1 C3): being put there, there (`refused`: the ones the
    Helper would not write, for the learner to put there: review 2 D2), to be put there by hand (a course that is not
    published), or not put there (`words`: why). Each is for one folder (`at`: the grant and task folder it was placed in):
    another folder places them again (review 2 D7) */
type Files =
  | { readonly k: 'none' }
  | { readonly k: 'placing'; readonly at: string }
  | { readonly k: 'done'; readonly at: string; readonly refused: readonly string[] }
  | { readonly k: 'own'; readonly at: string }
  | { readonly k: 'failed'; readonly at: string; readonly words: string };
type Mode =
  | { readonly k: 'reading' }
  | { readonly k: 'none' }
  /** rekeyed: the Helper's key changed since this browser paired (review 2 D1): the card says so first */
  | { readonly k: 'setup'; readonly start: 0 | 1; readonly rekeyed?: boolean }
  | { readonly k: 'block'; readonly b: Blocker }
  | { readonly k: 'ready' };

/* i18n-ignore-start */ // the programs' own download pages
const GET_PROGRAM: Readonly<Record<string, string>> = {
  fusion: 'https://www.autodesk.com/products/fusion-360/personal',
  blender: 'https://www.blender.org/download/',
};
/** the folder the Helper suggests (its purpose, which the Helper's window translates, is COMPANION_GRANT_PURPOSES[0]) */
const GRANT_SUGGEST = '~/Noema';
/* i18n-ignore-end */
/** how often the Helper's events are read while its window asks the learner something (review C24), and for how long at most */
const EVENTS_MS = 2_500;
const EVENTS_FOR_MS = 10 * 60_000;
/** the Helper's clock and the page's are the same computer's: an answer older than the question by more than this is not its
    answer (review 2 D5) */
const EVENTS_SKEW_MS = 5_000;

/** the last event's number the Helper has for this page now: its events come oldest first, a page at a time, so the pages are
    read to the end (review 2 D5: the first page alone is the oldest events, and the watch would take an earlier answer for
    the new one); null when the Helper does not answer */
export async function lastEventSeq(c: Companion): Promise<number | null> {
  let after = 0;
  // the Helper keeps 256 events: three pages at most; a few more in case it keeps more one day
  for (let i = 0; i < 8; i++) {
    const r = await c.events(after);
    if (!r.ok) return null;
    for (const e of r.value) after = Math.max(after, e.seq);
    if (r.value.length < COMPANION_LIM.events) return after;
  }
  return after;
}

interface DocumentPip {
  requestWindow(o?: { width?: number; height?: number }): Promise<Window>;
}

/** draws the task on the learner's computer into the full-screen dialog `fs` → what closes it */
export function mountLocalTask(fs: HTMLElement, d: LocalTaskDeps): { close(): void } {
  const { t, tt, task, session } = d;
  const doc = fs.ownerDocument;
  const win = doc.defaultView;
  const program = TOOL_NAMES[task.tool] ?? task.tool;
  const progId = LOCAL_PROBES[task.tool]?.program ?? 'fusion';
  const fusion = progId === 'fusion';
  const n = task.steps.length;
  let step = Math.min(session.state().step, n - 1);
  let checkView = false;
  let shown = false;
  let mode: Mode = d.helper ? { k: 'reading' } : { k: 'none' };
  /** the Helper's version and the programs, as last read */
  let version = '';
  let grant: CompanionGrant | null = null;
  /** the Helper's folders were read (Blender) */
  let grantRead = false;
  /** the fix of the blocker was pressed (its note shows, its button goes) */
  let acted = false;
  let trying = false;
  let still = false;
  let skipped = false;
  let justPaired = false;
  let checking = false;
  let error = '';
  let gone = false;
  let files: Files = { k: 'none' };
  let opening = false;
  /** the Helper's events being read while its window asks something (an add-in install, a folder) */
  let watch: ReturnType<typeof setInterval> | null = null;
  const blobPaths = Object.keys(task.local?.blobs ?? {});
  /** the systems the program runs on (Fusion: Windows and macOS) */
  const systems = TOOL_CATALOG[task.tool]?.local?.os ?? [];
  const pipApi = (win as (Window & { documentPictureInPicture?: DocumentPip }) | null)?.documentPictureInPicture;
  let pip: Window | null = null;

  /* ---------- the parts drawn once ---------- */
  const closeBtn = btn(t('engine.act.tool.backToLesson'), {
    cls: 'ghost',
    ico: 'close',
    iconOnly: true,
    on: () => {
      d.shut();
    },
  });
  closeBtn.dataset.k = 'close';
  const items: { k: string; ico: string; words: string; run: () => void }[] = [];
  if (pipApi) items.push({ k: 'mi-pop', ico: 'pop', words: t('engine.act.tool.local.pop.menu', { program }), run: () => void popOut() });
  if (d.reask) items.push({ k: 'mi-place', ico: 'laptop', words: t('engine.act.tool.changePlace', { tool: program }), run: d.reask });
  if (d.devices) items.push({ k: 'mi-devices', ico: 'laptop', words: t('engine.act.tool.local.devices.title'), run: d.devices });
  const top = h(
    'div',
    { class: 'tt-fs-top' },
    tile(task.tool),
    h('h2', { class: 't', id: `tt-t-${task.id}` }, d.title),
    items.length ? menuButton(t, items) : '',
    closeBtn,
  );
  const rail = h('nav', { class: 'tt-rail slim', 'aria-label': t('engine.act.tool.railLabel') });
  const stepbar = h('div', { class: 'tt-stepbar' });
  const more = h('div', { class: 'tt-stepmore', id: `tt-sm-${task.id}` });
  const body = h('div', { class: 'tt-localbody' });
  const area = h('div', { class: 'tt-termarea' }, stepbar, more, body);
  const checkArea = h('div', { class: 'tt-checkarea', hidden: true });
  const main = h('div', { class: 'tt-main tt-termmain', tabindex: '-1' }, area, checkArea);
  const foot = h('div', { class: 'tt-foot' });
  fs.classList.add('tt-term', 'tt-local');
  const live = fs.querySelector(':scope > .tt-announce');
  fs.prepend(top, rail, main, foot);
  if (live) fs.append(live);

  const ready = (): boolean => mode.k === 'ready' && !skipped;
  /** no steps while the Helper is being set up (M1 A: the three steps alone) */
  const stepsOff = (): boolean => mode.k === 'setup' || mode.k === 'none';

  /* ---------- what the Helper says ---------- */
  const blockerOf = (): Mode => {
    // a program that does not run on this system: said first, never through download and pairing (review C20)
    if (systems.length && !systems.includes(r0os())) return { k: 'block', b: 'os' };
    const r = d.helper?.state();
    if (!r) return { k: 'reading' };
    version = r.status.version ?? '';
    switch (r.status.state) {
      case 'unasked':
        return { k: 'setup', start: wasPaired() ? 1 : 0 };
      case 'absent':
        return wasPaired() ? { k: 'block', b: 'stopped' } : { k: 'setup', start: 0 };
      case 'blocked':
        return { k: 'block', b: 'blocked' };
      case 'refused':
        return { k: 'block', b: 'refused' };
      case 'outdated':
        return { k: 'block', b: 'outdated' };
      case 'unpaired':
        notePaired(false);
        return { k: 'setup', start: 1 };
      case 'rekeyed':
        // the Helper runs, with a new key: pair again (never "start the Helper": review 2 D1)
        notePaired(false);
        return { k: 'setup', start: 1, rekeyed: true };
      case 'paired': {
        notePaired(true);
        const p = r.programs.find(x => x.id === progId);
        if (!p?.found) return { k: 'block', b: 'noprog' };
        if (fusion && p.bridge !== 'connected')
          return { k: 'block', b: p.bridge === 'installed' ? 'fusionClosed' : p.bridge === 'outdated' ? 'addinOld' : 'noaddin' };
        if (!fusion && !grant) return grantRead ? { k: 'block', b: 'folder' } : { k: 'reading' };
        return { k: 'ready' };
      }
    }
  };
  /** reads the Helper again (ask: the learner's click) → the mode it gives */
  const read = async (ask: boolean): Promise<Mode> => {
    const helper = d.helper;
    if (!helper) return { k: 'none' };
    const r = await helper.refresh(ask ? { ask: true } : {}).catch(() => null);
    if (r?.status.state === 'paired' && !fusion) {
      const g = await helper.companion.grants();
      grant = g.ok ? (g.value[0] ?? null) : null;
      grantRead = true;
    }
    if (r) return blockerOf();
    return systems.length && !systems.includes(r0os()) ? { k: 'block', b: 'os' } : { k: 'block', b: wasPaired() ? 'stopped' : 'blocked' };
  };
  const setMode = (m: Mode): void => {
    const was = mode;
    mode = m;
    if (was.k !== m.k || (was.k === 'block' && m.k === 'block' && was.b !== m.b)) {
      acted = false;
      still = false;
      error = '';
    }
    if (m.k !== 'block') stopWatch();
    // another folder than the one the files were placed in (the learner removed it in the Helper and chose another): they
    // are placed again there, and the panel says nothing of the old one until then (review 2 D7)
    if (m.k === 'ready' && files.k !== 'none' && files.k !== 'placing' && files.at !== placeKey()) files = { k: 'none' };
    drawAll();
    // Blender's starting files go into the task folder once the Helper is ready, before the learner starts (review C3)
    if (m.k === 'ready' && files.k === 'none') void placeFiles();
  };

  /* ---------- the starting files and Open in Blender (review C3) ---------- */
  const where = (): string => (grant ? `${grant.label}/${folder()}` : folder());
  /** the grant and task folder the files are for */
  const placeKey = (): string => `${grant?.id ?? ''}|${folder()}`;
  const filesWords = (e: NoemaError): string =>
    e.code === 'companion.outdated' && e.params['rule'] === 'companion.unsupported'
      ? t('engine.act.tool.local.files.unsupported', { files: blobPaths.join(', '), folder: where() })
      : e.code === 'input.invalid' && e.params['rule'] === 'companion.sha256'
        ? t('engine.act.tool.local.files.bad')
        : (helperErrorWords(t, e) ?? t('engine.act.tool.local.files.failed', { folder: where() }));
  async function placeFiles(): Promise<void> {
    const helper = d.helper;
    const blobs = task.local?.blobs;
    if (fusion || !grant || !blobs || !blobPaths.length || !helper?.startFiles || files.k === 'placing') return;
    const at = placeKey();
    files = { k: 'placing', at };
    drawBody();
    const r = await helper.startFiles({ grant: grant.id, folder: folder(), blobs });
    if (gone) return;
    // the folder changed while they were being placed: the next ready places them again
    if (at !== placeKey()) {
      files = { k: 'none' };
      drawBody();
      if (ready()) void placeFiles();
      return;
    }
    if (r.ok) {
      const refused = r.value.refused.map(x => x.path);
      files = { k: 'done', at, refused };
      const here = blobPaths.filter(p => !refused.includes(p));
      if (here.length) d.say(t('engine.act.tool.local.files.done', { files: here.join(', '), folder: where() }));
      if (refused.length) d.say(t('engine.act.tool.local.files.refused', { files: refused.join(', '), folder: where() }));
    } else if (r.error.code === 'input.constraint' && r.error.params['rule'] === 'tool.published') files = { k: 'own', at };
    else {
      d.warn(r.error.code);
      files = { k: 'failed', at, words: filesWords(r.error) };
      d.say(files.words);
    }
    drawBody();
  }
  async function openFile(): Promise<void> {
    const c = d.helper?.companion;
    const path = task.local?.open;
    if (!c || !grant || !path || opening) return;
    opening = true;
    error = '';
    drawBody();
    const r = await c.open({ program: 'blender', grant: grant.id, folder: folder(), path });
    opening = false;
    if (gone) return;
    if (r.ok) d.say(t('engine.act.tool.local.opened', { file: path, program }));
    else {
      d.warn(r.error.code);
      // a file (or task folder) that is not there: where to put it (review 2 D6), as for a path outside the folder
      error =
        helperErrorWords(t, r.error) ??
        (r.error.code === 'input.invalid' &&
        (r.error.params['rule'] === 'companion.grant' || r.error.params['rule'] === 'companion.missing')
          ? t('engine.act.tool.local.files.missing', { file: path, folder: where() })
          : t('engine.act.tool.cannotCheck'));
      d.say(error);
    }
    drawBody();
  }

  /* ---------- the Helper's answers while its window asks (review C24, C11) ---------- */
  function stopWatch(): void {
    if (watch !== null) clearInterval(watch);
    watch = null;
  }
  /** the last event's number before the Helper is asked something, so only its answer is read (null: not known) */
  const eventsNow = async (): Promise<{ readonly seq: number | null; readonly at: number }> => {
    const c = d.helper?.companion;
    return { seq: c ? await lastEventSeq(c).catch(() => null) : null, at: d.now() };
  };
  /** reads the Helper's events after `from` until the learner answered `about` in its window (or 10 minutes passed); an
      answer from before the question is never taken for its answer (review 2 D5) */
  const watchAnswer = (about: 'addin' | 'grant', from: { readonly seq: number | null; readonly at: number }): void => {
    const c = d.helper?.companion;
    if (!c) return;
    stopWatch();
    const until = d.now() + EVENTS_FOR_MS;
    let seen = from.seq ?? 0;
    let busy = false;
    const answer = (e: CompanionEvent): void => {
      // the last event was not known before the question (the Helper did not answer then): an older answer is not this one
      if (from.seq === null && e.at < from.at - EVENTS_SKEW_MS) return;
      if (e.kind === 'unpaired') {
        stopWatch();
        void read(false).then(m => {
          if (!gone) setMode(m);
        });
        return;
      }
      if (e.kind !== 'consent' || e.about !== about) return;
      stopWatch();
      const outcome: string = e.outcome;
      if (outcome === 'allowed') {
        error = '';
        if (about === 'grant') void tryAgain();
        else drawBody();
        return;
      }
      acted = false;
      error = outcome === 'failed' ? t('engine.act.tool.local.blk.addinFailed') : t('err.companion.denied');
      drawBody();
      d.say(error);
    };
    watch = setInterval(() => {
      if (gone || d.now() > until) {
        stopWatch();
        return;
      }
      if (busy) return;
      busy = true;
      void c
        .events(seen)
        .then(r => {
          if (!r.ok) return;
          for (const e of r.value) {
            seen = Math.max(seen, e.seq);
            if (watch === null) break;
            answer(e);
          }
        })
        .finally(() => {
          busy = false;
        });
    }, EVENTS_MS);
  };

  /* ---------- the strip and the panel (M2) ---------- */
  const strip = (): HTMLElement => {
    const s = mode.k === 'ready' ? 'on' : mode.k === 'reading' ? 'wait' : 'bad';
    const saved = session.state().last?.saved;
    const sub = [
      t(
        s === 'on'
          ? 'engine.act.tool.local.connected'
          : s === 'wait'
            ? 'engine.act.tool.local.connecting'
            : 'engine.act.tool.local.unreachable',
      ),
      s === 'on' && saved?.live ? t('engine.act.tool.local.openDesign', { name: saved.file }) + (saved.modified ? ' *' : '') : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const pop =
      pipApi && s === 'on' && !pip
        ? btn(t('engine.act.tool.local.pop.out'), {
            cls: 'ghost sm tt-ponly',
            ico: 'pop',
            tip: t('engine.act.tool.local.pop.tip', { program }),
          })
        : null;
    if (pop) {
      pop.dataset.k = 'pop';
      pop.addEventListener('click', () => void popOut());
    }
    return h(
      'div',
      { class: 'tt-lstrip', 'data-k': 'strip', role: 'status' },
      s === 'wait' ? spinner() : h('span', { class: 'tt-ldot ' + s, 'aria-hidden': 'true' }),
      h('span', { class: 'ttl' }, t('engine.act.tool.local.stripTitle', { program })),
      h('span', { class: 'sub' }, '· ' + sub),
      h('span', { class: 'grow' }),
      pop ?? '',
      info(t('engine.act.tool.local.stripTip', { program })),
    );
  };
  const panel = (): HTMLElement => {
    const lines: (string | Node)[] = [
      icon(doc, 'cube'),
      h('p', {}, t('engine.act.tool.local.work', { program })),
      h('small', {}, t('engine.act.tool.local.workNote', { program })),
    ];
    // Blender: the starting files put into the task folder, Open in Blender, and where to save (review C3)
    if (!fusion && grant && blobPaths.length) {
      const all = blobPaths.join(', ');
      if (files.k === 'placing')
        lines.push(
          h('small', { class: 'tt-savein', 'data-k': 'files' }, spinner(), t('engine.act.tool.local.files.placing', { folder: where() })),
        );
      else if (files.k === 'done') {
        const refused = files.refused;
        const here = blobPaths.filter(p => !refused.includes(p));
        if (here.length)
          lines.push(
            h(
              'small',
              { class: 'tt-savein', 'data-k': 'files' },
              icon(doc, 'check'),
              t('engine.act.tool.local.files.done', { files: here.join(', '), folder: where() }),
            ),
          );
        // the files the Helper does not write (review 2 D2): the learner puts them there; Try again would fail the same way
        if (refused.length)
          lines.push(
            h(
              'small',
              { class: 'tt-savein', 'data-k': 'files-refused' },
              icon(doc, 'info'),
              t('engine.act.tool.local.files.refused', { files: refused.join(', '), folder: where() }),
            ),
          );
      } else if (files.k === 'own')
        lines.push(
          h(
            'small',
            { class: 'tt-savein', 'data-k': 'files' },
            icon(doc, 'info'),
            t('engine.act.tool.local.files.own', { files: all, folder: where() }),
          ),
        );
      else if (files.k === 'failed') {
        const again = btn(t('engine.act.tool.term.tryAgain'), { cls: 'sm', ico: 'refresh' });
        again.dataset.k = 'files-again';
        again.addEventListener('click', () => {
          files = { k: 'none' };
          void placeFiles();
        });
        lines.push(
          h('div', { class: 'tt-lerr', role: 'alert', 'data-k': 'files' }, icon(doc, 'alert'), h('span', {}, files.words)),
          h('div', { class: 'tt-acts' }, again),
        );
      }
    }
    const openPath = task.local?.open;
    if (!fusion && grant && openPath && files.k !== 'placing' && files.k !== 'failed') {
      const o = btn(t('engine.act.tool.local.open', { program }), { cls: 'sm pri', ico: 'ext' });
      o.dataset.k = 'open';
      if (opening) {
        o.setAttribute('aria-disabled', 'true');
        o.replaceChildren(spinner(), t('engine.act.tool.local.open', { program }));
      }
      o.addEventListener('click', () => void openFile());
      lines.push(h('div', { class: 'tt-acts' }, o));
      if (error && mode.k === 'ready') lines.push(h('div', { class: 'tt-lerr', role: 'alert' }, icon(doc, 'alert'), h('span', {}, error)));
    }
    // Blender reads the saved files of the task folder: where to save them
    if (!fusion && grant && task.local?.targets.length)
      lines.push(
        h(
          'small',
          { class: 'tt-savein', 'data-k': 'savein' },
          icon(doc, 'folder'),
          t('engine.act.tool.local.saveIn', { folder: where(), files: task.local.targets.join(', ') }),
        ),
      );
    return h('div', { class: 'tt-lpanel' }, ...lines);
  };
  const folder = (): string => localTaskFolder(d.subject ?? 'own', task.id, task.local?.folder ?? undefined);

  /* ---------- the blocker card (M4 B) ---------- */
  const words = (b: Blocker): { title: string; text: string; done: string } => {
    const os = r0os();
    switch (b) {
      case 'stopped':
        return {
          title: t('engine.act.tool.local.blk.startTitle'),
          text: t('engine.act.tool.local.blk.startText', { os }),
          done: t('engine.act.tool.local.blk.startDone'),
        };
      case 'blocked':
        return {
          title: t('engine.act.tool.local.blk.blockedTitle'),
          text: t('engine.act.tool.local.blk.blockedText'),
          done: t('engine.act.tool.local.blk.blockedDone'),
        };
      case 'refused':
        return {
          title: t('engine.act.tool.local.blk.refusedTitle'),
          text: t('engine.act.tool.local.blk.refusedText', { site: doc.location.host }),
          done: t('engine.act.tool.local.blk.updateDone'),
        };
      case 'os':
        return {
          title: t('engine.act.tool.local.blk.osTitle', { program, os: OS_NAMES[os] }),
          text: t('engine.act.tool.local.blk.osText', { program, systems: listOf(systems.map(x => OS_NAMES[x])) }),
          done: '',
        };
      case 'outdated':
        return {
          title: t('engine.act.tool.local.blk.updateTitle'),
          text: version ? t('engine.act.tool.local.blk.updateText', { version }) : t('engine.act.tool.local.blk.updateTextAny'),
          done: t('engine.act.tool.local.blk.updateDone'),
        };
      case 'noprog':
        return fusion
          ? {
              title: t('engine.act.tool.local.blk.fusionTitle'),
              text: t('engine.act.tool.local.blk.fusionText'),
              done: t('engine.act.tool.local.blk.programDone'),
            }
          : {
              title: t('engine.act.tool.local.blk.blenderTitle'),
              text: t('engine.act.tool.local.blk.blenderText'),
              done: t('engine.act.tool.local.blk.programDone'),
            };
      case 'noaddin':
        return {
          title: t('engine.act.tool.local.blk.addinTitle'),
          text: t('engine.act.tool.local.blk.addinText'),
          done: t('engine.act.tool.local.blk.addinDone'),
        };
      case 'addinOld':
        return {
          title: t('engine.act.tool.local.blk.addinOldTitle'),
          text: t('engine.act.tool.local.blk.addinOldText'),
          done: t('engine.act.tool.local.blk.addinDone'),
        };
      case 'fusionClosed':
        return { title: t('engine.act.tool.local.blk.fusionOpenTitle'), text: t('engine.act.tool.local.blk.fusionOpenText'), done: '' };
      case 'folder':
        return {
          title: t('engine.act.tool.local.blk.folderTitle'),
          text: t('engine.act.tool.local.blk.folderText'),
          done: t('engine.act.tool.local.blk.folderDone'),
        };
    }
  };
  const r0os = () => d.helper?.state()?.status.os ?? detectOs();
  /** "Windows and macOS" in the page's language */
  const listOf = (xs: readonly string[]): string => {
    try {
      return new Intl.ListFormat(doc.documentElement.lang || undefined, { type: 'conjunction' }).format(xs);
    } catch {
      return xs.join(', ');
    }
  };
  const fixOf = (b: Blocker): HTMLElement[] => {
    const link = (words2: string, href: string, ico: string): HTMLElement => {
      const a = h(
        'a',
        { class: 'tt-btn sm pri', href, target: href.startsWith('http') ? '_blank' : null, rel: 'noopener', 'data-k': 'fix' },
        icon(doc, ico),
        words2,
      );
      a.addEventListener('click', () => {
        acted = true;
        drawBody();
        body.querySelector<HTMLElement>('[data-k=try]')?.focus();
      });
      return a;
    };
    const button = (words2: string, ico: string | null, run: () => void | Promise<void>): HTMLElement => {
      const x = btn(words2, { cls: 'sm pri', ...(ico ? { ico } : {}) });
      x.dataset.k = 'fix';
      x.addEventListener('click', () => {
        void Promise.resolve(run()).then(() => {
          drawBody();
          body.querySelector<HTMLElement>('[data-k=try]')?.focus();
        });
      });
      return x;
    };
    const install = async (): Promise<void> => {
      const after = await eventsNow();
      const r = await d.helper?.companion.installBridge('fusion');
      if (r && !r.ok) {
        d.warn(r.error.code);
        error = helperErrorWords(t, r.error) ?? t('engine.act.tool.cannotCheck');
        d.say(error);
        return;
      }
      error = '';
      acted = true;
      // the learner answers in the Helper's window: its answer comes as an event
      if (r?.value === 'pending') watchAnswer('addin', after);
    };
    switch (b) {
      case 'stopped':
        return [link(t('engine.act.tool.local.blk.startBtn'), HELPER_LINK, 'ext')];
      case 'blocked':
        return [
          button(t('engine.act.tool.local.blk.blockedBtn'), null, () => {
            acted = true;
          }),
        ];
      case 'outdated':
        return [link(t('engine.act.tool.local.blk.updateBtn'), d.downloads.url(r0os()), 'dl')];
      case 'refused':
        return [link(t('engine.act.tool.local.blk.refusedBtn'), d.downloads.url(r0os()), 'dl')];
      case 'os':
        return [];
      case 'noprog':
        return [
          link(
            t(fusion ? 'engine.act.tool.local.blk.getFusion' : 'engine.act.tool.local.blk.getBlender'),
            GET_PROGRAM[progId] ?? '',
            'ext',
          ),
        ];
      case 'noaddin':
        return [button(t('engine.act.tool.local.blk.addinBtn'), 'plug', install)];
      case 'addinOld':
        return [button(t('engine.act.tool.local.blk.addinOldBtn'), 'plug', install)];
      case 'fusionClosed':
        return [];
      case 'folder':
        return [
          button(t('engine.act.tool.local.blk.folderBtn'), 'folder', async () => {
            const after = await eventsNow();
            const r = await d.helper?.companion.requestGrant(COMPANION_GRANT_PURPOSES[0] ?? 'blender-tasks', GRANT_SUGGEST);
            if (r && !r.ok) {
              d.warn(r.error.code);
              error = helperErrorWords(t, r.error) ?? t('engine.act.tool.cannotCheck');
              d.say(error);
              return;
            }
            error = '';
            acted = true;
            watchAnswer('grant', after);
          }),
        ];
    }
  };
  /** where the browser's switch is (a drawing of the address bar's menu) */
  const lnaPicture = (): HTMLElement =>
    h(
      'div',
      { class: 'tt-lnapic', role: 'img', 'aria-label': t('engine.act.tool.local.blk.picLabel') },
      h('div', { class: 'addr' }, h('span', { class: 'lk' }, icon(doc, 'gear')), h('span', {}, doc.location.host)),
      h(
        'div',
        { class: 'pop' },
        h('span', { class: 'grow' }, icon(doc, 'laptop'), ' ', t('engine.act.tool.local.blk.lnaName')),
        h('span', { class: 'tt-tgl off' }),
        icon(doc, 'next'),
        h('span', { class: 'tt-tgl' }),
      ),
    );
  const tryAgain = async (): Promise<void> => {
    if (trying) return;
    trying = true;
    still = false;
    error = '';
    drawBody();
    const was = mode;
    const m = await read(true);
    trying = false;
    if (gone) return;
    const same = m.k === was.k && (m.k !== 'block' || (was.k === 'block' && was.b === m.b));
    if (m.k === 'ready') {
      setMode(m);
      d.say(t('engine.act.tool.local.connectedNow', { program }));
      return;
    }
    if (same) {
      still = true;
      drawBody();
      d.say(t('engine.act.tool.local.blk.still'));
      body.querySelector<HTMLElement>('[data-k=try]')?.focus();
      return;
    }
    setMode(m);
  };
  const blockCard = (b: Blocker): HTMLElement => {
    const w = words(b);
    const tryB = btn(t('engine.act.tool.term.tryAgain'), { cls: 'sm', ico: 'refresh' });
    tryB.dataset.k = 'try';
    if (trying) {
      tryB.setAttribute('aria-disabled', 'true');
      tryB.replaceChildren(spinner(), t('engine.act.tool.local.blk.trying'));
    }
    tryB.addEventListener('click', () => void tryAgain());
    const card = h(
      'div',
      { class: 'tt-blk', role: 'group', 'aria-labelledby': `tt-bk-${task.id}`, 'data-k': 'blocker', 'data-b': b },
      h('h4', { id: `tt-bk-${task.id}`, tabindex: '-1' }, icon(doc, 'alert'), w.title),
      h('p', {}, w.text),
      b === 'blocked' ? lnaPicture() : '',
      acted && w.done ? h('div', { class: 'tt-lnote' }, icon(doc, 'info'), h('span', {}, w.done)) : '',
      h('div', { class: 'tt-acts' }, ...(acted ? [] : fixOf(b)), b === 'os' ? '' : tryB),
      b === 'blocked' ? h('p', { class: 'tt-ctx' }, t('engine.act.tool.local.blk.blockedIt')) : '',
      error ? h('div', { class: 'tt-lerr', role: 'alert' }, icon(doc, 'alert'), h('span', {}, error)) : '',
      still ? h('div', { class: 'tt-lerr', role: 'alert' }, icon(doc, 'alert'), h('span', {}, t('engine.act.tool.local.blk.still'))) : '',
    );
    // the way out (M4 B): our server for a course whose tasks run there too; else skip the task for now
    card.append(h('div', { class: 'tt-or' }, t('engine.act.tool.local.blk.or')));
    const toServer = d.toServer;
    if (toServer) {
      const s = btn(t('engine.act.tool.local.blk.server'), { cls: 'sm', ico: 'server', on: toServer });
      s.dataset.k = 'to-server';
      card.append(
        h('div', { class: 'tt-acts' }, s, h('span', { class: 'tt-ctx' }, t('engine.act.tool.local.blk.serverNote', { program }))),
      );
    } else {
      const s = btn(t('engine.act.tool.local.blk.skip'), { cls: 'sm ghost', ico: 'skip' });
      s.dataset.k = 'skip';
      s.addEventListener('click', () => {
        skipped = true;
        drawAll();
        body.querySelector<HTMLElement>('[data-k=unskip]')?.focus();
        d.say(t('engine.act.tool.local.blk.skipped'));
      });
      card.append(h('div', { class: 'tt-acts' }, s, h('span', { class: 'tt-ctx' }, t('engine.act.tool.local.blk.skipNote'))));
    }
    return card;
  };

  /* ---------- Pop out (M2 C): the step and Check in a small window on top of the program ---------- */
  let miniBox: HTMLElement | null = null;
  async function popOut(): Promise<void> {
    if (!pipApi || pip) return;
    let w: Window;
    try {
      w = await pipApi.requestWindow({ width: 320, height: 340 });
    } catch {
      d.warn('pip.refused');
      return;
    }
    if (gone) {
      w.close();
      return;
    }
    pip = w;
    // the page's styles, so the small window looks like the task
    for (const s of doc.querySelectorAll('style, link[rel=stylesheet]')) w.document.head.append(s.cloneNode(true));
    w.document.documentElement.className = doc.documentElement.className;
    const theme = doc.documentElement.getAttribute('data-theme');
    if (theme) w.document.documentElement.setAttribute('data-theme', theme);
    w.document.title = t('engine.act.tool.local.pop.title', { title: d.title });
    miniBox = h('div', { class: 'tt-mini', role: 'region', 'aria-label': d.title });
    w.document.body.className = 'tt-pipbody';
    w.document.body.append(miniBox);
    w.addEventListener('pagehide', () => {
      pip = null;
      miniBox = null;
      if (!gone) drawBody();
    });
    drawMini();
    drawBody();
  }
  function drawMini(): void {
    const box = miniBox;
    if (!box) return;
    const st = session.state();
    const s = task.steps[step];
    const prev = btn(t('engine.act.tool.back'), { cls: 'sm', ico: 'back', iconOnly: true });
    prev.dataset.k = 'mini-back';
    prev.disabled = step === 0;
    prev.addEventListener('click', () => {
      step = Math.max(0, step - 1);
      drawAll();
    });
    const next = btn(t('engine.act.tool.next'), { cls: 'sm', ico: 'next', iconOnly: true });
    next.dataset.k = 'mini-next';
    next.disabled = step + 1 >= n;
    next.addEventListener('click', () => {
      step = Math.min(n - 1, step + 1);
      drawAll();
    });
    const go = btn(t('engine.act.tool.local.pop.check'), { cls: 'sm pri', ico: 'check' });
    go.dataset.k = 'mini-check';
    if (checking) {
      go.setAttribute('aria-disabled', 'true');
      go.replaceChildren(spinner(), t('engine.act.tool.checking'));
    }
    go.addEventListener('click', () => void check());
    const last = st.last;
    box.replaceChildren(
      chip(t('engine.act.tool.stepOf', { i: step + 1, n }), s && st.closed.includes(s.id) ? { ico: 'check', cls: 'ok' } : {}),
      h('p', { class: 'st' }, s ? tt(s.text) : ''),
      last
        ? chip(
            last.passed
              ? t('engine.act.tool.allPass')
              : t('engine.act.tool.somePass', { n: last.results.filter(r => r.ok).length, total: last.results.length }),
            { cls: last.passed ? 'ok' : 'bad' },
          )
        : '',
      error ? h('p', { class: 'tt-lerr', role: 'alert' }, error) : '',
      h('div', { class: 'tt-acts' }, prev, next, h('span', { class: 'grow' }), go),
    );
  }

  /* ---------- the rail, the folded step, the body, the check ---------- */
  const drawRail = (): void => {
    rail.hidden = stepsOff();
    rail.replaceChildren();
    if (rail.hidden) return;
    const st = session.state();
    const allOk = !!st.last && st.last.passed;
    task.steps.forEach((s, i) => {
      const done = st.closed.includes(s.id);
      const on = !checkView && step === i;
      const b = h(
        'button',
        { type: 'button', class: (on ? 'on ' : '') + (done ? 'done' : ''), 'data-k': `rail-${String(i)}` },
        h('span', { class: 'rn' }, done ? icon(doc, 'check') : String(i + 1)),
      );
      b.setAttribute(
        'aria-label',
        [t('engine.act.tool.stepOf', { i: i + 1, n }), done ? t('engine.act.tool.stepDone') : '', tt(s.text)].filter(Boolean).join('. '),
      );
      b.dataset.tip = tt(s.text);
      if (on) b.setAttribute('aria-current', 'step');
      b.addEventListener('click', () => {
        step = i;
        show(false);
      });
      rail.append(b);
    });
    const c = h(
      'button',
      { type: 'button', class: (checkView ? 'on ' : '') + (allOk ? 'done' : ''), 'data-k': 'rail-check' },
      h('span', { class: 'rn' }, icon(doc, allOk ? 'check' : 'flag')),
    );
    c.setAttribute('aria-label', t('engine.act.tool.checkStop'));
    c.dataset.tip = t('engine.act.tool.checkStop');
    if (checkView) c.setAttribute('aria-current', 'step');
    c.addEventListener('click', () => {
      show(true);
    });
    rail.append(c);
  };
  const drawStep = (): void => {
    stepbar.hidden = stepsOff();
    if (stepsOff()) {
      stepbar.replaceChildren();
      more.hidden = true;
      more.replaceChildren();
      return;
    }
    const st = session.state();
    const s = task.steps[step];
    if (!s) return;
    const toggle = btn(t(shown ? 'engine.act.tool.term.hide' : 'engine.act.tool.term.show'), { cls: 'ghost sm' });
    toggle.dataset.k = 'fold';
    toggle.setAttribute('aria-expanded', String(shown));
    toggle.setAttribute('aria-controls', `tt-sm-${task.id}`);
    toggle.addEventListener('click', () => {
      shown = !shown;
      drawStep();
      fs.querySelector<HTMLElement>('[data-k=fold]')?.focus();
    });
    stepbar.replaceChildren(
      chip(t('engine.act.tool.stepOf', { i: step + 1, n }), st.closed.includes(s.id) ? { ico: 'check', cls: 'ok' } : {}),
      h('h3', { class: 'tt-steptext', tabindex: '-1', title: tt(s.text) }, tt(s.text)),
      toggle,
    );
    more.hidden = !shown;
    if (!shown) {
      more.replaceChildren();
      return;
    }
    const hintsLeft = s.hints.length - session.hintsOf(step).length;
    const hintTip = t('engine.act.tool.hintTip', { n: hintsLeft });
    const hint = btn(t('engine.act.tool.hint'), { cls: 'ghost sm', ico: 'bulb', tip: hintTip });
    hint.setAttribute('aria-label', `${t('engine.act.tool.hint')}. ${hintTip}`);
    hint.dataset.k = 'hint';
    hint.disabled = hintsLeft <= 0;
    hint.addEventListener('click', () => {
      const k = session.hint(step);
      if (!k) return;
      d.saveState();
      drawStep();
      d.say(tt(k));
      fs.querySelector<HTMLElement>('[data-k=hint]')?.focus();
    });
    const back = btn(t('engine.act.tool.back'), { cls: 'ghost sm', ico: 'back' });
    back.dataset.k = 'back';
    back.disabled = step === 0;
    back.addEventListener('click', () => {
      step = Math.max(0, step - 1);
      show(false);
    });
    const next = btn(t(step + 1 < n ? 'engine.act.tool.next' : 'engine.act.tool.toCheck'), { cls: 'sm' });
    next.dataset.k = 'next';
    next.append(icon(doc, 'next'));
    next.addEventListener('click', () => {
      if (step + 1 < n) {
        step++;
        show(false);
      } else show(true);
    });
    more.replaceChildren(
      h('p', { class: 'tt-stepfull' }, tt(s.text)),
      step === 0 ? h('p', { class: 'tt-goalnote' }, t('engine.act.tool.goal', { goal: tt(task.goal) })) : '',
      task.costNote && step === 0 ? h('p', { class: 'tt-ctx' }, tt(task.costNote)) : '',
      ...session.hintsOf(step).map(k => h('div', { class: 'tt-hint' }, icon(doc, 'bulb'), h('span', {}, tt(k)))),
      h('div', { class: 'tt-acts' }, hint, h('span', { class: 'grow' }), back, next),
    );
  };
  /** M1 A: "This computer is paired…" once the three steps are done, above whatever comes next */
  const okBar = (): HTMLElement | string =>
    justPaired
      ? h('div', { class: 'tt-okbar', role: 'status' }, icon(doc, 'check'), h('span', {}, t('engine.act.tool.local.setup.okbar')))
      : '';
  function drawBody(): void {
    const was = body.contains(doc.activeElement)
      ? (doc.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-k]')?.dataset.k
      : undefined;
    const m = mode;
    if (skipped) {
      const un = btn(t('engine.act.tool.local.blk.unskip'), { cls: 'sm' });
      un.dataset.k = 'unskip';
      un.addEventListener('click', () => {
        skipped = false;
        drawAll();
        body.querySelector<HTMLElement>('h4, [data-k=strip]')?.focus();
      });
      body.replaceChildren(
        h('div', { class: 'tt-lpanel', 'data-k': 'skipped' }, icon(doc, 'skip'), h('p', {}, t('engine.act.tool.local.blk.skipped')), un),
      );
    } else if (m.k === 'none') {
      body.replaceChildren(
        h('div', { class: 'tt-lpanel' }, icon(doc, 'alert'), h('p', {}, t('engine.act.tool.local.noHelper', { program }))),
      );
    } else if (m.k === 'reading') {
      body.replaceChildren(strip(), h('p', { class: 'tt-ctx' }, t('engine.act.tool.local.reading')));
    } else if (m.k === 'setup') {
      body.replaceChildren(setupNode ?? (setupNode = makeSetup(m.start, m.rekeyed)));
    } else if (m.k === 'block') {
      body.replaceChildren(okBar(), blockCard(m.b));
    } else if (pip) {
      const back = btn(t('engine.act.tool.local.pop.back'), { cls: 'sm', ico: 'popin' });
      back.dataset.k = 'pop-back';
      back.addEventListener('click', () => {
        pip?.close();
      });
      body.replaceChildren(
        strip(),
        h(
          'div',
          { class: 'tt-lpanel', 'data-k': 'popped' },
          icon(doc, 'pop'),
          h('p', {}, t('engine.act.tool.local.pop.inPanel', { program })),
          h('div', { class: 'tt-acts' }, back),
        ),
      );
    } else {
      body.replaceChildren(okBar(), strip(), panel());
    }
    if (m.k !== 'setup') setupNode = null;
    if (was) body.querySelector<HTMLElement>(`[data-k="${was}"]`)?.focus();
    drawMini();
  }
  let setupNode: HTMLElement | null = null;
  const makeSetup = (start: 0 | 1, rekeyed?: boolean): HTMLElement => {
    const helper = d.helper;
    if (!helper) return h('div');
    return setupCard({
      t,
      helper,
      program,
      downloads: d.downloads,
      start,
      ...(rekeyed ? { rekeyed } : {}),
      say: d.say,
      warn: d.warn,
      onPaired: () => {
        justPaired = true;
        setupNode = null;
        void read(false).then(m => {
          if (gone) return;
          setMode(m);
          stepbar.querySelector<HTMLElement>('h3')?.focus();
        });
      },
    });
  };
  const localOf = (): ToolCheckRequest['local'] | undefined => {
    if (fusion || !grant) return undefined;
    const targets = task.local?.targets ?? [];
    return { grant: grant.id, folder: folder(), ...(targets.length ? { targets, savedTarget: targets[0] } : {}) };
  };
  /** the line of a check of the design open in Fusion (M7 B) */
  const liveLine = (): HTMLElement | null => {
    const last = session.state().last;
    const saved = last?.saved;
    if (!last || !saved?.live) return null;
    const when = dayAndTime(last.at, d.now());
    return h(
      'p',
      { class: 'tt-saved', 'data-k': 'saved' },
      icon(doc, 'clock'),
      h(
        'span',
        {},
        when.today
          ? t('engine.act.tool.local.checkedLive', { name: saved.file, time: when.time })
          : t('engine.act.tool.local.checkedLiveOn', { name: saved.file, date: when.date, time: when.time }),
      ),
      saved.modified ? chip(t('engine.act.tool.local.unsaved'), { cls: 'warn' }) : '',
      info(t('engine.act.tool.local.liveTip')),
    );
  };
  const drawCheck = (): void => {
    const st = session.state();
    const go = btn(t(st.last ? 'engine.act.tool.checkAgain' : 'engine.act.tool.term.check'), {
      cls: 'pri',
      ico: st.last ? 'refresh' : 'check',
    });
    go.dataset.k = 'check';
    if (checking) {
      go.setAttribute('aria-disabled', 'true');
      go.replaceChildren(spinner(), t('engine.act.tool.checking'));
    } else if (!ready()) go.setAttribute('aria-disabled', 'true');
    go.addEventListener('click', () => void check());
    const toSteps = btn(t('engine.act.tool.local.toSteps'), { cls: 'ghost', ico: 'back' });
    toSteps.dataset.k = 'to-steps';
    toSteps.addEventListener('click', () => {
      show(false);
    });
    const res = h('div', { class: 'tt-live' + (checking || error ? ' stale' : '') });
    const last = st.last;
    if (last) {
      const live2 = liveLine();
      if (live2) res.append(live2);
      else if (last.saved) res.append(...savedLines(t, last.saved, last.at, d.now()));
      res.append(
        resultList(t, d.num, last, gradedChecks(task, 'companion'), d.label, {
          at: d.at(last.at),
          where: t('engine.act.tool.local.whereHere', { program }),
          hintsUsed: Object.values(st.hints).reduce((a, b) => a + b, 0),
          attempts: st.attempts,
          wantShown: id => task.steps.some(s => s.checks.includes(id) && (st.hints[s.id] ?? 0) > 0),
          ...(last.partial ? { partial: last.partial } : {}),
          ...(last.packDiffers ? { outdated: true } : {}),
          ...(checking || error ? {} : { headingId: `tt-v-${task.id}` }),
        }),
      );
    }
    checkArea.replaceChildren(
      h('h3', { tabindex: '-1' }, t('engine.act.tool.checkTitle')),
      h('p', { class: 'tt-ctx' }, fusion ? t('engine.act.tool.local.checkLive') : t('engine.act.tool.local.checkFile', { program })),
      ready() ? '' : h('p', { class: 'tt-note' }, icon(doc, 'info'), t('engine.act.tool.local.notReady', { program })),
      h('div', { class: 'tt-acts' }, go, toSteps),
      error ? h('div', { class: 'tt-err', role: 'alert' }, h('p', {}, error)) : '',
      res,
    );
  };
  const failWords = (e: NoemaError): string =>
    helperErrorWords(t, e) ??
    t(
      e.code === 'rate.limited'
        ? 'engine.act.tool.local.busy'
        : e.code === 'dependency.timeout'
          ? 'engine.act.tool.desk.probeSlow'
          : e.code === 'tool.unreachable'
            ? 'engine.act.tool.desk.probeFailed'
            : e.code === 'input.invalid' && e.params['rule'] === 'companion.too_large'
              ? 'engine.act.tool.desk.probeTooBig'
              : e.code === 'input.constraint' && e.params['rule'] === 'tool.published'
                ? e.params['reason'] === 'no-source'
                  ? 'engine.act.tool.publishedNoSource'
                  : 'engine.act.tool.publishedRefused'
                : 'engine.act.tool.cannotCheck',
    );
  async function check(): Promise<void> {
    if (checking || !ready()) return;
    checking = true;
    error = '';
    drawCheck();
    drawMini();
    d.say(t('engine.act.tool.checking'));
    const local = localOf();
    const r = await session.check(local ? { local } : {});
    checking = false;
    if (gone) return;
    if (!r.ok) {
      d.warn(r.error.code);
      error = failWords(r.error);
      drawCheck();
      drawMini();
      d.say(error);
      // the Helper or the program went away: the body shows what to do
      if (r.error.code.startsWith('companion.') || (r.error.code === 'input.invalid' && r.error.params['rule'] === 'companion.grant'))
        void read(false).then(m => {
          if (!gone) setMode(m);
        });
      return;
    }
    d.out('event', { name: 'tool.check', data: { passed: r.value.passed } });
    d.out('result', { score: r.value.score, passed: r.value.passed, detail: r.value.detail });
    d.saveState();
    drawRail();
    drawStep();
    drawCheck();
    drawBody();
    const head = fs.querySelector<HTMLElement>(`#tt-v-${task.id}`);
    if (head && checkView && !pip) {
      head.focus();
      d.say(scoreWords(t, d.num, r.value));
    } else d.say(verdictWords(t, d.num, r.value));
  }
  const drawFoot = (): void => {
    if (stepsOff()) {
      foot.hidden = true;
      foot.replaceChildren();
      return;
    }
    foot.hidden = false;
    const toCheck = btn(t('engine.act.tool.term.check'), { cls: checkView ? 'ghost' : 'pri', ico: 'check' });
    toCheck.dataset.k = 'foot-check';
    if (!ready()) toCheck.disabled = true;
    toCheck.addEventListener('click', () => {
      if (checkView) void check();
      else show(true);
    });
    foot.replaceChildren(h('span', { class: 'tt-ctx grow' }, t('engine.act.tool.local.foot')), toCheck);
  };
  function drawAll(): void {
    if (stepsOff()) {
      checkView = false;
      area.hidden = false;
      checkArea.hidden = true;
    }
    fs.classList.toggle('norail', stepsOff());
    drawRail();
    drawStep();
    drawBody();
    drawFoot();
    if (checkView) drawCheck();
  }
  function show(toCheck: boolean): void {
    checkView = toCheck && !stepsOff();
    area.hidden = checkView;
    checkArea.hidden = !checkView;
    drawAll();
    if (checkView) checkArea.querySelector<HTMLElement>('h3')?.focus();
    else (stepbar.querySelector<HTMLElement>('h3') ?? body.querySelector<HTMLElement>('h4') ?? main).focus();
  }

  show(false);
  // the last reading answers at once; a fresh one follows (never asking the browser before the learner's click)
  if (d.helper?.state()) mode = blockerOf();
  drawAll();
  void read(false).then(m => {
    if (gone) return;
    setMode(m);
  });
  return {
    close: () => {
      gone = true;
      stopWatch();
      pip?.close();
      pip = null;
    },
  };
}

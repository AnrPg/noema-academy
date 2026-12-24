/* code@1, the debugger's view: the "memory picture" (the owner's choice 4 B of the code workshop mockup). Above: a timeline with
   one bar per step (its height: how deep the calls go; the step shown is darker), a small green mark on every step that prints,
   and the step buttons (first, back, forward, last) around a slider. Below: the line "printed …" of the step, then the picture —
   the frames of the stack (global frame first, the running call last and outlined; changed names marked) beside the objects they
   reach, with an arrow from every name (and every item of an object) that refers to an object; the stack as a trail in the
   picture's header — and everything printed so far, folded. For screen readers the slider says "step 12 of 40, line 5" and a text
   alternative lists the frames, their variables and the objects. Keys: ← → step, Home / End first and last (the slider's own keys
   too). The step moves the marked line in the editor (CodeEditor.mark(line, 'step'), 'error' at the last step of a program an
   exception stopped). The picture scrolls inside itself; the page never scrolls sideways (320 px).
   Arrows (W11): every name of a frame gets one; an item of an object gets one when the object it refers to is drawn close by (at
   most NEAR boxes away in the column), otherwise a chip "→ n" names the object (numbered in its corner) and its arrow shows only
   with "Show all arrows"; past MAX_ARROWS the rest are chips too. A step is drawn in one pass: the boxes, then (in the next
   animation frame) every position read at once and all arrows written as two paths (lines, heads), so a step costs one layout. */
import type { CodeEditor } from '../editor-door.ts';
import {
  changedObjects,
  changedVars,
  depthOf,
  objectOrder,
  printedAt,
  type Trace,
  type TraceObject,
  type TraceStep,
  type TraceValue,
} from './trace.ts';

export interface DebuggerOptions {
  /** the editor whose line follows the step (only while it shows the step's file: file()) */
  readonly editor?: CodeEditor;
  /** the file the editor shows now (default: the trace's entry) */
  readonly file?: () => string;
  /** called on every move, after the view and the editor followed (the host may switch the editor to step.file) */
  readonly onStep?: (i: number, step: TraceStep) => void;
  /** where the timeline goes (above the editor, in the workshop); default: the top of box */
  readonly timelineBox?: HTMLElement;
  /** the first step shown (default 0) */
  readonly start?: number;
  readonly t: (key: string, vars?: Record<string, unknown>) => string;
  readonly num: (n: number) => string;
}

export interface DebuggerView {
  /** shows step i (clamped to the trace) */
  go(step: number): void;
  /** the step shown */
  readonly step: number;
  /** draws now what waits for the next animation frame (a step asked for by the slider, the arrows) */
  flush(): void;
  destroy(): void;
}

const K = 'engine.act.code.debug.';
/** an item's arrow is drawn when its object is at most this many boxes away in the objects' column (else a chip "→ n") */
const NEAR = 2;
/** the most arrows a step draws (the others are chips) */
const MAX_ARROWS = 150;
/** with "Show all arrows": the most a step draws */
const MAX_ALL = 600;
const SVG = 'http://www.w3.org/2000/svg';
const errText = (type: string, message: string): string => (message ? type + ': ' + message : type);
/** an attribute's name, bare (the trace sends it as Python writes a str: 'next') */
const attrName = (k: TraceValue): string => (k.kind === 'prim' ? k.text.replace(/^'(.*)'$/, '$1') : '?');
let uid = 0;

/** the four step buttons' icons: plain strokes in currentColor */
const ICONS: Readonly<Record<string, string>> = {
  first: 'M4 3v10M13 3 7 8l6 5',
  back: 'M11 3 5 8l6 5',
  forward: 'M5 3l6 5-6 5',
  last: 'M12 3v10M3 3l6 5-6 5',
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

export function mountDebugger(box: HTMLElement, trace: Trace, opts: DebuggerOptions): DebuggerView {
  const { t, num } = opts;
  const id = 'dbg' + String(++uid);
  const n = trace.steps.length;
  const root = el('div', 'dbg');
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', t(K + 'region'));
  const offs: (() => void)[] = [];
  const on = (target: EventTarget, type: string, f: EventListener): void => {
    target.addEventListener(type, f);
    offs.push(() => {
      target.removeEventListener(type, f);
    });
  };

  // a trace with no steps: why (the run failed, ran too long, or stopped at once: a syntax error)
  const note = el('p', 'dbg-note');
  if (!n) {
    const e = trace.error;
    note.textContent = trace.timeout
      ? t(K + 'timeout')
      : trace.fail
        ? t(K + (trace.fail === 'offline' ? 'failedOffline' : trace.fail === 'stopped' ? 'failedStopped' : 'failed'))
        : e
          ? e.line != null
            ? t(K + 'noStepsErrorLine', { error: errText(e.type, e.message), line: num(e.line) })
            : t(K + 'noStepsError', { error: errText(e.type, e.message) })
          : t(K + 'noSteps');
    note.setAttribute('role', 'status');
    root.append(note);
    box.append(root);
    if (e?.line && opts.editor && (!e.file || e.file === (opts.file?.() ?? trace.entry))) opts.editor.mark(e.line, 'error');
    return {
      go: () => undefined,
      get step() {
        return 0;
      },
      flush: () => undefined,
      destroy() {
        root.remove();
        opts.editor?.mark(null);
      },
    };
  }

  /* ---------- the timeline ---------- */
  const tl = el('div', 'dbg-tl');
  const maxDepth = Math.max(1, ...trace.steps.map(depthOf));
  const bars = svg('svg', {
    class: 'dbg-bars',
    viewBox: `0 0 ${String(n)} ${String(maxDepth + 1)}`,
    preserveAspectRatio: 'none',
    'aria-hidden': 'true',
    focusable: 'false',
  });
  const H = maxDepth + 1;
  let barD = '',
    tickD = '';
  trace.steps.forEach((s, i) => {
    const d = depthOf(s);
    barD += `M${String(i + 0.08)} ${String(H)}V${String(H - d)}H${String(i + 0.92)}V${String(H)}Z`;
    if (printedAt(trace, i)) tickD += `M${String(i + 0.5)} 0V${String(H * 0.28)}`;
  });
  bars.append(svg('path', { class: 'dbg-bar', d: barD }));
  const cur = svg('rect', { class: 'dbg-bar-on', x: '0', y: '0', width: '1', height: '0' });
  bars.append(cur);
  if (tickD) bars.append(svg('path', { class: 'dbg-tick', d: tickD, 'vector-effect': 'non-scaling-stroke' }));
  const barsWrap = el('div', 'dbg-bars-wrap');
  barsWrap.title = t(K + 'timelineHint');
  barsWrap.append(bars);

  const ctl = el('div', 'dbg-ctl');
  const btn = (key: string, tip: string, icon: string, f: () => void): HTMLButtonElement => {
    const b = el('button', 'btn small ghost dbg-btn');
    b.type = 'button';
    b.dataset.dbg = icon;
    b.setAttribute('aria-label', t(K + key));
    b.setAttribute('aria-controls', id + '-mem');
    b.title = t(K + tip);
    const ic = svg('svg', { viewBox: '0 0 16 16', width: '16', height: '16', 'aria-hidden': 'true', focusable: 'false' });
    ic.append(svg('path', { d: ICONS[icon] ?? '' }));
    b.append(ic);
    on(b, 'click', f);
    return b;
  };
  const firstB = btn('first', 'firstKey', 'first', () => {
    go(0);
  });
  const backB = btn('back', 'backKey', 'back', () => {
    go(step - 1);
  });
  const slider = el('input', 'dbg-slider');
  slider.type = 'range';
  slider.min = '0';
  slider.max = String(n - 1);
  slider.step = '1';
  slider.setAttribute('aria-label', t(K + 'slider'));
  slider.setAttribute('aria-controls', id + '-mem');
  const fwdB = btn('forward', 'forwardKey', 'forward', () => {
    go(step + 1);
  });
  const lastB = btn('last', 'lastKey', 'last', () => {
    go(n - 1);
  });
  const count = el('span', 'dbg-count');
  count.setAttribute('aria-hidden', 'true');
  ctl.append(firstB, backB, slider, fwdB, lastB, count);
  tl.append(barsWrap, ctl);

  /* ---------- the step's line, the picture, the output ---------- */
  const now = el('p', 'dbg-now');
  const stopNote = el('p', 'dbg-note');
  const STOP_KEYS = { steps: 'stop_steps', time: 'stop_time', size: 'stop_size', cut: 'stop_cut' } as const;
  if (trace.stop) stopNote.textContent = t(K + STOP_KEYS[trace.stop], { n: num(trace.maxSteps) });

  const mem = el('section', 'dbg-mem');
  mem.id = id + '-mem';
  mem.setAttribute('aria-labelledby', id + '-h');
  const head = el('div', 'dbg-mem-h');
  const title = el('h3', 'dbg-mem-t', t(K + 'memory'));
  title.id = id + '-h';
  const trail = el('ol', 'dbg-trail');
  trail.setAttribute('aria-label', t(K + 'stack'));
  // "Show all arrows": also the arrows of the chips (objects far down or up the column); shown while a step has chips
  const allB = el('button', 'btn small ghost dbg-all', t(K + 'allArrows'));
  allB.type = 'button';
  allB.setAttribute('aria-pressed', 'false');
  allB.setAttribute('aria-controls', id + '-mem');
  allB.hidden = true;
  let all = false;
  head.append(title, trail, allB);
  const pic = el('div', 'dbg-pic');
  pic.setAttribute('aria-hidden', 'true'); // the text alternative (sr) says the same
  const arrows = svg('svg', { class: 'dbg-arrows', 'aria-hidden': 'true', focusable: 'false' });
  // all the arrows of a step in two paths: the lines, and their heads (drawn here, not as markers: one element each)
  const lines = svg('path', { class: 'dbg-a', d: '' });
  const heads = svg('path', { class: 'dbg-ah', d: '' });
  arrows.append(lines, heads);
  const cols = el('div', 'dbg-cols');
  const framesCol = el('div', 'dbg-col');
  const objsCol = el('div', 'dbg-col');
  cols.append(framesCol, objsCol);
  pic.append(arrows, cols);
  const sr = el('div', 'dbg-sr');
  sr.id = id + '-sr';
  mem.append(head, pic, sr);

  const outBox = el('details', 'dbg-out');
  const outSum = el('summary');
  const outPre = el('pre', 'dbg-out-b');
  outBox.append(outSum, outPre);

  if (opts.timelineBox) opts.timelineBox.append(tl);
  else root.append(tl);
  root.append(now);
  if (trace.stop) root.append(stopNote);
  root.append(mem, outBox);
  box.append(root);

  /* ---------- drawing a step ---------- */
  const prim = (v: Extract<TraceValue, { kind: 'prim' }>): HTMLElement => {
    const s = el('span', 'dbg-v dbg-' + (v.type === 'str' ? 'str' : 'prim'), v.text);
    s.title = v.type;
    return s;
  };
  /* what a step draws, filled by render(), read by drawArrows() */
  interface Dot {
    readonly el: HTMLElement;
    readonly to: number;
    /** from an object (not a frame): the arrow goes into the target's top or bottom */
    readonly fromObj: boolean;
    /** a chip: its arrow only with "Show all arrows" */
    readonly chip: boolean;
  }
  let dots: Dot[] = [];
  let boxes = new Map<number, HTMLElement>();
  /** the step's objects: their place in the column, from 0 */
  let place = new Map<number, number>();
  let drawn = 0;
  /** a value in a frame or an object (at place `from` in the column, -1: a frame): its text, a dot an arrow leaves from, or a
      chip "→ n" when the object it refers to is far away in the column (or the step has too many arrows) */
  const value = (v: TraceValue | undefined, from: number): HTMLElement => {
    if (!v) return el('span', 'dbg-v');
    if (v.kind === 'prim') return prim(v);
    const box = el('span', 'dbg-v dbg-v-ref');
    const at = place.get(v.ref);
    if (at === undefined) {
      const d = el('span', 'dbg-dot dbg-far'); // past the picture's limits: no arrow
      box.append(d);
      return box;
    }
    const chip = drawn >= MAX_ARROWS || (from >= 0 && Math.abs(at - from) > NEAR);
    let d: HTMLElement;
    if (chip) {
      d = el('span', 'dbg-chip', '→' + num(at + 1));
      d.title = t(K + 'srRef', { n: num(at + 1) });
    } else {
      d = el('span', 'dbg-dot');
      drawn++;
    }
    d.dataset.to = String(v.ref);
    box.append(d);
    dots.push({ el: d, to: v.ref, fromObj: from >= 0, chip });
    return box;
  };
  const objLabel = (o: TraceObject): string => (o.kind === 'function' || o.kind === 'class' ? o.kind : o.type);

  function drawObject(o: TraceObject, at: number, changed: boolean): HTMLElement {
    const box = el('div', 'dbg-obj' + (changed ? ' chg' : ''));
    box.dataset.obj = String(o.ref);
    const h = el('div', 'dbg-obj-h');
    const nb = el('span', 'dbg-obj-n', num(at + 1)); // the number the chips name (shown when one does)
    nb.hidden = true;
    h.append(el('span', 'dbg-obj-t', objLabel(o)), nb);
    box.append(h);
    boxes.set(o.ref, box);
    const body = el('div', 'dbg-obj-b');
    if (o.kind === 'function' || (o.kind === 'class' && !o.pairs?.length)) {
      body.append(el('span', 'dbg-fn', o.label ?? o.type));
    } else if (o.items) {
      if (!o.items.length && !o.more) body.append(el('span', 'dbg-empty', t(K + 'empty')));
      const cells = el('div', 'dbg-cells');
      o.items.forEach((v, i) => {
        const c = el('div', 'dbg-cell');
        if (o.kind === 'list' || o.kind === 'tuple') c.append(el('small', '', num(i)));
        c.append(value(v, at));
        cells.append(c);
      });
      if (o.more) cells.append(el('div', 'dbg-cell dbg-more', t(K + 'more', { n: num(o.more) })));
      if (o.items.length || o.more) body.append(cells);
    } else {
      if (o.kind === 'class') body.append(el('span', 'dbg-fn', o.label ?? o.type));
      const rows = o.pairs ?? [];
      if (!rows.length && !o.more) body.append(el('span', 'dbg-empty', t(K + 'empty')));
      for (const [k, v] of rows) {
        const r = el('div', 'dbg-row');
        // an attribute's name is shown bare; a dict's key as Python writes it
        r.append(o.kind === 'dict' ? value(k, at) : el('span', 'dbg-k', attrName(k)), value(v, at));
        body.append(r);
      }
      if (o.more) body.append(el('div', 'dbg-more', t(K + 'more', { n: num(o.more) })));
    }
    box.append(body);
    return box;
  }

  const frameName = (name: string): string => (name === '<module>' ? t(K + 'globalFrame') : name);

  let step = -1;
  let raf = 0;
  const px = (x: number): string => String(Math.round(x * 10) / 10);
  function render(): void {
    const s = trace.steps[step];
    if (!s) return;
    const changed = changedVars(trace, step);
    const changedObj = changedObjects(trace, step);
    const objs = objectOrder(s);
    dots = [];
    boxes = new Map();
    place = new Map(objs.map((o, i) => [o.ref, i]));
    drawn = 0;
    // the frames
    framesCol.replaceChildren(el('div', 'dbg-col-h', t(K + 'frames')));
    const hiddenNote = s.hidden ? t(K + 'framesHidden', { n: num(s.hidden) }) : '';
    s.frames.forEach((f, fi) => {
      if (fi === 1 && hiddenNote) framesCol.append(el('div', 'dbg-empty dbg-hidden', hiddenNote));
      const top = fi === s.frames.length - 1;
      const fb = el('div', 'dbg-frame' + (top ? ' on' : ''));
      fb.append(el('div', 'dbg-frame-t', frameName(f.name)));
      const ch = changed.get(f.id);
      for (const [k, v] of f.vars) {
        const r = el('div', 'dbg-row' + (ch?.has(k) ? ' chg' : ''));
        r.append(el('span', 'dbg-k', k), value(v, -1));
        fb.append(r);
      }
      if (f.more) fb.append(el('div', 'dbg-row dbg-more', t(K + 'more', { n: num(f.more) })));
      if (f.ret) {
        const r = el('div', 'dbg-row dbg-ret');
        r.append(el('span', 'dbg-k', t(K + 'returns')), value(f.ret, -1));
        fb.append(r);
      }
      if (!f.vars.length && !f.ret) fb.append(el('div', 'dbg-empty', t(K + 'noVars')));
      framesCol.append(fb);
    });
    // the objects
    objsCol.replaceChildren(el('div', 'dbg-col-h', t(K + 'objects')));
    if (!objs.length) objsCol.append(el('div', 'dbg-empty', t(K + 'noObjects')));
    objsCol.append(...objs.map((o, i) => drawObject(o, i, changedObj.has(o.ref))));
    // the numbers the chips name; "Show all arrows" while there are chips
    let chips = 0;
    for (const d of dots) {
      if (!d.chip) continue;
      chips++;
      const nb = boxes.get(d.to)?.querySelector<HTMLElement>('.dbg-obj-n');
      if (nb) nb.hidden = false;
    }
    allB.hidden = !chips && !all;
    // the trail of calls
    trail.replaceChildren(
      ...s.frames.map((f, fi) => {
        const li = el('li', fi === s.frames.length - 1 ? 'on' : '', frameName(f.name));
        if (fi === s.frames.length - 1) li.setAttribute('aria-current', 'step');
        return li;
      }),
    );
    if (hiddenNote) trail.children[0]?.after(el('li', 'dbg-muted', hiddenNote));
    // what this step printed, or its exception
    now.replaceChildren();
    now.classList.toggle('bad', s.event === 'error' || s.event === 'exception');
    const printed = printedAt(trace, step);
    if (s.event === 'error' && trace.error) {
      now.textContent = t(K + 'error', { error: errText(trace.error.type, trace.error.message) });
    } else if (s.event === 'exception' && s.exception) {
      now.textContent = t(K + 'exception', { error: s.exception });
    } else if (printed) {
      const [a, b] = t(K + 'printed', { text: '\u0000' }).split('\u0000');
      now.append(a ?? '', el('b', 'dbg-printed', printed.replace(/\n$/, '').replace(/\n/g, ' ⏎ ')), b ?? '');
    } else {
      now.append(el('span', 'dbg-muted', t(K + 'nothingPrinted')));
    }
    // everything printed so far
    const sofar = trace.stdout.slice(0, s.out);
    outSum.textContent = t(K + 'output');
    outPre.textContent = sofar || t(K + 'outputEmpty');
    outPre.classList.toggle('dbg-muted', !sofar);
    // the controls
    slider.value = String(step);
    slider.setAttribute('aria-valuetext', valueText(s));
    count.textContent = t(K + 'count', { step: num(step + 1), total: num(n) });
    firstB.disabled = backB.disabled = step === 0;
    fwdB.disabled = lastB.disabled = step === n - 1;
    const d = depthOf(s);
    cur.setAttribute('x', String(step));
    cur.setAttribute('y', String(H - d));
    cur.setAttribute('height', String(d));
    sr.replaceChildren(...textAlternative(s, objs));
    later();
  }

  /** the arrows in the next animation frame (once, however many times a frame asks) */
  function later(): void {
    if (!raf) raf = requestAnimationFrame(frame);
  }
  /** the slider's and the bars' moves wait for the next animation frame too: one step drawn a frame, the last one asked */
  let want: number | null = null;
  function frame(): void {
    raf = 0;
    if (want !== null) {
      const w = want;
      want = null;
      go(w); // asks for the arrows again: drawn in this frame below
      cancelAnimationFrame(raf);
      raf = 0;
    }
    drawArrows();
  }
  function goLater(i: number): void {
    want = i;
    later();
  }

  function valueText(s: TraceStep): string {
    const top = s.frames[s.frames.length - 1];
    const v = { step: num(step + 1), total: num(n), line: num(s.line), name: top ? frameName(top.name) : '' };
    const key =
      s.event === 'call'
        ? 'valueCall'
        : s.event === 'return'
          ? 'valueReturn'
          : s.event === 'exception'
            ? 'valueException'
            : s.event === 'error'
              ? 'valueError'
              : 'value';
    return t(K + key, v);
  }

  /** the picture in words: one list per frame (name = value, or "refers to object n"), then the objects */
  function textAlternative(s: TraceStep, objs: TraceObject[]): HTMLElement[] {
    const nums = new Map(objs.map((o, i) => [o.ref, i + 1]));
    const say = (v: TraceValue): string =>
      v.kind === 'prim' ? v.text : nums.has(v.ref) ? t(K + 'srRef', { n: num(nums.get(v.ref) ?? 0) }) : t(K + 'srFar');
    const out: HTMLElement[] = [el('p', '', t(K + 'srTitle', { step: num(step + 1), line: num(s.line) }))];
    if (s.hidden) out.push(el('p', '', t(K + 'framesHidden', { n: num(s.hidden) })));
    for (const f of s.frames) {
      const ul = el('ul');
      ul.setAttribute('aria-label', frameName(f.name));
      ul.append(el('li', '', frameName(f.name)));
      for (const [k, v] of f.vars) ul.append(el('li', '', t(K + 'srVar', { name: k, value: say(v) })));
      if (f.more) ul.append(el('li', '', t(K + 'more', { n: num(f.more) })));
      if (f.ret) ul.append(el('li', '', t(K + 'srReturn', { value: say(f.ret) })));
      out.push(ul);
    }
    if (objs.length) {
      const ol = el('ul');
      ol.setAttribute('aria-label', t(K + 'objects'));
      objs.forEach((o, i) => {
        const parts = o.items
          ? o.items.map(say)
          : o.kind === 'function' || (o.kind === 'class' && !o.pairs?.length)
            ? [o.label ?? o.type]
            : (o.pairs ?? []).map(([a, b]) => t(K + 'srVar', { name: o.kind === 'dict' ? say(a) : attrName(a), value: say(b) }));
        if (o.more) parts.push(t(K + 'more', { n: num(o.more) }));
        ol.append(el('li', '', t(K + 'srObject', { n: num(i + 1), type: objLabel(o), value: parts.join(', ') })));
      });
      out.push(ol);
    }
    return out;
  }

  /** an arrow from every dot to its object: to the object's left edge from the frames, to its right edge from another object.
      Every position is read first (one layout), then the two paths are written once. */
  function drawArrows(): void {
    const pr = pic.getBoundingClientRect();
    const sl = pic.scrollLeft,
      sTop = pic.scrollTop,
      w = pic.scrollWidth,
      h = pic.scrollHeight;
    const rects = new Map<number, DOMRect>();
    const srcRects = new Map<Element, DOMRect>();
    let line = '',
      head = '',
      count = 0;
    const max = all ? MAX_ALL : MAX_ARROWS;
    for (const d of dots) {
      if (count >= max) break;
      if (d.chip && !all) continue;
      let b = rects.get(d.to);
      if (!b) {
        const target = boxes.get(d.to);
        if (!target) continue;
        b = target.getBoundingClientRect();
        rects.set(d.to, b);
      }
      const a = d.el.getBoundingClientRect();
      if (!a.width || !b.width) continue;
      const x1 = a.left - pr.left + sl + a.width / 2,
        y1 = a.top - pr.top + sTop + a.height / 2;
      const bx = b.left - pr.left + sl,
        by = b.top - pr.top + sTop;
      let x2: number, y2: number, c1x: number, c1y: number, c2x: number, c2y: number;
      if (d.fromObj) {
        // from an object to another (or itself): out past the right edges of both, then into the target's right edge, so the
        // line runs beside the column, not behind its boxes
        x2 = bx + b.width + 1;
        y2 = by + Math.min(12, b.height / 2);
        const src = d.el.closest('.dbg-obj');
        let sr = src ? srcRects.get(src) : undefined;
        if (src && !sr) {
          sr = src.getBoundingClientRect();
          srcRects.set(src, sr);
        }
        const right = Math.max(sr ? sr.right : a.right, b.right) - pr.left + sl;
        const xr = Math.min(w - 4, right + 12 + Math.min(24, Math.abs(y2 - y1) / 12));
        c1x = xr;
        c1y = y1;
        c2x = xr;
        c2y = y2;
      } else {
        x2 = bx - 1;
        y2 = by + Math.min(12, b.height / 2);
        const dx = Math.max(18, (x2 - x1) / 2);
        c1x = x1 + dx;
        c1y = y1;
        c2x = x2 - dx;
        c2y = y2;
      }
      line += `M${px(x1)} ${px(y1)}C${px(c1x)} ${px(c1y)} ${px(c2x)} ${px(c2y)} ${px(x2)} ${px(y2)}`;
      // the head: a small triangle along the curve's last direction
      const tx = x2 - c2x,
        ty = y2 - c2y,
        tl = Math.hypot(tx, ty) || 1;
      const ux = tx / tl,
        uy = ty / tl;
      const L = 6,
        W = 3;
      head += `M${px(x2)} ${px(y2)}L${px(x2 - ux * L - uy * W)} ${px(y2 - uy * L + ux * W)}L${px(x2 - ux * L + uy * W)} ${px(
        y2 - uy * L - ux * W,
      )}Z`;
      count++;
    }
    // the writes, after every read
    arrows.setAttribute('width', String(w));
    arrows.setAttribute('height', String(h));
    lines.setAttribute('d', line);
    heads.setAttribute('d', head);
    arrows.dataset.n = String(count);
  }

  function go(i: number): void {
    const j = Math.max(0, Math.min(n - 1, Math.round(Number.isFinite(i) ? i : 0)));
    if (j === step) return;
    step = j;
    render();
    const s = trace.steps[j];
    if (!s) return;
    const shown = opts.file?.() ?? trace.entry;
    if (opts.editor) opts.editor.mark(s.file === shown && s.line > 0 ? s.line : null, s.event === 'error' ? 'error' : 'step');
    opts.onStep?.(j, s);
  }

  /* ---------- input ---------- */
  on(slider, 'input', () => {
    goLater(Number(slider.value));
  });
  on(allB, 'click', () => {
    all = !all;
    allB.setAttribute('aria-pressed', String(all));
    allB.classList.toggle('on', all);
    later();
  });
  const keys = (ev: Event): void => {
    const e = ev as KeyboardEvent;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const tg = e.target as HTMLElement | null;
    if (tg === slider || tg?.closest('input, textarea, select, [contenteditable="true"], summary')) return; // the slider's own keys
    const k = e.key;
    if (k === 'ArrowRight' || k === 'ArrowDown') go(step + 1);
    else if (k === 'ArrowLeft' || k === 'ArrowUp') go(step - 1);
    else if (k === 'Home') go(0);
    else if (k === 'End') go(n - 1);
    else return;
    e.preventDefault();
  };
  on(root, 'keydown', keys);
  if (opts.timelineBox) on(tl, 'keydown', keys);
  // a press (or a drag) on the bars goes to that step
  let dragging = false;
  const fromX = (ev: Event): void => {
    const e = ev as PointerEvent;
    const r = barsWrap.getBoundingClientRect();
    if (r.width > 0) goLater(Math.floor(((e.clientX - r.left) / r.width) * n));
  };
  on(barsWrap, 'pointerdown', e => {
    dragging = true;
    barsWrap.setPointerCapture((e as PointerEvent).pointerId);
    fromX(e);
  });
  on(barsWrap, 'pointermove', e => {
    if (dragging) fromX(e);
  });
  on(barsWrap, 'pointerup', () => {
    dragging = false;
  });
  on(barsWrap, 'pointercancel', () => {
    dragging = false;
  });
  const ro =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          later();
        })
      : null;
  ro?.observe(pic);
  ro?.observe(cols);
  on(outBox, 'toggle', later);

  go(opts.start ?? 0);

  return {
    go,
    get step() {
      return step;
    },
    flush() {
      cancelAnimationFrame(raf);
      raf = 0;
      frame();
      cancelAnimationFrame(raf);
      raf = 0;
    },
    destroy() {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      for (const o of offs) o();
      tl.remove();
      root.remove();
      opts.editor?.mark(null);
    },
  };
}

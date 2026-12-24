/* The door to the code editor (editor.ts). CodeMirror is its own lazy piece, build/editor.js (about 550 KB), so the other
   activities never download it: an editor starts as a plain text area with line numbers, usable at once, and becomes the
   CodeMirror editor when the piece has loaded (the text, the read-only state, the label, the marked line, the selection and the
   scroll position carry over). While the learner is typing in the plain editor the swap waits until they pause (PAUSE_MS) or leave
   it, so no keystroke lands in the middle of the swap. The plain editor's undo history does not carry over (a text area's undo
   stack cannot be read): CodeMirror starts with an empty history, so the swap itself is never a step Ctrl+Z undoes. Where the
   piece cannot load (offline before its first use, a page without it) the plain editor stays. */

export interface EditorOptions {
  readonly lang: string;
  readonly label: string;
  /** the id of the element that says how to leave the editor with the keyboard (aria-describedby) */
  readonly describedBy?: string;
  onChange(text: string): void;
  onRun(): void;
}
/** where the caret is (UTF-16 offsets: anchor where the selection started, head where it ends) and how far the text is scrolled */
export interface EditorCaret {
  readonly anchor: number;
  readonly head: number;
  readonly top?: number;
  readonly left?: number;
}
export interface CodeEditor {
  get(): string;
  /** puts in a text (a file, the model answer), read-only or not; the undo history starts again. at: the caret and the scroll
      position to keep (the swap from the plain editor); without it the caret is at the start */
  set(text: string, readOnly: boolean, at?: EditorCaret): void;
  /** replaces the whole text as an edit the learner made (undo, onChange): the tests and the workshop's examples */
  replace(text: string): void;
  /** puts text in at the caret (over the selection) as an edit the learner made, and focuses the editor: the workshop's SQL view
      inserts a table's or a column's name */
  insert?(text: string): void;
  label(text: string): void;
  /** marks one line (1-based) as the step shown, or none; the line scrolls into view */
  mark(line: number | null, kind?: 'step' | 'error'): void;
  focus(): void;
  destroy(): void;
}
/** what build/editor.js hands over (src/composition/editor-piece.ts) */
export interface EditorPiece {
  createCmEditor(parent: HTMLElement, o: EditorOptions): CodeEditor;
}
/** how long (ms) the learner's last keystroke in the plain editor holds back the swap to CodeMirror */
export const PAUSE_MS = 1000;
const KEY = '__noemaEditorPiece';
const piece = (): EditorPiece | undefined => (globalThis as Record<string, unknown>)[KEY] as EditorPiece | undefined;

let loading: Promise<EditorPiece | null> | null = null;
/** build/editor.js once: the file beside build/runtimes.js; null where it cannot load */
export function loadEditor(): Promise<EditorPiece | null> {
  return (loading ??= new Promise<EditorPiece | null>(resolve => {
    const ready = piece();
    if (ready || typeof document === 'undefined') {
      resolve(ready ?? null);
      return;
    }
    const s = document.createElement('script');
    const done = (): void => {
      const p = piece() ?? null;
      if (!p) loading = null; // tried again next time
      resolve(p);
    };
    const rt = [...document.scripts].map(x => x.src).find(u => /\bbuild\/(?:runtimes|app|ui)\.js(\?.*)?$/.test(u));
    s.src = rt ? rt.replace(/(?:runtimes|app|ui)\.js(\?.*)?$/, 'editor.js$1') : 'build/editor.js';
    s.onload = done;
    s.onerror = done;
    document.head.append(s);
  }));
}

/** the plain editor: line numbers beside a text area. Tab indents, Shift+Tab unindents; the way out is CodeMirror's, so both editors
    behave the same: Escape, then Tab (or Shift+Tab) within 2 s leaves; Ctrl+M (Shift+Alt+M on macOS) makes Tab move focus until
    pressed again */
interface PlainEditor extends CodeEditor {
  /** the caret and the scroll position now */
  caret(): EditorCaret;
  /** when the learner last typed (Date.now()), 0 if never; true while an input method composes */
  typedAt(): number;
  composing(): boolean;
  hasFocus(): boolean;
}
function plainEditor(parent: HTMLElement, o: EditorOptions): PlainEditor {
  const gutter = document.createElement('pre');
  gutter.className = 'code-gutter';
  gutter.setAttribute('aria-hidden', 'true');
  const area = document.createElement('textarea');
  area.className = 'code-area';
  area.spellcheck = false;
  area.wrap = 'off';
  for (const [k, v] of [
    ['autocapitalize', 'off'],
    ['autocomplete', 'off'],
    ['autocorrect', 'off'],
    ['aria-label', o.label],
    ['aria-describedby', o.describedBy ?? ''],
  ] as const)
    if (v) area.setAttribute(k, v);
  const wrap = document.createElement('div');
  wrap.className = 'code-plain';
  wrap.append(gutter, area);
  parent.append(wrap);
  const ind = o.lang === 'python' ? '    ' : '  ';
  // -1: Tab indents; 0: Tab moves focus (Ctrl+M); > 0: Tab moves focus until this time (Escape, then Tab)
  let tabFocus = -1,
    typed = 0,
    composing = false;
  const mac = /mac|iphone|ipad/i.test(typeof navigator === 'undefined' ? '' : navigator.platform);
  const lines = (): void => {
    const n = area.value.split('\n').length;
    gutter.textContent = Array.from({ length: n }, (_, i) => String(i + 1)).join('\n');
    area.rows = Math.max(6, Math.min(n + 1, 28));
  };
  area.addEventListener('scroll', () => {
    gutter.scrollTop = area.scrollTop;
  });
  area.addEventListener('compositionstart', () => {
    composing = true;
  });
  area.addEventListener('compositionend', () => {
    composing = false;
    typed = Date.now();
  });
  area.addEventListener('input', () => {
    typed = Date.now();
    lines();
    o.onChange(area.value);
  });
  area.addEventListener('blur', () => {
    if (tabFocus > 0) tabFocus = -1;
  });
  area.addEventListener('keydown', e => {
    typed = Date.now();
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      o.onRun();
      return;
    }
    if (mac ? e.shiftKey && e.altKey && e.code === 'KeyM' : e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'm') {
      e.preventDefault();
      tabFocus = tabFocus === 0 ? -1 : 0;
      return;
    }
    if (e.key === 'Escape') {
      if (tabFocus !== 0) tabFocus = Date.now() + 2000;
      return;
    }
    if (e.key === 'Tab' && tabFocus > -1 && (tabFocus === 0 || Date.now() <= tabFocus)) return; // leaves the editor
    if (tabFocus > 0 && !['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) tabFocus = -1;
    if (e.key !== 'Tab' || area.readOnly || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const v = area.value,
      a = area.selectionStart,
      b = area.selectionEnd,
      ls = v.lastIndexOf('\n', a - 1) + 1;
    if (a === b && !e.shiftKey) area.setRangeText(ind, a, b, 'end');
    else {
      const block = v.slice(ls, b);
      area.setRangeText(
        e.shiftKey ? block.replace(new RegExp('^' + ind.replace(/ /g, ' ?'), 'gm'), '') : block.replace(/^/gm, ind),
        ls,
        b,
        'select',
      );
    }
    area.dispatchEvent(new Event('input'));
  });
  lines();
  return {
    get: () => area.value,
    set(text, readOnly, at) {
      area.value = text;
      area.readOnly = readOnly;
      lines();
      if (at) {
        area.setSelectionRange(Math.min(at.anchor, at.head), Math.max(at.anchor, at.head), at.head < at.anchor ? 'backward' : 'forward');
        area.scrollTop = at.top ?? 0;
        area.scrollLeft = at.left ?? 0;
      }
    },
    replace(text) {
      area.value = text;
      area.dispatchEvent(new Event('input'));
    },
    insert(text) {
      if (area.readOnly) return;
      area.focus();
      area.setRangeText(text, area.selectionStart, area.selectionEnd, 'end');
      area.dispatchEvent(new Event('input'));
    },
    label(text) {
      area.setAttribute('aria-label', text);
    },
    mark(line) {
      area.dataset.mark = line == null ? '' : String(line);
    },
    focus: () => {
      area.focus();
    },
    destroy: () => {
      wrap.remove();
    },
    caret: () => {
      const back = area.selectionDirection === 'backward';
      return {
        anchor: back ? area.selectionEnd : area.selectionStart,
        head: back ? area.selectionStart : area.selectionEnd,
        top: area.scrollTop,
        left: area.scrollLeft,
      };
    },
    typedAt: () => typed,
    composing: () => composing,
    hasFocus: () => document.activeElement === area,
  };
}

/** an editor in `parent` (it gets .noemaEditor, which the tests use): plain at once, CodeMirror as soon as build/editor.js is in */
export function createEditor(parent: HTMLElement, o: EditorOptions): CodeEditor {
  const cm = piece()?.createCmEditor(parent, o);
  const plain = cm ? null : plainEditor(parent, o);
  let impl: CodeEditor = cm ?? (plain as PlainEditor);
  let text = impl.get(),
    readOnly = false,
    label = o.label,
    marked: [number | null, 'step' | 'error'] = [null, 'step'],
    gone = false,
    wait: ReturnType<typeof setTimeout> | undefined;
  const api: CodeEditor = {
    get: () => impl.get(),
    set(t, ro, at) {
      text = t;
      readOnly = ro;
      impl.set(t, ro, at);
    },
    replace: t => {
      impl.replace(t);
    },
    insert: t => {
      impl.insert?.(t);
    },
    label(t) {
      label = t;
      impl.label(t);
    },
    mark(line, kind = 'step') {
      marked = [line, kind];
      impl.mark(line, kind);
    },
    focus: () => {
      impl.focus();
    },
    destroy() {
      gone = true;
      clearTimeout(wait);
      impl.destroy();
    },
  };
  /** the plain editor becomes CodeMirror: the text, the caret, the scroll position and the focus kept; while the learner types,
      later (S2: a swap in mid-keystroke put the caret back on line 1) */
  const swap = (p: EditorPiece, old: PlainEditor): void => {
    wait = undefined;
    if (gone || !parent.isConnected) return;
    const focused = old.hasFocus();
    const idle = Date.now() - old.typedAt();
    if (focused && (old.composing() || idle < PAUSE_MS)) {
      wait = setTimeout(
        () => {
          swap(p, old);
        },
        PAUSE_MS - Math.min(idle, PAUSE_MS) + 50,
      );
      return;
    }
    const now = old.get(),
      at = old.caret(),
      inside = focused || parent.contains(document.activeElement);
    old.destroy();
    impl = p.createCmEditor(parent, { ...o, label });
    impl.set(now, readOnly, at);
    if (now !== text) o.onChange(now);
    if (marked[0] != null) impl.mark(marked[0], marked[1]);
    if (inside) impl.focus();
  };
  if (plain)
    void loadEditor().then(p => {
      if (p) swap(p, plain);
    });
  (parent as HTMLElement & { noemaEditor?: CodeEditor }).noemaEditor = api;
  return api;
}

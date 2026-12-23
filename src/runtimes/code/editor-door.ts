/* The door to the code editor (editor.ts). CodeMirror is its own lazy piece, build/editor.js (about 550 KB), so the other
   activities never download it: an editor starts as a plain text area with line numbers, usable at once, and becomes the
   CodeMirror editor when the piece has loaded (the text, the read-only state, the label and the marked line carry over). Where
   the piece cannot load (offline before its first use, a page without it) the plain editor stays. */

export interface EditorOptions {
  readonly lang: string;
  readonly label: string;
  /** the id of the element that says how to leave the editor with the keyboard (aria-describedby) */
  readonly describedBy?: string;
  onChange(text: string): void;
  onRun(): void;
}
export interface CodeEditor {
  get(): string;
  /** puts in a text (a file, the model answer), read-only or not; the undo history starts again */
  set(text: string, readOnly: boolean): void;
  /** replaces the whole text as an edit the learner made (undo, onChange): the tests and the workshop's examples */
  replace(text: string): void;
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
const KEY = '__noemaEditorPiece';
const piece = (): EditorPiece | undefined => (globalThis as Record<string, unknown>)[KEY] as EditorPiece | undefined;

let loading: Promise<EditorPiece | null> | null = null;
/** build/editor.js once: the one-file bundle's inline copy, else the file beside build/runtimes.js; null where it cannot load */
export function loadEditor(): Promise<EditorPiece | null> {
  return (loading ??= new Promise<EditorPiece | null>(resolve => {
    const ready = piece();
    if (ready || typeof document === 'undefined') {
      resolve(ready ?? null);
      return;
    }
    const s = document.createElement('script');
    const inline = document.getElementById('noema-lazy:editor')?.textContent;
    const done = (): void => {
      const p = piece() ?? null;
      if (!p) loading = null; // tried again next time
      resolve(p);
    };
    if (inline) {
      s.textContent = inline;
      document.head.append(s);
      done();
      return;
    }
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
function plainEditor(parent: HTMLElement, o: EditorOptions): CodeEditor {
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
  let tabFocus = -1;
  const mac = /mac|iphone|ipad/i.test(typeof navigator === 'undefined' ? '' : navigator.platform);
  const lines = (): void => {
    const n = area.value.split('\n').length;
    gutter.textContent = Array.from({ length: n }, (_, i) => String(i + 1)).join('\n');
    area.rows = Math.max(6, Math.min(n + 1, 28));
  };
  area.addEventListener('scroll', () => {
    gutter.scrollTop = area.scrollTop;
  });
  area.addEventListener('input', () => {
    lines();
    o.onChange(area.value);
  });
  area.addEventListener('blur', () => {
    if (tabFocus > 0) tabFocus = -1;
  });
  area.addEventListener('keydown', e => {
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
    set(text, readOnly) {
      area.value = text;
      area.readOnly = readOnly;
      lines();
    },
    replace(text) {
      area.value = text;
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
  };
}

/** an editor in `parent` (it gets .noemaEditor, which the tests use): plain at once, CodeMirror as soon as build/editor.js is in */
export function createEditor(parent: HTMLElement, o: EditorOptions): CodeEditor {
  let impl = piece()?.createCmEditor(parent, o) ?? plainEditor(parent, o);
  let text = impl.get(),
    readOnly = false,
    label = o.label,
    marked: [number | null, 'step' | 'error'] = [null, 'step'],
    gone = false;
  const api: CodeEditor = {
    get: () => impl.get(),
    set(t, ro) {
      text = t;
      readOnly = ro;
      impl.set(t, ro);
    },
    replace: t => {
      impl.replace(t);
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
      impl.destroy();
    },
  };
  if (!piece())
    void loadEditor().then(p => {
      if (!p || gone || !parent.isConnected) return;
      const now = impl.get(),
        focused = parent.contains(document.activeElement);
      impl.destroy();
      impl = p.createCmEditor(parent, { ...o, label });
      impl.set(now, readOnly);
      if (now !== text) o.onChange(now);
      if (marked[0] != null) impl.mark(marked[0], marked[1]);
      if (focused) impl.focus();
    });
  (parent as HTMLElement & { noemaEditor?: CodeEditor }).noemaEditor = api;
  return api;
}

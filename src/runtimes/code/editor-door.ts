/* The door to the code editor (editor.ts). CodeMirror is its own lazy piece, build/editor.js (about 550 KB), so the other
   activities never download it: an editor starts as a plain text area with line numbers, usable at once, and becomes the
   CodeMirror editor when the piece has loaded (the text, the read-only state, the label and the marked line carry over). Where
   the piece cannot load (offline before its first use, a page without it) the plain editor stays. */

export interface EditorOptions {
  readonly lang: string;
  readonly label: string;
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

/** the plain editor: line numbers beside a text area (Tab indents, Shift+Tab unindents; Escape then Tab leaves) */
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
  ] as const)
    area.setAttribute(k, v);
  const wrap = document.createElement('div');
  wrap.className = 'code-plain';
  wrap.append(gutter, area);
  parent.append(wrap);
  const ind = o.lang === 'python' ? '    ' : '  ';
  let escaped = false;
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
  area.addEventListener('keyup', e => {
    escaped = e.key === 'Escape' ? true : e.key === 'Tab' ? escaped : false;
  });
  area.addEventListener('blur', () => {
    escaped = false;
  });
  area.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      o.onRun();
      return;
    }
    if (e.key !== 'Tab' || area.readOnly || e.altKey || e.ctrlKey || e.metaKey || escaped) return;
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

/* The code editor of code@1 and the code workshop (docs/INTERACTIVE_CODE.md §5): CodeMirror 6 (MIT) with the language's syntax,
   line numbers, brackets, indentation, undo, search, completion of the language's words, and a marked line (the step the
   debugger shows). Colours are classes (tok-*, @lezer/highlight's classHighlighter) that src/features/activities/ui/activities.css paints with the app's
   tokens, so light and dark themes follow. Tab indents; Escape then Tab leaves the editor (CodeMirror's own rule, which the plain
   editor of editor-door.ts copies), and the activity's hint (aria-describedby) says so. */
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { SQLite, sql } from '@codemirror/lang-sql';
import { bracketMatching, indentOnInput, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { Compartment, EditorSelection, EditorState, type Extension, StateEffect, StateField } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { classHighlighter } from '@lezer/highlight';

import { SERVER_LANGUAGES_READY } from '../../contracts/code-runner.ts';
import type { CodeEditor, EditorCaret, EditorOptions } from './editor-door.ts';

const LANGS: Readonly<Record<string, () => Extension>> = {
  python: () => python(),
  javascript: () => javascript(),
  typescript: () => javascript({ typescript: true }),
  sql: () => sql({ dialect: SQLite, upperCaseKeywords: true }),
};
const UNIT: Readonly<Record<string, string>> = { python: '    ' };
/** the languages our server runs (src/contracts/code-runner.ts SERVER_LANGUAGES_READY): no grammar here, so no Python colours */
const PLAIN: ReadonlySet<string> = new Set(SERVER_LANGUAGES_READY);

const setMark = StateEffect.define<{ line: number; kind: string } | null>();
const markField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    let d = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setMark)) continue;
      if (!e.value || e.value.line < 1 || e.value.line > tr.state.doc.lines) d = Decoration.none;
      else {
        const l = tr.state.doc.line(e.value.line);
        d = Decoration.set([Decoration.line({ class: 'code-mark-line code-mark-' + e.value.kind }).range(l.from)]);
      }
    }
    return d;
  },
  provide: f => EditorView.decorations.from(f),
});

/** a CodeMirror editor for `o.lang` in `parent`: onChange(text) after each edit, onRun on Ctrl/⌘+Enter (build/editor.js) */
export function createCmEditor(parent: HTMLElement, o: EditorOptions): CodeEditor {
  const ro = new Compartment(),
    aria = new Compartment();
  const run = keymap.of([
    {
      key: 'Mod-Enter',
      run: () => {
        o.onRun();
        return true;
      },
    },
  ]);
  let quiet = false;
  const state = (doc: string, readOnly: boolean, at?: EditorCaret): EditorState =>
    EditorState.create({
      doc,
      ...(at
        ? {
            selection: EditorSelection.single(Math.max(0, Math.min(at.anchor, doc.length)), Math.max(0, Math.min(at.head, doc.length))),
          }
        : {}),
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        history(),
        drawSelection(),
        indentOnInput(),
        indentUnit.of(UNIT[o.lang] ?? '  '),
        EditorState.tabSize.of(4),
        bracketMatching(),
        closeBrackets(),
        autocompletion({ icons: false }),
        highlightActiveLine(),
        highlightSelectionMatches(),
        syntaxHighlighting(classHighlighter),
        markField,
        // a language our server runs has no grammar in this piece: plain text (line numbers, brackets, the marked line)
        (LANGS[o.lang] ?? (PLAIN.has(o.lang) ? null : LANGS.python) ?? ((): Extension => []))(),
        run,
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...completionKeymap, indentWithTab]),
        ro.of([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
        aria.of(EditorView.contentAttributes.of({ 'aria-label': o.label })),
        EditorView.contentAttributes.of({
          ...(o.describedBy ? { 'aria-describedby': o.describedBy } : {}),
          ...(readOnly ? { 'aria-readonly': 'true' } : {}),
        }),
        EditorView.contentAttributes.of({ spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' }),
        EditorView.updateListener.of(u => {
          if (u.docChanged && !quiet) o.onChange(u.state.doc.toString());
        }),
      ],
    });
  const view = new EditorView({ state: state('', false), parent });
  view.dom.classList.add('code-cm');
  let label = o.label;
  const api: CodeEditor = {
    get: () => view.state.doc.toString(),
    set(text, readOnly, at) {
      // a new state: a fresh undo history, so putting a text in is never a step Ctrl+Z undoes
      quiet = true;
      view.setState(state(text, readOnly, at));
      view.dispatch({ effects: aria.reconfigure(EditorView.contentAttributes.of({ 'aria-label': label })) });
      quiet = false;
      if (at) {
        view.scrollDOM.scrollTop = at.top ?? 0;
        view.scrollDOM.scrollLeft = at.left ?? 0;
        // the caret stays in view (the heights CodeMirror measures may differ from the text area's)
        if (at.top == null) view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: 'nearest' }) });
      }
    },
    replace(text) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
    },
    insert(text) {
      if (view.state.readOnly) return;
      view.dispatch(view.state.replaceSelection(text), { scrollIntoView: true, userEvent: 'input' });
      view.focus();
    },
    label(text) {
      label = text;
      view.dispatch({ effects: aria.reconfigure(EditorView.contentAttributes.of({ 'aria-label': text })) });
    },
    mark(line, kind = 'step') {
      const ok = line != null && line >= 1 && line <= view.state.doc.lines;
      view.dispatch({
        effects: [
          setMark.of(ok ? { line, kind } : null),
          ...(ok ? [EditorView.scrollIntoView(view.state.doc.line(line).from, { y: 'nearest' })] : []),
        ],
      });
    },
    focus: () => {
      view.focus();
    },
    destroy: () => {
      view.destroy();
    },
  };
  return api;
}

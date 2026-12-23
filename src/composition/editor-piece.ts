/**
 * The entry of build/editor.js (tools/esbuild.mjs, kind "lazy"): the code editor of code@1 and the code workshop, CodeMirror 6
 * (src/runtimes/code/editor.ts). The editor door (src/runtimes/code/editor-door.ts) runs it the first time a code editor opens;
 * it hands the editor over on self.__noemaEditorPiece.
 */
import type { EditorPiece } from '../runtimes/code/editor-door.ts';
import { createCmEditor } from '../runtimes/code/editor.ts';

const piece: EditorPiece = Object.freeze({ createCmEditor });
(globalThis as { __noemaEditorPiece?: EditorPiece }).__noemaEditorPiece = piece;

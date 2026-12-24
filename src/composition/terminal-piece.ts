/**
 * The entry of build/terminal.js (tools/esbuild.mjs, kind "lazy"; docs/adr/072 "Phase 4b"): the terminal on the screen of a
 * terminal task (tool-task@1 with terminal@1), xterm.js 6 with its fit add-on (both MIT, pinned in package.json). It is the
 * biggest piece of the terminal (about 340 KB) and only a terminal task needs it: build/tools.js loads it the first time one
 * opens its terminal (src/composition/tools-piece.ts), never before. Its styles are xterm's own, put into the page once as a
 * <style>. It hands itself over on globalThis.__noemaTerminalPiece.
 */
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import css from '@xterm/xterm/css/xterm.css' with { type: 'text' };
import type { TerminalScreen, TerminalView } from '../runtimes/types.ts';

const STYLE_ID = 'noema-xterm-css';

export const terminalPiece: TerminalScreen = Object.freeze({
  mount(box: HTMLElement, o: { readonly label: string }): TerminalView {
    const doc = box.ownerDocument;
    if (!doc.getElementById(STYLE_ID)) {
      const el = doc.createElement('style');
      el.id = STYLE_ID;
      el.textContent = css;
      doc.head.append(el);
    }
    const cs = doc.defaultView?.getComputedStyle(box);
    const term = new Terminal({
      cursorBlink: true,
      convertEol: false,
      scrollback: 2000,
      fontSize: 14,
      fontFamily: cs?.getPropertyValue('--tt-mono').trim() || 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      // the page's own colours where it has them (light and dark), xterm's dark default otherwise
      theme: {
        background: cs?.getPropertyValue('--tt-term-bg').trim() || '#1d232b',
        foreground: cs?.getPropertyValue('--tt-term-fg').trim() || '#d7dde4',
        cursor: cs?.getPropertyValue('--tt-term-fg').trim() || '#d7dde4',
      },
      screenReaderMode: false,
      allowProposedApi: false,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(box);
    term.textarea?.setAttribute('aria-label', o.label);
    const enc = new TextEncoder();
    const resizeListeners: ((cols: number, rows: number) => void)[] = [];
    term.onResize(({ cols, rows }) => {
      for (const l of resizeListeners) l(cols, rows);
    });
    const doFit = (): { cols: number; rows: number } => {
      try {
        fit.fit();
      } catch {
        // a box with no size yet (hidden): the size it had, and the next fit sizes it
        return { cols: term.cols, rows: term.rows };
      }
      return { cols: term.cols, rows: term.rows };
    };
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => doFit()) : null;
    ro?.observe(box);
    return {
      write: bytes => {
        term.write(typeof bytes === 'string' ? enc.encode(bytes) : bytes);
      },
      onData: l => {
        term.onData(l);
      },
      onResize: l => {
        resizeListeners.push(l);
      },
      fit: doFit,
      paste: text => {
        term.paste(text);
      },
      focus: () => {
        term.focus();
      },
      clear: () => {
        term.reset();
      },
      dispose: () => {
        ro?.disconnect();
        term.dispose();
      },
    };
  },
});
(globalThis as { __noemaTerminalPiece?: TerminalScreen }).__noemaTerminalPiece = terminalPiece;

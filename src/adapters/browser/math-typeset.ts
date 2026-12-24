/**
 * Math typesetting with KaTeX's auto-render (the page's vendor script, window.renderMathInElement): only for a subject
 * with features.math. `watch(root)` typesets what is there and every element added later (a page drawn, a reply of the
 * tutor), in one pass per burst of changes; code, inputs and what KaTeX drew already are left alone.
 */
import type { ErrorReporter } from '../../ports/error-reporter.ts';

type Render = (root: Element, options: unknown) => void;

const OPTIONS = {
  delimiters: [
    { left: '$$', right: '$$', display: true },
    { left: '\\[', right: '\\]', display: true },
    { left: '\\(', right: '\\)', display: false },
    { left: '$', right: '$', display: false },
  ],
  ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code', 'option', 'input'],
  ignoredClasses: ['pre', 'diagram', 'codelines', 'katex'],
  throwOnError: false,
};
const SETTLE_MS = 30;

const renderer = (): Render | null => {
  const r = (globalThis as { renderMathInElement?: unknown }).renderMathInElement;
  return typeof r === 'function' ? (r as Render) : null;
};

export function mathTypesetter(errors: ErrorReporter): {
  available(): boolean;
  typeset(root: Element): void;
  watch(root: Element): () => void;
} {
  function typeset(root: Element): void {
    const render = renderer();
    if (!render) return;
    try {
      render(root, OPTIONS);
    } catch (e) {
      errors.report(e, { where: 'engine.math.render', severity: 'warning' });
    }
  }
  return {
    available: () => renderer() !== null,
    typeset,
    watch(root) {
      if (!renderer()) return () => undefined;
      let pend = new Set<Element>(),
        timer: ReturnType<typeof setTimeout> | undefined;
      const mo = new MutationObserver(ms => {
        for (const m of ms) for (const n of m.addedNodes) if (n instanceof Element && !n.closest('.katex')) pend.add(n);
        clearTimeout(timer);
        timer = setTimeout(() => {
          const nodes = [...pend];
          pend = new Set();
          for (const n of nodes) if (n.isConnected) typeset(n);
        }, SETTLE_MS);
      });
      mo.observe(root, { childList: true, subtree: true });
      typeset(root);
      return () => {
        mo.disconnect();
        clearTimeout(timer);
      };
    },
  };
}

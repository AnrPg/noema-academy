/** a stylesheet imported as its text (esbuild: `import css from './x.css' with { type: 'text' }`): tool-task@1's styles, put
    into the page by build/tools.js the first time a task or Settings › Linked tools is drawn (src/composition/tools-piece.ts) */
declare module '*.css' {
  const text: string;
  export default text;
}

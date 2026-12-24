/* Text files bundled as strings (tools/esbuild.mjs: loader ".md" = text). */
declare module '*.md' {
  const text: string;
  export default text;
}

/* code@1 and the code workshop, server languages (docs/INTERACTIVE_CODE.md "The server runner: the screens"): the first error of a
   compiler's message, with its file and line where the message says them, so the editor marks that line and the console offers
   "Go to line N". The formats read: Go (`./main.go:7:13: undefined: x`), GCC and Clang for C and C++ (`main.c:5:3: error: …`),
   rustc (`error[E0425]: …` then ` --> main.rs:3:5`) and javac (`Main.java:3: error: …`). A message in another form gives no
   place: the console then shows the compiler's text as it is. Pure: no DOM. */

/** where a compiler says the first error is */
export interface CompileError {
  readonly message: string;
  readonly file?: string;
  readonly line?: number;
  readonly col?: number;
}

/** a file name as the job had it: the image compiles in /work (or a folder of /tmp), the compiler may print that path */
export function jobPath(raw: string): string {
  return raw
    .trim()
    .replace(/^\.\//, '')
    .replace(/^\/work\//, '')
    .replace(/^\/tmp\/[^/]+\//, '');
}

const num = (s: string | undefined): number | undefined => {
  const n = Number(s);
  return s !== undefined && Number.isInteger(n) && n > 0 ? n : undefined;
};
const at = (message: string, file?: string, line?: string, col?: string): CompileError => {
  const l = num(line),
    c = num(col);
  return {
    message: message.trim(),
    ...(file ? { file: jobPath(file) } : {}),
    ...(l !== undefined ? { line: l } : {}),
    ...(c !== undefined ? { col: c } : {}),
  };
};
const lines = (stderr: string): string[] => stderr.replace(/\r\n?/g, '\n').split('\n');

/** go build / go vet: `./main.go:7:13: undefined: fmt.Prinln` (the `# command-line-arguments` line before it is the package's) */
export function goError(stderr: string): CompileError | null {
  for (const l of lines(stderr)) {
    const m = /^\s*((?:\.{0,2}\/)?[\w./-]+\.go):(\d+)(?::(\d+))?:\s+(.+)$/.exec(l);
    if (m) return at(m[4] ?? '', m[1], m[2], m[3]);
  }
  return null;
}

/** GCC and Clang: `main.c:5:3: error: expected ';' before 'return'` (warnings and the "In function" lines are passed over) */
export function gccError(stderr: string): CompileError | null {
  for (const l of lines(stderr)) {
    const m = /^\s*([\w./-]+\.(?:c|cc|cpp|cxx|h|hh|hpp)):(\d+)(?::(\d+))?:\s+(?:fatal\s+)?error:\s+(.+)$/.exec(l);
    if (m) return at(m[4] ?? '', m[1], m[2], m[3]);
  }
  // a linker's error has no line: `undefined reference to 'foo'` (main.c's object, or collect2)
  const link = lines(stderr).find(l => /undefined reference to|ld returned/.test(l));
  return link ? at(link) : null;
}

/** rustc: `error[E0425]: cannot find value `x` in this scope` and, on a line after it, ` --> main.rs:3:5` */
export function rustError(stderr: string): CompileError | null {
  const all = lines(stderr);
  for (let i = 0; i < all.length; i++) {
    const m = /^error(?:\[E\d+\])?:\s+(.+)$/.exec(all[i] ?? '');
    if (!m || /^aborting due to|^could not compile/.test(m[1] ?? '')) continue;
    for (let j = i + 1; j < Math.min(all.length, i + 6); j++) {
      const w = /^\s*-->\s+(.+?):(\d+):(\d+)\s*$/.exec(all[j] ?? '');
      if (w) return at(m[1] ?? '', w[1], w[2], w[3]);
      if (/^error/.test(all[j] ?? '')) break;
    }
    return at(m[1] ?? '');
  }
  return null;
}

/** javac: `Main.java:3: error: ';' expected` (the line of code and the caret under it follow) */
export function javaError(stderr: string): CompileError | null {
  for (const l of lines(stderr)) {
    const m = /^\s*([\w./-]+\.java):(\d+):\s+error:\s+(.+)$/.exec(l);
    if (m) return at(m[3] ?? '', m[1], m[2]);
  }
  return null;
}

/** the first error of a compile step's stderr in the language's format, or null (another format, or nothing said) */
export function compileError(language: string, stderr: string): CompileError | null {
  if (!stderr.trim()) return null;
  switch (language) {
    case 'go':
      return goError(stderr);
    case 'c':
    case 'cpp':
      return gccError(stderr);
    case 'rust':
      return rustError(stderr);
    case 'java':
      return javaError(stderr);
    default:
      return null;
  }
}

/* The bridge between the legacy adapter and the older course runtime holds together (P2 of the redesign): every name
   engine/lang/99zz_rt.js hands over is defined at the top of engine/lang/*.js (the files are one function once built,
   tools/build.py → engine/langui.js), and every name the adapter reads of the runtime — a member of LegacyLangRuntime
   (runtime.ts and the groups' augmentations), of a group's narrower runtime interface (…Runtime extends it), or a plain
   `rt.<name>` in a module — is handed over. A group that deletes an old function another group still reads fails here,
   not in a browser. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import ts from 'typescript';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const LANG = join(ROOT, 'engine', 'lang');
const ADAPTER = join(ROOT, 'src', 'adapters', 'lang-legacy');

const parse = (file: string): ts.SourceFile =>
  ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS,
  );

/** The top-level names of engine/lang/*.js: functions, classes, variables (destructuring too). */
function topLevel(): Map<string, string> {
  const out = new Map<string, string>();
  const bind = (n: ts.BindingName, f: string): void => {
    if (ts.isIdentifier(n)) out.set(n.text, f);
    else for (const e of n.elements) if (!ts.isOmittedExpression(e)) bind(e.name, f);
  };
  for (const f of readdirSync(LANG).filter(x => x.endsWith('.js'))) {
    for (const st of parse(join(LANG, f)).statements) {
      if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name) out.set(st.name.text, f);
      else if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) bind(d.name, f);
    }
  }
  return out;
}

/** The names in window.NoemaLangUI.rt = Object.freeze({ … }) of 99zz_rt.js. */
function handedOver(): string[] {
  const names: string[] = [];
  const visit = (n: ts.Node): void => {
    if (
      ts.isCallExpression(n) &&
      n.expression.getText() === 'Object.freeze' &&
      ts.isBinaryExpression(n.parent) &&
      n.parent.left.getText() === 'window.NoemaLangUI.rt'
    ) {
      const o = n.arguments[0];
      if (o && ts.isObjectLiteralExpression(o))
        for (const p of o.properties) if (ts.isShorthandPropertyAssignment(p) || ts.isPropertyAssignment(p)) names.push(p.name.getText());
    }
    ts.forEachChild(n, visit);
  };
  visit(parse(join(LANG, '99zz_rt.js')));
  return names;
}

/** What the adapter reads of the runtime: name → the modules that read it. */
function read(): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const add = (name: string, f: string): void => {
    let s = out.get(name);
    if (!s) out.set(name, (s = new Set()));
    s.add(f);
  };
  for (const f of readdirSync(ADAPTER).filter(x => x.endsWith('.ts') && !x.endsWith('.test.ts'))) {
    const file = join(ADAPTER, f),
      src = parse(file);
    const visit = (n: ts.Node): void => {
      if (ts.isInterfaceDeclaration(n) && /^(LegacyLangRuntime|\w+Runtime)$/.test(n.name.text))
        for (const m of n.members) if (m.name) add(m.name.getText(src), f);
      if (ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'rt') add(n.name.text, f);
      ts.forEachChild(n, visit);
    };
    visit(src);
  }
  return out;
}

describe('the older course runtime as the legacy adapter reads it', () => {
  const defined = topLevel(),
    names = handedOver();

  test('99zz_rt.js hands over each name once, and each is defined in engine/lang', () => {
    assert.ok(names.length > 50, 'the list of 99zz_rt.js is read');
    assert.deepEqual(
      names.filter((n, i) => names.indexOf(n) !== i),
      [],
      'a name handed over twice',
    );
    assert.deepEqual(
      names.filter(n => !defined.has(n)),
      [],
      'handed over by 99zz_rt.js but defined in no file of engine/lang',
    );
  });

  test('every name the adapter reads of the runtime is handed over', () => {
    const over = new Set(names);
    const missing = [...read()].filter(([n]) => !over.has(n)).map(([n, fs]) => `${n} (${[...fs].join(', ')})`);
    assert.deepEqual(missing, [], 'read by the adapter (rt.<name>, or a member of a runtime interface) but not in 99zz_rt.js');
  });
});

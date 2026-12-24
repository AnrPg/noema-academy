/**
 * Translation of the explanation facades (D19, docs/language-packs.md §3): chunks for Claude (instructions, the locale's
 * glossary from i18n/glossary/, the items to translate) and merging the answers ({address: text}) into the facade with the
 * master's hash. The one source of `tools/lang_facade.py task` and `merge`.
 */
import { basename, join, type CourseTree } from './course-tree.ts';
import {
  collect,
  courseLangs,
  type FacadeEnv,
  facadeFile,
  type FacadeText,
  type FacadeTree,
  forLocale,
  loadFacade,
  type Registry,
  tierOf,
  writeManifest,
  wjsonText,
} from './facade-course.ts';
import { namesOf } from './facade-lint.ts';
import { localeLang, textHash } from './facade-text.ts';
import { isObj, type Obj, plen, pyStrip } from './py.ts';

const REGISTER: Readonly<Record<string, string>> = {
  el: 'εσύ',
  ru: 'ты',
  fr: 'tu',
  de: 'du',
  it: 'tu',
  es: 'tú',
  pt: 'tu (pt-PT)',
  sq: 'ti',
  hi: 'आप',
  ja: 'です/ます',
  zh: '你',
  tr: 'sen',
  ar: 'أنت (Modern Standard Arabic, gender-neutral phrasing where possible)',
  en: 'you',
};
const TYPOGRAPHY: Readonly<Record<string, string>> = {
  fr: 'a narrow no-break space (U+202F) before ? ! : ; and « » quotes',
  el: '; as the question mark and « » quotes',
  ru: '« » quotes',
  de: '„…“ quotes',
  es: '¿…? ¡…! and « » or “ ” quotes',
  it: '« » or “ ” quotes',
  pt: '« » or “ ” quotes',
  sq: '“ ” or « » quotes',
  ja: '「」 quotes, full-width punctuation',
  zh: '“ ” quotes, full-width punctuation',
  ar: 'Arabic punctuation (، ؛ ؟)',
  hi: 'the danda । at sentence end is optional; standard Latin punctuation is fine',
  tr: '“ ” or « » quotes; keep dotted/dotless i (İ i / I ı) exactly',
};

/** The rows of a CSV text (Python's csv module, excel dialect) */
export function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    field = '',
    q = false,
    any = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    if (q) {
      if (c === '"') {
        if (text.charAt(i + 1) === '"') {
          field += '"';
          i++;
        } else q = false;
      } else field += c;
      continue;
    }
    if (c === '"' && field === '') {
      q = true;
      any = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
      any = true;
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text.charAt(i + 1) === '\n') i++;
      if (any || field) row.push(field);
      rows.push(row);
      row = [];
      field = '';
      any = false;
    } else {
      field += c;
      any = true;
    }
  }
  if (any || field) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}
/** csv.DictReader: the first row names the columns; empty rows are skipped */
export function csvDicts(text: string): Record<string, string | undefined>[] {
  const rows = csvRows(text).filter(r => r.length);
  const head = rows[0] ?? [];
  return rows.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

/** [[source, target, comment]] of the locale's glossary (reviewed, then drafts) */
export function glossary(tree: CourseTree, env: FacadeEnv, loc: string): [string, string, string][] {
  const rows: [string, string, string][] = [];
  for (const p of [join(env.glossary, loc + '.csv'), join(env.glossary, 'drafts', loc + '.csv')]) {
    const raw = tree.read(p);
    if (raw === null) continue;
    for (const r of csvDicts(raw))
      if (r.source && r.target && !rows.some(x => x[0] === r.source))
        rows.push([r.source, r.target, r.developer_comments || r.description || '']); // Weblate's column name; older files: description
  }
  return rows;
}

export function taskInstructions(tree: CourseTree, env: FacadeEnv, loc: string, courseLangsNames: string): string {
  const lang = localeLang(loc);
  const name = namesOf(tree, env, 'en').get(lang) ?? lang;
  return [
    `You translate the explanation texts of the language course into ${name} (${loc}) — the language its learners speak natively (D19, docs/language-packs.md). ` +
      `The course teaches ${courseLangsNames}; the master texts are written in English only as a vehicle.`,
    '1. Translate and adapt: natural, idiomatic, concise; the way a good teacher who is a native speaker would explain it. ' +
      `Address the learner with ${REGISTER[lang] ?? 'the usual informal form'}. Typography: ${TYPOGRAPHY[lang] ?? 'the locale’s usual quotes and punctuation'}.`,
    '2. Target-language words stay byte-identical: Arabic, Hebrew, Chinese characters, German forms, transliterations, pinyin, *-marked wrong forms, numbers, ' +
      'the order of examples. Do not add, drop or change any of them.',
    '3. kind "gloss": a short translation of a meaning or a label (keep the parenthesised target words). kind "prose": an explanation. ' +
      'kind "mixed": a table cell / quiz option mixing target-language forms with labels — translate ONLY the label parts; a cell that is entirely target language stays as it is.',
    `4. No language outside the course is a reference point. Never add English (or any other language) to a text; where the English master explains through ` +
      `English grammar (“no ‘do’”, “-ing form”, “is not ‘the’”), say what the course language does in its own terms. ${name} may be named only in the notes for “${lang}”.`,
    `5. Notes (items with "for"): a note for “${lang}” speaks to a native ${name} speaker — adapt it freely and give its examples in ${name} (in its own script); ` +
      'a type / branch note (type:…, branch:…) names no language at all; a note for another language (the folded section “From other languages”, R1) ' +
      "is translated faithfully and keeps that language's examples byte-identical.",
    '6. Use the glossary for the app’s terms. Keep the markup exactly (R2): line breaks, blank lines between paragraphs, "- " and "1. " list items, ' +
      '**bold**, *italic*, "→ " example lines, and ·, ‹ ›, ___ where they are.',
    '7. Answer with ONE JSON object {"<address>": "<translated text>"} containing every address of "items" and nothing else. ' +
      `Then save it and run: python3 tools/lang_facade.py merge <course> --locale ${loc} <answers.json> && python3 tools/lang_facade.py parity <course> --locale ${loc}`,
  ].join('\n');
}

/** → [[file, items, chars]] written, and the number of texts to translate */
export function makeTasks(
  tree: FacadeTree,
  env: FacadeEnv,
  course: string,
  loc: string,
  reg: Registry,
  tiers: ReadonlySet<number>,
  only: string | null = null,
  maxChars = 12000,
  out0: string | null = null,
): [[string, number, number][], number] {
  const { texts } = collect(tree, course, reg);
  const want = forLocale(texts, loc).filter(t => tiers.has(tierOf(t, loc)));
  const { entries } = loadFacade(tree, course, loc, texts);
  let todo = want.filter(t => !(entries.get(t.addr) && entries.get(t.addr)?.src === textHash(t.text)));
  if (only)
    todo = todo.filter(
      t =>
        t.facade[1] === only || `${t.facade[0].slice(0, 2)}:${t.facade[1]}` === only || (only === 'typology' && t.facade[0] === 'typology'),
    );
  const groups = new Map<string, FacadeText[]>();
  for (const t of todo) {
    const k = JSON.stringify(t.facade);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)?.push(t);
  }
  const out = out0 || join(course, 'facades', loc, 'tasks');
  tree.mkdir(out);
  const langs = courseLangs(tree, course),
    en = namesOf(tree, env, 'en');
  const ins = taskInstructions(tree, env, loc, langs.map(L => en.get(L) ?? L).join(', '));
  const gl = glossary(tree, env, loc),
    written: [string, number, number][] = [];
  const tierList = [...tiers].sort((a, b) => a - b);
  for (const ts of groups.values()) {
    const [scope, name] = ts[0]?.facade ?? ['', ''];
    let chunk: FacadeText[] = [],
      size = 0,
      k = 0;
    const flush = (): void => {
      if (!chunk.length) return;
      k += 1;
      const fn = join(out, `${loc}-t${tierList.join('')}-${scope.slice(0, 2)}-${name}-${String(k).padStart(3, '0')}.json`);
      const items = chunk.map(t => {
        const it: Obj = { a: t.addr, kind: t.kind, tier: t.tier, text: t.text };
        if (t.note) (it as Record<string, unknown>).for = t.for;
        if (t.L) (it as Record<string, unknown>).lang = t.L;
        return it;
      });
      const doc = {
        format: 'noema.langfacade.task/v1',
        course: basename(tree.abs(course)),
        locale: loc,
        tiers: tierList,
        facade: `${scope}:${name}`,
        chunk: k,
        instructions: ins,
        glossary: gl,
        items,
      };
      tree.write(fn, wjsonText(doc));
      written.push([fn, chunk.length, size]);
      chunk = [];
      size = 0;
    };
    for (const t of ts) {
      if (chunk.length && size + plen(t.text) > maxChars) flush();
      chunk.push(t);
      size += plen(t.text);
    }
    flush();
  }
  return [written, todo.length];
}

/** Merge answer files ({address: text} or {items: {…}}) into the locale facade → [merged, refused]. */
export function merge(
  tree: FacadeTree,
  course: string,
  loc: string,
  answerFiles: readonly string[],
  reg: Registry,
  now: Date,
  by = 'claude',
): [number, string[]] {
  const { texts } = collect(tree, course, reg);
  const byAddr = new Map(texts.map(t => [t.addr, t]));
  const files = new Map<string, Record<string, unknown>>(),
    bad: string[] = [];
  let n = 0;
  for (const af of answerFiles) {
    let ans = JSON.parse(tree.read(af) ?? 'null') as unknown;
    if (isObj(ans) && 'items' in ans && isObj(ans.items)) ans = ans.items;
    for (const [a, v] of Object.entries(isObj(ans) ? ans : {})) {
      const t = byAddr.get(a);
      if (!t) {
        bad.push(`${a}: not an address of the master`);
        continue;
      }
      const txt = isObj(v) ? v.t : v;
      if (typeof txt !== 'string' || !pyStrip(txt)) {
        bad.push(`${a}: empty`);
        continue;
      }
      const p = facadeFile(tree, course, loc, t.facade[0], t.facade[1]);
      if (!files.has(p)) {
        const raw = tree.read(p);
        const d = raw === null ? {} : (JSON.parse(raw) as unknown);
        files.set(p, isObj(d) ? { ...d } : {});
      }
      const d = files.get(p) ?? {};
      d[a] = { t: txt, src: isObj(v) ? ('src' in v ? v.src : textHash(t.text)) : textHash(t.text), by };
      n += 1;
    }
  }
  const order = new Map(texts.map((t, i) => [t.addr, i]));
  for (const [p, d] of files) {
    const sortedD = Object.fromEntries(Object.entries(d).sort((x, y) => (order.get(x[0]) ?? 1 << 30) - (order.get(y[0]) ?? 1 << 30)));
    tree.write(p, wjsonText(sortedD));
  }
  const { entries, man } = loadFacade(tree, course, loc, texts);
  writeManifest(tree, course, loc, forLocale(texts, loc), entries, man && 'status' in man ? man.status : 'draft', ['*'], now);
  return [n, bad];
}

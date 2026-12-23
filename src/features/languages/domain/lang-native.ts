/**
 * The learner's languages (engine/langcore.js, D16, D18, D19, R1, R2): what is new and what is familiar in a language for a
 * learner, computed from the shared typological profiles (never written from one point of view); the native language and the
 * languages spoken at C1 / C2; the comparison notes a learner sees and in which sections; the Markdown subset of a note; the
 * explanation locale; the rule every AI prompt gets. Pure: the app passes the account's a:settings.native and settings.knows.
 */
import { textOf } from '../../../kernel/text.ts';
import { lcX } from './lang-text.ts';
import type { Course, KnownLang, Learner, Phenomenon, World, WorldLanguage } from './lang-types.ts';

type KnowsEntry = Exclude<KnownLang, string>;
const asEntry = (x: KnownLang, level?: string): KnowsEntry => (typeof x === 'string' ? (level ? { code: x, level } : { code: x }) : x);

/** A language profile (a world language's, or the prototype of a family or a type) as a learner knows it. */
export interface LearnerProfile {
  code?: string | undefined;
  name?: string | undefined;
  typology?: string | undefined;
  family?: string | null | undefined;
  values: Record<string, string>;
  inferred?: string;
  level: string;
  [k: string]: unknown;
}

/** The learner's languages (D18): settings.knows = [{code | name, level, type?, family?}] → the ones that decide what is familiar
 *  (native, C1, C2) as profiles; a language without a profile gets the prototype of its family, else of its type. */
export function learnerProfiles(C: Course, knows: readonly KnownLang[] | null | undefined): LearnerProfile[] {
  const W = C.data.world;
  if (!W) return [];
  const prof = Object.fromEntries(W.languages.map(l => [l.code, l]));
  const out: LearnerProfile[] = [];
  for (const k of (knows || []).map(x => asEntry(x, 'native'))) {
    if (!['native', 'C2', 'C1'].includes(k.level || 'native')) continue; // R1: C1 and C2 work the same
    const known = k.code ? prof[k.code] : undefined;
    if (known) {
      out.push({ ...known, level: k.level || 'native' });
      continue;
    }
    const p = prototype(C, k.family ? { family: k.family } : null) || prototype(C, k.type ? { typology: k.type } : null);
    if (p)
      out.push({
        code: k.code || k.name,
        name: k.name || k.code,
        typology: k.type || p.typology,
        family: k.family || p.family,
        values: p.values,
        inferred: k.family && prototype(C, { family: k.family }) ? 'family' : 'type',
        level: k.level || 'native',
      });
  }
  return out;
}

/** The prototype of a family or a type: the majority value of every feature among its profiled languages. */
export function prototype(
  C: Course,
  by: Readonly<Record<string, string>> | null,
): { typology: string | undefined; family: string | null; values: Record<string, string> } | null {
  const W = C.data.world;
  if (!W || !by) return null;
  const first = Object.entries(by)[0];
  if (!first) return null;
  const [k, val] = first,
    ls = W.languages.filter(l => l[k] === val);
  const l0 = ls[0];
  if (!l0) return null;
  const values: Record<string, string> = {};
  for (const f of W.features) {
    const n: Record<string, number> = {};
    for (const l of ls) {
      const v = l.values[f.id];
      if (v && v !== 'unknown') n[v] = (n[v] || 0) + 1;
    }
    const best = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
    values[f.id] = best ? best[0] : 'unknown';
  }
  return { typology: k === 'typology' ? val : l0.typology, family: k === 'family' ? val : null, values };
}

/** Is a set of typological tags familiar to the learner? → the languages (names) that have every value, or [] */
export function familiarFrom(
  C: Course,
  tags: readonly { feature: string; value: string }[] | null | undefined,
  knows: readonly KnownLang[] | null | undefined,
): (string | undefined)[] {
  const ps = learnerProfiles(C, knows);
  if (!tags?.length || !ps.length) return [];
  const from = ps.filter(p => tags.every(t => p.values[t.feature] === t.value));
  return from.map(p => p.name || p.code);
}

/** The comparison notes a learner sees (D18): those for one of their languages, its family or its type (any level). */
export function notesFor<N extends { for?: unknown }>(
  C: Course,
  notes: readonly N[] | null | undefined,
  knows: readonly KnownLang[] | null | undefined,
): N[] {
  const W = C.data.world,
    prof: Record<string, WorldLanguage | undefined> = W ? Object.fromEntries(W.languages.map(l => [l.code, l])) : {};
  const ks = (knows || []).map(x => asEntry(x));
  const keys = new Set(
    ks.flatMap(k => {
      const p = k.code ? prof[k.code] : undefined;
      return [
        k.code,
        k.type && 'type:' + k.type,
        k.family && 'family:' + k.family,
        p && 'type:' + String(p.typology),
        p && 'family:' + String(p.family),
      ].filter(Boolean);
    }),
  );
  return (notes || []).filter(n => keys.has(n.for as string));
}

export interface LearnerView {
  knownProfiles: (string | undefined)[];
  unknownLangs: string[];
  new: { p: Phenomenon; notes: { feature: string; title: string | undefined; value: string; note: string }[] }[];
  familiar: { p: Phenomenon; from: (string | undefined)[] }[];
}
/** D16 — what is new and what is familiar in a language for a learner who knows `knows` (language codes), computed from the
 *  shared typological profiles, never written from one point of view. → {knownProfiles, unknownLangs, new: [{p, notes}], familiar: [{p, from}]} */
export function forLearner(C: Course, code: string, knows: readonly KnownLang[] | null | undefined): LearnerView | null {
  const W: World | undefined = C.data.world;
  if (!W) return null;
  const feat = Object.fromEntries(W.features.map(f => [f.id, f]));
  const ps = learnerProfiles(C, knows).filter(p => p.code !== code),
    prof = Object.fromEntries(ps.map(p => [String(p.code), p]));
  const mine = ps.map(p => p.code),
    unknownLangs = (knows || [])
      .map(x => (typeof x === 'string' ? x : x.code || x.name))
      .filter((k): k is string => !!k && !prof[k] && !W.languages.find(l => l.code === k));
  const out: LearnerView = { knownProfiles: mine, unknownLangs, new: [], familiar: [] };
  for (const p of W.phenomena[code] || []) {
    const tags = (p.typology || []).filter(t => feat[t.feature]);
    if (!tags.length) continue;
    if (p.specific) {
      // the tags only approximate it: familiar only to speakers of the languages that really have it
      const from = mine.filter(k => (p.alsoIn || []).includes(String(k)));
      if (from.length) out.familiar.push({ p, from });
      else
        out.new.push({
          p,
          notes: p.alsoNote ? [{ feature: '', title: lcX('lc.expl.specificToLanguage'), value: '', note: p.alsoNote }] : [],
        });
      continue;
    }
    const from = new Set<string | undefined>(),
      notes: LearnerView['new'][number]['notes'] = [];
    let familiar = true;
    for (const t of tags) {
      const has = mine.filter(k => prof[String(k)]?.values[t.feature] === t.value);
      if (has.length)
        has.forEach(k => {
          from.add(k);
        });
      else {
        familiar = false;
        const f = feat[t.feature];
        if (f)
          notes.push({
            feature: f.id,
            title: f.title,
            value: f.values.find(v => v.id === t.value)?.title || t.value,
            note: f.learnerNote || '',
          });
      }
    }
    if (familiar && mine.length) out.familiar.push({ p, from: [...from] });
    else out.new.push({ p, notes });
  }
  return out;
}

/* ---------- D19 — taught through the learner's native language (docs/language-packs.md §2.2, §3) ---------- */
/** The supported natives = the UI locales (docs/i18n.md §2), as language codes. */
export const SUPPORTED_NATIVES = ['en', 'el', 'ru', 'fr', 'ar', 'de', 'hi', 'zh', 'ja', 'it', 'es', 'sq', 'pt', 'tr'];
const baseLang = (t: unknown): string =>
  textOf(t || '')
    .toLowerCase()
    .split(/[-_]/)[0] ?? '';

export interface Native {
  code?: string;
  name: string | null | undefined;
  type: string | null;
  family: string | null;
  branch: string | null;
  supported: boolean;
}
/** The learner's native language, completed from the world profiles → {code?, name, type, family, branch, supported} or null.
 *  native: a:settings.native ({code} | {name, type, family, branch}); without it the first settings.knows entry at level native. */
export function nativeOf(
  C: Course | null | undefined,
  native: KnowsEntry | null | undefined,
  knows?: readonly KnownLang[] | null,
): Native | null {
  let n: KnowsEntry | null = native && (native.code || native.name) ? native : null;
  if (!n) n = (knows || []).map(x => asEntry(x, 'native')).find(x => (x.code || x.name) && (x.level || 'native') === 'native') || null;
  if (!n) return null;
  const code = n.code ? n.code.toLowerCase() : null,
    prof = code ? (C?.data.world?.languages || []).find(l => l.code === code) : null;
  return {
    ...(code ? { code } : {}),
    name: n.name || prof?.name || code,
    type: n.type || prof?.typology || null,
    family: n.family || prof?.family || null,
    branch: n.branch || prof?.branch || null,
    supported: !!code && SUPPORTED_NATIVES.includes(baseLang(code)),
  };
}
/** The native language as a settings.knows entry (what learnerProfiles / familiarFrom / forLearner / knownLinks read): [] when unknown. */
export const nativeKnows = (native: Native | null | undefined): KnowsEntry[] =>
  native
    ? [
        {
          ...(native.code ? { code: native.code } : { name: native.name ?? undefined }),
          ...(native.type ? { type: native.type } : {}),
          ...(native.family ? { family: native.family } : {}),
          level: 'native',
        } as KnowsEntry,
      ]
    : [];

/** R1: the languages the learner speaks at C1 or C2 (settings.knows, C1 and C2 alike), in the order they listed them, without the
 *  native one → [{code?, name?, level}] (a language typed by name keeps its name). */
export function speaksOf(
  knows: readonly KnownLang[] | null | undefined,
  native: { code?: string | undefined } | null | undefined,
): { code?: string; name?: string; level: string }[] {
  const nat = native && native.code ? baseLang(native.code) : null,
    out: { code?: string; name?: string; level: string }[] = [],
    seen = new Set<string>();
  for (const k0 of knows || []) {
    const k = typeof k0 === 'string' ? null : k0;
    if (!k || !['C1', 'C2'].includes((k.level || '').toUpperCase())) continue;
    const code = k.code ? baseLang(k.code) : null,
      id = code || k.name;
    if (!id || id === nat || seen.has(id)) continue;
    seen.add(id);
    out.push({ ...(code ? { code } : { name: k.name as string }), level: String(k.level).toUpperCase() });
  }
  return out;
}

/** A comparison note (R1): for whom (a language code, type:/family:/branch: a group, or a name), its text, written by AI or not. */
export interface ContrastNote {
  for?: string;
  text?: unknown;
  ai?: boolean;
  [k: string]: unknown;
}
export interface SeeAlso {
  lang: string;
  [k: string]: unknown;
}
export interface ContrastGroup {
  for: string;
  lang: string | null;
  kind: string;
  notes: ContrastNote[];
  [k: string]: unknown;
}
export interface ContrastSections {
  yours: ContrastGroup[];
  learning: ContrastGroup[];
  others: ContrastGroup[];
}
/** The comparison notes a learner sees (§2.2, R1), in three sections, each a list of groups {for, lang, kind, notes, …} shown under
 *  the heading of their language (or group):
 *  · yours — “From your languages”: the native language first (its own notes; else — a language without notes on this place —
 *    the notes of its branch ▸ family ▸ type, once, at its place: group.via = the key used), then each C1 / C2 language in the
 *    learner's order (its notes; nothing for one without);
 *  · learning — “Among the languages you are learning”: the other course languages the learner studies (D10: the notes whose
 *    `for` is one of them, and opts.seeAlso [{lang, fn, note}] links to them), in the order given;
 *  · others — “From other languages” (folded by the app): every other note — other languages (the supported natives first, in
 *    SUPPORTED_NATIVES order, then the rest in their order), then the type ▸ branch ▸ family notes not shown above — and the
 *    seeAlso links to course languages the learner does not study.
 *  Notes for the language on screen (opts.page) are never shown. Notes the learner had Claude / Gemini write (ai: true) join their
 *  language's group. native: as nativeOf returns it (null: no “yours” section); opts: {speaks: speaksOf(…) or codes, learning:
 *  [course codes the learner studies], page: the language on screen, seeAlso}. Group kind: lang | type | branch | family | name. */
export function contrastFor(
  notes: readonly (ContrastNote | null | undefined)[] | null | undefined,
  native: Pick<Native, 'code' | 'name' | 'branch' | 'family' | 'type'> | null | undefined,
  {
    speaks = [],
    learning = [],
    page = null,
    seeAlso = [],
  }: {
    speaks?: readonly (string | { code?: string; name?: string; level?: string } | null)[] | null;
    learning?: readonly string[] | null;
    page?: string | null;
    seeAlso?: readonly (SeeAlso | null)[] | null;
  } = {},
): ContrastSections {
  const list = (notes || []).filter((n): n is ContrastNote & { for: string } => !!n && !!n.for && n.text != null),
    out: ContrastSections = { yours: [], learning: [], others: [] };
  const kindOf = (f: string): string =>
    /^(type|branch|family):/.test(f) ? (f.split(':')[0] ?? '') : /^[a-z]{2,3}([-_][a-z0-9]+)*$/i.test(f) ? 'lang' : 'name';
  const pg = page ? baseLang(page) : null,
    used = new Set<string>(),
    keyOf = (f: string): string => (kindOf(f) === 'lang' ? baseLang(f) : f);
  const notesOf = (k: string): ContrastNote[] => list.filter(n => keyOf(n.for) === k);
  const also = (seeAlso || []).filter((x): x is SeeAlso => !!x && !!x.lang && baseLang(x.lang) !== pg),
    alsoUsed = new Set<SeeAlso>();
  const alsoOf = (code: string): { seeAlso?: SeeAlso[] } => {
    const a = also.filter(x => baseLang(x.lang) === code);
    a.forEach(x => alsoUsed.add(x));
    return a.length ? { seeAlso: a } : {};
  };
  if (pg) used.add(pg);
  if (native) {
    const code = native.code ? baseLang(native.code) : null,
      id = code || native.name;
    let mine: ContrastNote[] = id && id !== pg ? notesOf(String(code || native.name)) : [],
      via: string | null = null;
    if (!mine.filter(n => !n.ai).length) {
      const bare = (x: string): string => x.replace(/\s*\(.*\)\s*$/, ''); // “Semitic (Northwest)” → Semitic
      for (const keys of [
        native.branch && ['branch:' + native.branch, 'branch:' + bare(native.branch)],
        native.family && ['family:' + native.family, 'family:' + bare(native.family)],
        native.type && ['type:' + native.type],
      ]) {
        if (!keys) continue;
        const m = list.filter(n => keys.includes(n.for));
        const m0 = m[0];
        if (m0) {
          mine = [...m, ...mine];
          via = m0.for;
          used.add(via);
          break;
        }
      }
    }
    if (mine.length)
      out.yours.push({
        for: String(id),
        lang: code,
        kind: code ? 'lang' : 'name',
        name: native.name || code,
        native: true,
        ...(via ? { via } : {}),
        notes: mine,
      });
    if (id) used.add(id);
  }
  for (const s of speaks || []) {
    const code = typeof s === 'string' ? baseLang(s) : s && s.code ? baseLang(s.code) : null,
      id = code || (s && typeof s === 'object' ? s.name : undefined);
    if (!id || used.has(id)) continue;
    used.add(id);
    const ns = notesOf(id);
    if (ns.length)
      out.yours.push({
        for: id,
        lang: code,
        kind: code ? 'lang' : 'name',
        ...(s && typeof s === 'object' && s.level ? { level: s.level } : {}),
        notes: ns,
      });
  }
  for (const l of learning || []) {
    const code = baseLang(l);
    if (!code || used.has(code)) continue;
    used.add(code);
    const ns = notesOf(code),
      a = alsoOf(code);
    if (ns.length || a.seeAlso) out.learning.push({ for: code, lang: code, kind: 'lang', notes: ns, ...a });
  }
  const rest = [...new Set(list.map(n => keyOf(n.for)).filter(k => !used.has(k)))],
    rank = (k: string): number => {
      const kind = kindOf(k),
        i = SUPPORTED_NATIVES.indexOf(k);
      return kind === 'lang' || kind === 'name'
        ? i >= 0
          ? i
          : SUPPORTED_NATIVES.length
        : 100 + ['type', 'branch', 'family'].indexOf(kind);
    };
  for (const a of also)
    if (!alsoUsed.has(a) && !used.has(baseLang(a.lang)) && !rest.includes(baseLang(a.lang))) rest.push(baseLang(a.lang));
  for (const k of rest
    .map((k, i): [string, number] => [k, i])
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1])
    .map(x => x[0])) {
    const kind = kindOf(k),
      a = kind === 'lang' ? alsoOf(k) : {};
    out.others.push({ for: k, lang: kind === 'lang' ? k : null, kind, ...(kind === 'name' ? { name: k } : {}), notes: notesOf(k), ...a });
  }
  return out;
}
/** Every note of contrastFor's sections, in their order (folded: false leaves out “From other languages”). */
export const contrastNotes = (
  r: Partial<ContrastSections> | null | undefined,
  { folded = true }: { folded?: boolean } = {},
): ContrastNote[] => (r ? [...(r.yours || []), ...(r.learning || []), ...(folded ? r.others || [] : [])].flatMap(g => g.notes) : []);

/** Inline Markdown: text, bold, italic. */
export type Inline = { t: 'text'; s: string } | { t: 'b' | 'i'; c: Inline[] };
export type NoteBlock =
  | { t: 'p'; lines: Inline[][] }
  | { t: 'ul' | 'ol'; start: number; items: { lines: Inline[][]; ex: Inline[][] }[] }
  | { t: 'ex'; inl: Inline[] };
/** R2: the Markdown subset of a note or a comparison-like text (pitfalls, subtleties, fun facts, feeling …) → blocks the UI turns
 *  into DOM nodes (never HTML): [{t: 'p', lines: [inl]} | {t: 'ul' | 'ol', start, items: [{lines: [inl], ex: [inl]}]} | {t: 'ex', inl}],
 *  inl = [{t: 'text', s} | {t: 'b' | 'i', c: inl}]. Paragraphs are separated by a blank line (a single line break stays a break);
 *  “- ” / “• ” / “* ” and “1. ” / “1) ” at the start of a line make list items (an indented line continues the item); a line
 *  starting with “→ ” is an example — on its own, or the example of the list item right above it; **bold**, *italic*, \* a star.
 *  Nothing else is markup (no headings, links, HTML, tables, code): it stays text. */
export function noteMarkdown(text: unknown): NoteBlock[] {
  const out: NoteBlock[] = [];
  let para: Extract<NoteBlock, { t: 'p' }> | null = null,
    list: Extract<NoteBlock, { t: 'ul' | 'ol' }> | null = null;
  const at = (s: string, i: number): string | undefined => (i >= 0 && i < s.length ? s.charAt(i) : undefined);
  const ws = (ch: string | undefined): boolean => /\s/.test(String(ch));
  const inl = (s: string): Inline[] => {
    const r: Inline[] = [];
    let buf = '',
      i = 0;
    const flush = (): void => {
      if (buf) r.push({ t: 'text', s: buf });
      buf = '';
    };
    const word = (ch: string | undefined): boolean => /[\p{L}\p{N}]/u.test(ch || '');
    while (i < s.length) {
      const ch = s.charAt(i);
      if (ch === '\\' && /[*\\→•-]/.test(at(s, i + 1) || '')) {
        buf += at(s, i + 1) ?? '';
        i += 2;
        continue;
      }
      if (ch === '*' && at(s, i + 1) === '*') {
        const j = s.indexOf('**', i + 2);
        if (j > i + 2 && !ws(at(s, i + 2)) && !ws(at(s, j - 1))) {
          flush();
          r.push({ t: 'b', c: inl(s.slice(i + 2, j)) });
          i = j + 2;
          continue;
        }
      } else if (ch === '*' && at(s, i + 1) && !ws(at(s, i + 1)) && !word(at(s, i - 1))) {
        let j = i + 1,
          end = -1;
        while ((j = s.indexOf('*', j)) !== -1) {
          if (at(s, j + 1) === '*') {
            j += 2;
            continue;
          }
          if (!ws(at(s, j - 1)) && !word(at(s, j + 1))) {
            end = j;
            break;
          }
          j++;
        }
        if (end > i + 1) {
          flush();
          r.push({ t: 'i', c: inl(s.slice(i + 1, end)) });
          i = end + 1;
          continue;
        }
      }
      buf += ch;
      i++;
    }
    flush();
    return r;
  };
  for (const raw of (text == null ? '' : textOf(text)).replace(/\r\n?/g, '\n').split('\n')) {
    const t = raw.trim(),
      indented = /^\s/.test(raw);
    if (!t) {
      para = list = null;
      continue;
    }
    const ex = /^→\s*(.*)$/.exec(t);
    if (ex) {
      const item = list ? list.items[list.items.length - 1] : undefined;
      if (item) item.ex.push(inl(ex[1] ?? ''));
      else {
        para = null;
        out.push({ t: 'ex', inl: inl(ex[1] ?? '') });
      }
      continue;
    }
    const ul = /^[-•*]\s+(.*)$/.exec(t),
      ol = !ul ? /^(\d{1,3})[.)]\s+(.*)$/.exec(t) : null;
    if (ul || ol) {
      const kind = ul ? 'ul' : 'ol';
      if (!list || list.t !== kind) {
        list = { t: kind, start: ol ? +(ol[1] ?? 1) : 1, items: [] };
        out.push(list);
      }
      para = null;
      list.items.push({ lines: [inl((ul ? ul[1] : ol?.[2]) ?? '')], ex: [] });
      continue;
    }
    const last = list ? list.items[list.items.length - 1] : undefined;
    if (last && indented) {
      last.lines.push(inl(t));
      continue;
    }
    list = null;
    if (!para) {
      para = { t: 'p', lines: [] };
      out.push(para);
    }
    para.lines.push(inl(t));
  }
  return out;
}

/** A facade's status, or {status, coverage} (coverage["1"] = {total, done, stale, missing} as tools/lang_facade.py writes it). */
export type FacadeStatus = string | { status?: string; coverage?: Record<string, unknown> | null; [k: string]: unknown } | null | undefined;
/** Is a locale facade complete enough to be offered (§3.1: Tier 1)? No address missing (stale ones are still shown until
 *  refreshed); no coverage = trusted. */
const facadeTier1 = (f: FacadeStatus): boolean => {
  const cov = f && typeof f === 'object' ? f.coverage : null,
    t = cov ? (cov['1'] ?? cov.tier1) : undefined;
  if (t == null || t === true) return true;
  if (typeof t === 'number') return t >= 1;
  if (typeof t !== 'object') return false;
  const c = t as { missing?: number; done?: number; stale?: number; total?: number };
  return !((c.missing ?? 0) > 0) && (c.done || 0) + (c.stale || 0) >= (c.total || 0);
};
/** May a facade be shown? status on; preview on a deploy-preview host; draft with config.i18nDrafts — and Tier 1 complete. */
export function facadeUsable(f: FacadeStatus, { preview = false, drafts = false }: { preview?: boolean; drafts?: boolean } = {}): boolean {
  const st = typeof f === 'string' ? f : f && f.status;
  return !!st && facadeTier1(f) && (st === 'on' || (st === 'preview' && (preview || drafts)) || (st === 'draft' && drafts));
}
/** The locale the explanations are shown in (§2.2): the learner's override (settings.speaker) ▸ the native language's facade ▸ the UI
 *  locale's facade ▸ the master. facades: {locale: status | {status, coverage}} or [locales that are on]. → a facade locale or `master`. */
export function explanationLocale({
  native = null,
  uiLocale = null,
  override = null,
  facades = {},
  master = 'en',
  preview = false,
  drafts = false,
}: {
  native?: { code?: string | undefined } | null;
  uiLocale?: string | null;
  override?: string | null;
  facades?: Readonly<Record<string, FacadeStatus>> | readonly string[] | null;
  master?: string;
  preview?: boolean;
  drafts?: boolean;
} = {}): string {
  const all: Readonly<Record<string, FacadeStatus>> = Array.isArray(facades)
    ? Object.fromEntries((facades as readonly string[]).map(l => [l, 'on']))
    : (facades as Readonly<Record<string, FacadeStatus>> | null) || {};
  const usable = Object.keys(all).filter(l => facadeUsable(all[l], { preview, drafts }));
  const pick = (want: string | null | undefined): string | null => {
    if (!want) return null;
    const w = want,
      b = baseLang(w);
    if (b === baseLang(master)) return master;
    const same = usable.filter(l => baseLang(l) === b);
    return (
      same.find(l => l.toLowerCase() === w.toLowerCase()) ||
      same.find(l => uiLocale && l.toLowerCase() === uiLocale.toLowerCase()) ||
      same[0] ||
      null
    );
  };
  return pick(override) || pick(native && native.code) || pick(uiLocale) || master;
}

/* i18n-ignore-start (prompt text for the AI: stays English) */
type Named = string | { code?: string | undefined; name?: string | undefined } | null | undefined;
/** The rule every AI prompt gets (§2.2, R1): the learner's native language (or its type) first, the languages they speak at C1 / C2,
 *  the course languages they learn — never any other. speaks / learning: [{code?, name?} | name]. */
export function nativeRule(
  native: Pick<Native, 'code' | 'name' | 'type' | 'family' | 'supported'> | null | undefined,
  { speaks = [], learning = [] }: { speaks?: readonly Named[] | null; learning?: readonly Named[] | null } = {},
): string {
  const nm = (x: Named): string =>
    typeof x === 'string' ? x : !x ? '' : x.name && x.code && x.name !== x.code ? `${x.name} (${x.code})` : x.name || x.code || '';
  const sp = (speaks || []).map(nm).filter(Boolean),
    le = (learning || []).map(nm).filter(Boolean);
  const who = !native
    ? "The learner's native language is not known: compare with no language outside the course" +
      (sp.length ? ' but the ones named below' : '') +
      '.'
    : native.supported
      ? `The learner's native language: ${String(native.name || native.code)} (${String(native.code)}). When you compare, compare with it first.`
      : `The learner's native language: ${native.name || native.code || 'not named'}${native.type ? `, a language of the ${native.type} type` : ''}${native.family ? ` (${native.family} family)` : ''}. When you compare with it, compare only with that type of language, without naming other languages.`;
  const also = sp.length
    ? ` The learner also speaks ${sp.join(', ')} at level C1 / C2: you may compare with ${sp.length > 1 ? 'these languages' : 'it'} too.`
    : '';
  return `${who}${also} The languages the learner is learning in this course${le.length ? ` (${le.join(', ')})` : ''} may always be compared with each other. Never refer to any other language: the learner neither speaks nor learns it.`;
}
/** nativeRule's languages of a learner (R1): their C1 / C2 languages (settings.knows) and the course languages they study, named. */
export function ruleLangs(
  C: Course | null | undefined,
  L: Learner | null | undefined,
  native: { code?: string | undefined } | null | undefined,
): { speaks: { code?: string; name?: string | undefined }[]; learning: { code: string; name: string }[] } {
  const W = C?.data.world?.languages || [],
    name = (code: string): string => C?.lang[code]?.language.name || W.find(l => l.code === code)?.name || code;
  return {
    speaks: speaksOf(L?.settings.knows, native).map(s => (s.code ? { code: s.code, name: name(s.code) } : { name: s.name })),
    learning: (L?.settings.languages || C?.languages || []).filter(c => C?.lang[c]).map(code => ({ code, name: name(code) })),
  };
}
/* i18n-ignore-end */

/**
 * Explanation facades (engine/langcore.js; docs/language-packs.md §3): translated texts overlaid at their addresses, the master
 * everywhere else. An address is <prefix>:<id>/<JSON pointer> (the registry of the fields:
 * src/contracts/schemas/noema.langfacade.fields.json).
 */
import { textOf } from '../../../kernel/text.ts';
import { course } from './lang-course.ts';
import { clockOf, dateOf } from './lang-prod.ts';
import { meaningKeyOf } from './lang-poly.ts';
import type { CourseData, FieldFile, GrammarFile, LangData, Loose, Profile } from './lang-types.ts';

/** The course data as a facade may find it (any part may be missing). */
type FacadeData = Partial<Omit<CourseData, 'langs'>> & { langs?: Readonly<Record<string, Partial<LangData> | undefined>> };
type Root = (d: FacadeData, id: string) => unknown;
const values = <T>(o: Readonly<Record<string, T>> | null | undefined): T[] => Object.values(o || {});
/** The roots of the addresses: prefix → (data, id) → the object the JSON-pointer tail starts from. */
const FACADE_ROOTS: Readonly<Record<string, Root>> = {
  k: d => d.course || null,
  fd: (d, id) => (d.fields || []).find(f => f.field === id) || null,
  c: (d, id) => {
    for (const f of d.fields || []) {
      const x = ((f as Partial<FieldFile>).concepts || []).find(c => c.id === id);
      if (x) return x;
    }
    return null;
  },
  n: (d, id) => (d.nodes || []).find(x => x.id === id) || null,
  f: (d, id) => (d.functions || []).find(x => x.id === id) || null,
  fr: (d, id) => (d.frames || []).find(x => x.id === id) || null,
  m: (d, id) => d.media?.[id] || null,
  ty: (d, id) => (!d.typology ? null : id === 'core' ? d.typology : (d.typology.types || []).find(t => t.id === id) || null),
  g: (d, id) => {
    const [code, ...rest] = id.split(':');
    return d.langs?.[String(code)]?.grammar?.[rest.join(':')] || null;
  },
  x: (d, id) => {
    const L = d.langs?.[String(id.split(':')[0])];
    for (const f of values(L?.lexicon)) {
      const x = (f.lexemes || []).find(l => l.id === id);
      if (x) return x;
    }
    return null;
  },
  a: (d, id) => {
    const [code, ...rest] = id.split(':'),
      cid = rest.join(':'),
      L = d.langs?.[String(code)];
    for (const f of values(L?.lexicon)) {
      const x = (f.absent || []).find(a => a.concept === cid);
      if (x) return x;
    }
    return null;
  },
  s: (d, id) => {
    for (const L of values(d.langs)) {
      const s = (L?.bank || []).find(x => x.id === id);
      if (s) return s;
    }
    return null;
  },
  lg: (d, id) => d.langs?.[id]?.language || null,
  sc: (d, id) => d.langs?.[id]?.script || null,
  chs: (d, id) => d.langs?.[id]?.chars || null,
  ch: (d, id) => {
    const [code, ...rest] = id.split(':'),
      z = d.langs?.[String(code)]?.chars;
    return (z && ((z.chars as { ch?: string }[] | undefined) || []).find(e => e.ch === rest.join(':'))) || null;
  },
  p: (d, id) => {
    for (const ps of values(d.world?.phenomena)) {
      const p = ps.find(x => x.id === id);
      if (p) return p;
    }
    return null;
  },
  t: (d, id) => (d.world?.features || []).find(x => x.id === id) || null,
  tl: (d, id) => (d.world?.languages || []).find(x => x.code === id) || null,
  // in the registry, not in the app's data (bank exemptions, a catalogue's head, sources)
  fx: () => null,
  ph: () => null,
  ts: () => null,
};

/** An address → [prefix, id, [pointer segments]] or null (c:veg.carrot/gloss → ['c', 'veg.carrot', ['gloss']]). */
export function facadeAddress(addr: unknown): [string, string, string[]] | null {
  const m = /^([a-z]+):([^/]*)(\/.*)?$/.exec(textOf(addr || ''));
  if (!m || !FACADE_ROOTS[String(m[1])]) return null;
  return [
    String(m[1]),
    String(m[2]),
    (m[3] || '')
      .split('/')
      .slice(1)
      .map(s => s.replace(/~1/g, '/').replace(/~0/g, '~')),
  ];
}
const facadeText = (v: unknown): string | null =>
  typeof v === 'string' ? v : v && typeof v === 'object' && typeof (v as { t?: unknown }).t === 'string' ? (v as { t: string }).t : null;

/** A facade: a built course.expl.<locale>.js ({locale, status, texts}) or a facades/<locale>/*.json map ({address: {t, src}}). */
export type Facade = (Loose & { locale?: string; status?: string; texts?: Record<string, unknown>; format?: unknown }) | null | undefined;
/** The texts of a facade → {address: text}. */
export function facadeTexts(f: Facade): Record<string, string> {
  const m = f && typeof f === 'object' ? f.texts || (f.format ? {} : f) : {},
    out: Record<string, string> = {};
  for (const [k, v] of Object.entries(m)) {
    const t = facadeText(v);
    if (t != null && facadeAddress(k)) out[k] = t;
  }
  return out;
}
/** Put one text at a pointer below `obj`: only where the master has a text (a missing or non-text place is left alone). */
function facadeSet(obj: unknown, segs: readonly string[], text: string): boolean {
  let o = obj;
  for (let i = 0; i < segs.length - 1; i++) {
    if (o == null || typeof o !== 'object') return false;
    o = (o as Record<string, unknown>)[String(segs[i])];
  }
  const k = String(segs[segs.length - 1]);
  if (!segs.length || o == null || typeof o !== 'object' || typeof (o as Record<string, unknown>)[k] !== 'string') return false;
  (o as Record<string, unknown>)[k] = text;
  return true;
}
/** The master texts the bridges parse (etymology, pitfalls, subtleties: the polyglot layer reads them) kept beside a translated profile. */
const keepMasterProfile = (p: Profile | null | undefined): void => {
  if (p && !p.$m)
    p.$m = {
      etymology: p.etymology && typeof p.etymology.text === 'string' ? p.etymology.text : '',
      pitfalls: (p.pitfalls || []).slice(),
      subtleties: (p.subtleties || []).slice(),
      notes: Array.isArray(p.notes)
        ? (p.notes as unknown[]).map(n =>
            n && typeof n === 'object'
              ? {
                  for: (n as Loose).for,
                  rel: (n as Loose).rel,
                  text: typeof (n as Loose).text === 'string' ? (n as Loose).text : '',
                }
              : null,
          )
        : [],
    };
};
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
/** The word profiles of a course (course.profiles.js: {lexeme id: profile}) with a facade's x:<id>/profile/… texts → a new map. */
export function facadeProfiles(map: Readonly<Record<string, Profile>> | null | undefined, facade: Facade): Record<string, Profile> {
  const T = facadeTexts(facade),
    out: Record<string, Profile> = { ...(map || {}) },
    done = new Set<string>();
  for (const addr of Object.keys(T)) {
    const a = facadeAddress(addr);
    if (!a || a[0] !== 'x' || a[2][0] !== 'profile' || !out[a[1]]) continue;
    if (!done.has(a[1])) {
      const p = clone(out[a[1]] as Profile);
      out[a[1]] = p;
      keepMasterProfile(p);
      done.add(a[1]);
    }
    facadeSet(out[a[1]], a[2].slice(1), String(T[addr]));
  }
  return out;
}
/** What the runtime needs of each sentence besides its texts, computed from the master (§3): {id: {mk, time, date}} — the meaning
 *  key (parallel sentences), the time and the date it names (clock, date exercises). tools/build.py stores them in course.pack.js. */
export function masterStamps(data: CourseData): Record<string, { mk: unknown; time: unknown; date: unknown }> {
  const C0 = course(data),
    out: Record<string, { mk: unknown; time: unknown; date: unknown }> = {};
  for (const code of C0.languages)
    for (const S of C0.lang[code]?.sentences || [])
      out[S.id] = { mk: meaningKeyOf(S), time: clockOf(C0, code, S), date: dateOf(C0, code, S) };
  return out;
}
/** A course (readCourse data) seen through a locale facade → a new data object: the facade's texts at their addresses, the master
 *  everywhere else; course.explainLang = the facade's locale, course.masterLang = the master's. The keys the exercises use (s.mk,
 *  s.time, s.date) and the texts the bridges parse (profile.$m) are taken from the master first, so a translation never breaks them. */
export function applyFacade(data: CourseData, facade: Facade): CourseData {
  const T = facadeTexts(facade),
    locale = (facade && facade.locale) || null;
  const master = data.course.masterLang || data.course.explainLang || 'en';
  if (!locale || locale === master) return data;
  const stamps = masterStamps(data),
    out = clone(data);
  for (const L of values<Partial<LangData>>(out.langs))
    for (const s of L.bank || []) {
      const st = stamps[s.id];
      if (st) {
        s.mk = st.mk;
        s.time = st.time;
        s.date = st.date;
      }
    }
  for (const [addr, text] of Object.entries(T)) {
    const a = facadeAddress(addr);
    if (!a) continue;
    const obj = FACADE_ROOTS[a[0]]?.(out, a[1]);
    if (!obj) continue;
    if (a[0] === 'x' && a[2][0] === 'profile') keepMasterProfile((obj as { profile?: Profile }).profile);
    facadeSet(obj, a[2], text);
  }
  // a quiz's answer is one of its options (they are compared): it follows the option it was in the master, whatever the translation says
  for (const [code, L] of Object.entries(out.langs))
    for (const [fid, g] of Object.entries(L.grammar))
      (g.quiz || []).forEach((q, i) => {
        const mg: GrammarFile | undefined = data.langs[code]?.grammar[fid];
        const m = mg?.quiz?.[i],
          at = m && Array.isArray(m.options) ? m.options.indexOf(m.answer) : -1;
        if (at >= 0 && Array.isArray(q.options) && typeof q.options[at] === 'string') q.answer = q.options[at];
      });
  out.course = { ...out.course, explainLang: locale, masterLang: master, facade: { locale, status: (facade && facade.status) || 'on' } };
  return out;
}

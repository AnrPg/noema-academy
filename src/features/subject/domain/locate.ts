/**
 * ⚑ where a problem is: the place of a report, in the pack's own terms (src/features/reports/ui/locate.ts asks for it). The
 * report button knows the address and the element pointed at (its data-* chain: data-ex, data-bid, data-card, data-pid,
 * data-nf …); this turns them into the chapter, section, block, exercise, card, drill or trap of the pack — with its type,
 * its text as shown, and its text in the pack's own language when a translation is shown — so whoever fixes it (a person
 * or Claude) finds exactly one place to change. Pure.
 */
/* i18n-ignore-start */ // every word here is for the report (read by the person or the AI who fixes it), not for the learner
import { blockIds, blockText, trapId } from '../../catalog/domain/records.ts';

type Rec = Readonly<Record<string, unknown>>;
type Out = Record<string, unknown>;
const rec = (x: unknown): Rec => (x && typeof x === 'object' ? (x as Rec) : {});
const list = (x: unknown): readonly unknown[] => (Array.isArray(x) ? (x as unknown[]) : []);
const str = (x: unknown): string | undefined => (typeof x === 'string' ? x : undefined);

/** what the report button points at */
export interface Place {
  readonly exercise?: string;
  readonly card?: string;
  readonly drill?: string;
  readonly section?: string;
  readonly block?: string;
  readonly trap?: string;
  readonly chapter?: string;
  /** the field inside the item (data-nf): a dotted path */
  readonly field?: string;
}

/** the open subject as the locator reads it: its indexes, the whole course, the pack's own chapters and languages */
export interface LocateContext {
  readonly CH: Readonly<Record<string, unknown>>;
  readonly SEC: Readonly<Record<string, unknown>>;
  readonly EX: Readonly<Record<string, unknown>>;
  readonly PB: Readonly<Record<string, unknown>>;
  /** the chapters before the source filter */
  readonly fullCourse: readonly unknown[];
  /** the pack's own chapters (its language), when a translation is shown */
  readonly ownChapters: readonly unknown[];
  readonly subject: { readonly language?: string; readonly sourceLanguage?: string };
}

const clip = (s: unknown, n = 400): string => {
  const t = typeof s === 'string' ? s : s == null ? '' : ((JSON.stringify(s) as string | undefined) ?? '');
  return t.length > n ? t.slice(0, n) + '…' : t;
};
const at = (o: unknown, path: string): unknown =>
  path
    .split('.')
    .filter(Boolean)
    .reduce<unknown>((x, k) => (x == null ? undefined : rec(x)[/^\d+$/.test(k) ? Number(k) : k]), o);

export function locateItem(p: Place, ctx: LocateContext): Out {
  const out: Out = {},
    own = ctx.ownChapters,
    shownLoc = ctx.subject.sourceLanguage ? (ctx.subject.language ?? null) : null;
  const ownCh = (id: unknown): Rec | undefined => own.map(rec).find(c => c.id === id);
  const ownOf = (key: string, id: unknown): Rec | null => {
    for (const c of own) {
      const x = list(rec(c)[key])
        .map(rec)
        .find(y => y.id === id);
      if (x) return x;
    }
    return null;
  };
  const chap = (c: unknown): void => {
    const x = rec(c);
    if (c) out.chapter = { id: x.id, num: x.num, title: clip(x.title, 160), index: x._i };
  };
  const field = (o: unknown, ownObj: unknown): void => {
    // the field pointed at inside the item (data-nf): its path, its text as shown and in the pack's own language
    if (!p.field || !o) return;
    const f: Out = { path: p.field, shown: clip(at(o, p.field)) };
    if (shownLoc && ownObj) f.own = clip(at(ownObj, p.field));
    out.field = f;
  };
  const ex = p.exercise ? (ctx.EX[p.exercise] ?? null) : null;
  if (p.exercise) {
    if (ex) {
      const e = rec(ex);
      chap(e._ch);
      const o = shownLoc ? ownOf('exercises', e.id) : null;
      const x: Out = {
        id: e.id,
        type: e.type,
        section: e.section || null,
        difficulty: e.difficulty,
        lr: e.lr || null,
        tags: e.tags || [],
        q: clip(e.q, 300),
        cite: e.cite || null,
        src: e.src || null,
        facade: e.facade || null,
      };
      if (shownLoc) x.qOwn = clip(o?.q, 300);
      out.exercise = x;
      field(ex, o);
    } else
      out.exercise = {
        id: p.exercise,
        notInPack: true,
        note: "not an exercise of the pack (made by the AI on the spot, or a drill's ordering task)",
      };
  }
  if (p.card) {
    let found: { k: Rec; kc: Rec; index: number } | null = null;
    for (const ch of ctx.fullCourse) {
      const c = rec(ch),
        cards = list(c.flashcards);
      for (let i = 0; i < cards.length && !found; i++)
        if ((str(rec(cards[i])._key) || (str(c.id) ?? '') + '#' + String(i)) === p.card) found = { k: rec(cards[i]), kc: c, index: i };
      if (found) break;
    }
    if (found) {
      const { k, kc, index } = found;
      chap(kc);
      const x: Out = { key: p.card, index, section: k.section || null, q: clip(k.q, 300), a: clip(k.a, 300) };
      const mine = shownLoc ? list(ownCh(kc.id)?.flashcards)[index] : undefined,
        o = mine ? rec(mine) : null;
      if (o) Object.assign(x, { qOwn: clip(o.q, 300), aOwn: clip(o.a, 300) });
      out.card = x;
      field(k, o);
    } else out.card = { key: p.card, notFound: true };
  }
  if (p.drill) {
    const d = ctx.PB[p.drill];
    if (d) {
      const x = rec(d);
      chap(x._ch);
      out.drill = { id: x.id, title: clip(x.title, 200), section: x.section || null };
      field(d, shownLoc ? ownOf('debug', x.id) : null);
    } else out.drill = { id: p.drill, notFound: true };
  }
  const sid = p.section || str(rec(ex).section) || null,
    s = sid ? ctx.SEC[sid] : undefined;
  if (s) {
    const sec = rec(s),
      sch = rec(sec._ch);
    if (!out.chapter) chap(sec._ch);
    out.section = { id: sec.id, title: clip(sec.title, 200), index: sec._j };
    if (p.block) {
      const bids = (sec._bids as readonly string[] | undefined) ?? blockIds(sec.blocks),
        i = bids.indexOf(p.block),
        b = list(sec.blocks)[i];
      if (b) {
        const x: Out = { id: p.block, index: i, t: rec(b).t, text: clip(blockText(b), 400) };
        const os = shownLoc
            ? list(ownCh(sch.id)?.sections)
                .map(rec)
                .find(y => y.id === sec.id)
            : undefined,
          ob = os ? list(os.blocks)[i] : undefined;
        if (ob) x.textOwn = clip(blockText(ob), 400);
        out.block = x;
        if (!ex) field(b, ob);
      } else out.block = { id: p.block, notFound: true };
    }
  } else if (sid) out.section = { id: sid, notFound: true };
  if (p.trap || p.chapter) {
    const known = str(rec(out.chapter).id);
    const c = (p.chapter ? ctx.CH[p.chapter] : undefined) ?? (known ? ctx.CH[known] : undefined) ?? null;
    if (c && !out.chapter) chap(c);
    if (p.trap && c) {
      const traps = list(rec(c).pitfalls),
        i = traps.findIndex(x => trapId(x) === p.trap),
        x = traps[i];
      if (x) {
        const t: Out = { id: p.trap, index: i, title: clip(rec(x).title, 200), text: clip(rec(x).text, 300) };
        const o = shownLoc ? list(ownCh(rec(c).id)?.pitfalls)[i] : undefined;
        if (o) t.titleOwn = clip(rec(o).title, 200);
        out.trap = t;
      }
    }
  }
  if (!out.chapter && p.chapter) out.chapter = { id: p.chapter, notFound: !ctx.CH[p.chapter] };
  out.content = {
    packLanguage: ctx.subject.sourceLanguage || ctx.subject.language || 'en',
    shown: ctx.subject.language || 'en',
    translation: shownLoc,
  };
  return out;
}
/* i18n-ignore-end */

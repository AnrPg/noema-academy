/**
 * The canonical conversation record (noema.conversation/v1, docs/CONVERSATIONS.md; formerly engine/convos.js): one record is
 * one thread with the AI — a tutor chat in any mode, or a one-shot AI task (grading an answer, reviewing code, a new
 * question, a drill's checklist). This module gives any shape (older app versions, partial objects, other apps' records)
 * every field with its default (normalizeRecord), merges two copies of one conversation without losing a turn
 * (mergeNodes), writes the Markdown rendition and the backup folder's index. Pure: the time and the ids come in.
 */
import type { I18n } from '../../../ports/i18n.ts';
import { fmtDate, demoteHeadings, otherApp } from './conversation.ts';

export const SCHEMA = 'noema.conversation/v1';
export const RECORD_KINDS = ['tutor', 'grading', 'code-review', 'question', 'drill-grading'] as const;
const OWN_MODES: readonly (string | null)[] = ['socratic', 'explain', 'quiz', 'interview', 'debug', null];
/** Sibling apps write the same schema with their own tutor modes (Meletee: hint, feynman, teach-back, why-chain, examples,
    mnemonic, method-lab, plan): any short lowercase slug is kept as written, never rewritten to 'socratic'. */
export const validMode = (m: unknown): boolean =>
  OWN_MODES.includes(m as string | null) || (typeof m === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(m));

export type Json = Record<string, unknown>;
/** A stored record: plain JSON with the schema's fields (conversation.ts ConversationRecord types the tutor's view). */
export interface StoredRecord extends Json {
  readonly schema: string;
  readonly id: string;
  readonly kind: string;
  readonly mode: string | null;
  readonly createdAt: string;
  updatedAt: string;
  readonly deleted: boolean;
  readonly messages: readonly Json[];
  readonly stats: { readonly messages: number; readonly userMessages: number; readonly chars: number };
}
/** The ids a record needs: time-sortable (cv_<10 base36 ms><6 random>, m_<10 base36 ms><4 random>). */
export interface RecordIds {
  conversation(at: number): string;
  message(at: number): string;
}
/** time-sortable ids from a source of random base36 characters */
export function recordIds(random: (n: number) => string): RecordIds {
  const t36 = (t: number): string => t.toString(36).padStart(10, '0');
  return { conversation: t => 'cv_' + t36(t) + random(6), message: t => 'm_' + t36(t) + random(4) };
}

const obj = (x: unknown): Json | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Json) : null);
const str = (x: unknown): string => (typeof x === 'string' ? x : typeof x === 'number' ? String(x) : '');
const iso = (t: number): string => new Date(t).toISOString();
const parsed = (x: unknown): number => (typeof x === 'string' ? Date.parse(x) : NaN);

const ATT_KINDS = new Set(['image', 'pdf', 'audio', 'video', 'text']);
/** the files of a message: references to their bytes on the device (by content hash), never the bytes */
function attachments(a: unknown): Json[] {
  if (!Array.isArray(a)) return [];
  return a
    .map(obj)
    .filter((x): x is Json => !!x && typeof x['id'] === 'string' && typeof x['mediaType'] === 'string')
    .slice(0, 10)
    .map(x => ({
      id: str(x['id']).slice(0, 80),
      name: str(x['name']).slice(0, 200),
      mediaType: str(x['mediaType']).slice(0, 100),
      size: Number(x['size']) || 0,
      kind: ATT_KINDS.has(str(x['kind'])) ? str(x['kind']) : 'text',
    }));
}
function message(m: Json, at: number, ids: RecordIds): Json {
  const att = attachments(m['attachments']);
  const created = parsed(m['createdAt']);
  const t = typeof m['t'] === 'number' ? m['t'] : NaN;
  const content = m['content'] ?? m['text'] ?? '';
  return {
    id: str(m['id']) || ids.message((Number.isFinite(created) ? created : t) || at),
    role: m['role'] === 'model' ? 'assistant' : str(m['role']) || 'user',
    content: typeof content === 'string' ? content : JSON.stringify(content),
    createdAt: str(m['createdAt']) || iso(t || at),
    ...(att.length ? { attachments: att } : {}),
    ...(m['meta'] ? { meta: m['meta'] } : {}),
  };
}
/** where the conversation began: the button (via) and the exact part (block id, exercise, card, drill, a language word …) —
    short strings only */
function origin(o: unknown): Json | null {
  const x = obj(o);
  if (!x?.['via']) return null;
  const kept = Object.entries(x)
    .filter(([k, v]) => /^[a-zA-Z]{1,20}$/.test(k) && v != null && (typeof v === 'string' || typeof v === 'number'))
    .map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 200) : v] as const)
    .slice(0, 12);
  return Object.fromEntries(kept);
}

/** Normalises anything (older app versions, partial objects) into a valid canonical record. */
export function normalizeRecord(
  input: unknown,
  o: { readonly defaults?: Json; readonly now: number; readonly ids: RecordIds },
): StoredRecord {
  const r = obj(input) ?? {},
    d = o.defaults ?? {};
  const createdAt = parsed(r['createdAt']);
  const created = Number.isFinite(createdAt) ? createdAt : typeof r['created'] === 'number' ? r['created'] : o.now;
  const deleted = !!r['deleted'];
  const raw = Array.isArray(r['messages']) ? r['messages'] : Array.isArray(r['msgs']) ? r['msgs'] : [];
  const msgs: Json[] = (raw as unknown[]).map((m, i) => ({ seq: i, ...message(obj(m) ?? {}, created + i, o.ids) }));
  // the turns off the active path (an edited message, another answer): each with its parent (docs/CONVERSATIONS.md "Branches")
  const branches = deleted
    ? []
    : (Array.isArray(r['branches']) ? (r['branches'] as unknown[]) : [])
        .map(obj)
        .filter((m): m is Json => !!m?.['id'])
        .map(m => ({ ...message(m, created, o.ids), parent: typeof m['parent'] === 'string' ? m['parent'] : null }));
  const oldCtx = obj(r['ctx']);
  const ctx =
    obj(r['context']) ?? (oldCtx ? { type: oldCtx['kind'] || 'course', id: oldCtx['id'] || null, label: oldCtx['label'] || null } : {});
  const from = origin(ctx['origin']);
  const kind = (RECORD_KINDS as readonly unknown[]).includes(r['kind']) ? str(r['kind']) : 'tutor';
  const titledLen = typeof r['titledLen'] === 'number' ? r['titledLen'] : null;
  const model = obj(r['model']) ?? { provider: 'google', name: r['model'] || null };
  const userMessages = msgs.filter(m => m['role'] === 'user').length;
  const rec: StoredRecord = {
    schema: SCHEMA,
    id: /^cv_/.test(str(r['id'])) ? str(r['id']) : o.ids.conversation(created),
    account: r['account'] || d['account'] || null, // { id, kind }
    subject: r['subject'] || d['subject'] || null, // { id, title, packVersion }
    kind,
    mode: r['kind'] && r['kind'] !== 'tutor' ? null : validMode(r['mode']) ? (r['mode'] as string | null) : 'socratic',
    title: r['title'] || null,
    titleSource: r['titleSource'] || (r['title'] ? ((titledLen ?? 0) >= 1e9 ? 'user' : 'ai') : 'none'),
    context: {
      type: ctx['type'] || 'course',
      id: ctx['id'] ?? null,
      label: ctx['label'] ?? null,
      ...(ctx['chapterId'] ? { chapterId: ctx['chapterId'] } : {}),
      ...(ctx['sectionId'] ? { sectionId: ctx['sectionId'] } : {}),
      ...(from ? { origin: from } : {}),
    },
    model,
    createdAt: str(r['createdAt']) || iso(created),
    updatedAt: str(r['updatedAt']) || iso(typeof r['updated'] === 'number' ? r['updated'] : created),
    deleted,
    stats: { messages: msgs.length, userMessages, chars: msgs.reduce((a, m) => a + str(m['content']).length, 0) },
    messages: deleted ? [] : msgs,
    ...(branches.length ? { branches } : {}),
    ...(r['tutorState'] && !deleted ? { tutorState: r['tutorState'] } : {}), // the Socratic thread tracker
    ...(r['meta'] ? { meta: r['meta'] } : {}),
  };
  if (titledLen != null && titledLen < 1e9) rec['meta'] = { ...obj(rec['meta']), titledAtMessage: titledLen };
  return rec;
}

/**
 * Two copies of one conversation (this device's and another's): the newer one's active path, plus every turn only the older
 * one has, kept as a branch — turns are never deleted, so nothing either device wrote is lost. A turn written by an older
 * version without a stable id is matched by its speaker, time and words. → the newer record, or null when it already has
 * every turn.
 */
export function mergeNodes<R extends Json>(older: Json | null | undefined, newer: R | null | undefined): R | null {
  if (!older || !newer || older['deleted'] || newer['deleted']) return null;
  const list = (x: unknown): Json[] => (Array.isArray(x) ? (x as unknown[]).map(m => obj(m) ?? {}) : []);
  const sig = (m: Json): string => `${str(m['role'])}|${str(m['createdAt'])}|${str(m['content'])}`;
  const has = new Set<unknown>(),
    sigs = new Set<string>();
  for (const m of [...list(newer['messages']), ...list(newer['branches'])]) {
    has.add(m['id']);
    sigs.add(sig(m));
  }
  const extra: Json[] = [],
    path = list(older['messages']);
  path.forEach((m, i) => {
    if (!has.has(m['id']) && !sigs.has(sig(m))) extra.push({ ...m, parent: i ? (path[i - 1]?.['id'] ?? null) : null });
  });
  for (const m of list(older['branches'])) if (!has.has(m['id']) && !sigs.has(sig(m))) extra.push(m);
  if (!extra.length) return null;
  const known = new Set([...has, ...extra.map(m => m['id'])]);
  // a turn whose parent neither copy has cannot be placed
  const kept = extra
    .filter(m => !m['parent'] || known.has(m['parent']))
    .map(m => {
      const rest = { ...m };
      Reflect.deleteProperty(rest, 'seq');
      return rest;
    });
  return kept.length ? { ...newer, branches: [...list(newer['branches']), ...kept] } : null;
}

/* ---------- the names in the UI language (i18n/loader: loader.convo.*) ---------- */
const KIND_KEY: Readonly<Record<string, string>> = {
  tutor: 'tutor',
  grading: 'grading',
  'code-review': 'codeReview',
  question: 'question',
  'drill-grading': 'drillGrading',
};
/** the last ones come from Meletee */
const MODE_KEY: Readonly<Record<string, string>> = {
  socratic: 'socratic',
  explain: 'explain',
  quiz: 'quiz',
  interview: 'interview',
  debug: 'debug',
  hint: 'hint',
  feynman: 'feynman',
  'teach-back': 'teachBack',
  'why-chain': 'whyChain',
  examples: 'examples',
  mnemonic: 'mnemonic',
  'method-lab': 'methodLab',
  plan: 'plan',
};
/** { kind: its name } read when used, so a change of language shows at once */
const named = (keys: Readonly<Record<string, string>>, prefix: string, i18n: I18n): Readonly<Record<string, string>> =>
  Object.defineProperties<Record<string, string>>(
    {},
    Object.fromEntries(Object.entries(keys).map(([k, id]) => [k, { enumerable: true, get: () => i18n.t(prefix + id) }])),
  );
export const kindNames = (i18n: I18n): Readonly<Record<string, string>> => named(KIND_KEY, 'loader.convo.kind.', i18n);
export const modeNames = (i18n: I18n): Readonly<Record<string, string>> => named(MODE_KEY, 'loader.convo.mode.', i18n);

/** The other app that wrote this record (meta.app), as a name to show; null for noema-academy's own records. */
export const fromApp = (rec: unknown): string | null => {
  const meta = obj(obj(rec)?.['meta']);
  return meta ? otherApp({ meta }) : null;
};

export interface MarkdownOptions {
  readonly level?: number;
  readonly tutorName?: string;
  readonly tutorAvatar?: string;
  readonly appName?: string;
}
/** The human-readable Markdown rendition of a record (the backup folder's .md files and the exports). */
export function recordMarkdown(input: unknown, i18n: I18n, o: MarkdownOptions = {}): string {
  const rec = obj(input) ?? {};
  const { level = 1, tutorName = i18n.t('loader.convo.tutor'), tutorAvatar = '🦉', appName = 'Noema Academy' } = o;
  const kinds = kindNames(i18n),
    modes = modeNames(i18n);
  const H = '#'.repeat(level),
    esc = (s: unknown): string => str(s).replace(/\|/g, '\\|'),
    row = (k: string, v: string | number): string => `| **${i18n.t('loader.convo.md.' + k)}** | ${String(v)} |`;
  const fmt = (s: unknown): string => fmtDate(parsed(s));
  const ctx = obj(rec['context']),
    subj = obj(rec['subject']),
    model = obj(rec['model']),
    stats = obj(rec['stats']);
  const kind = str(rec['kind']),
    mode = str(rec['mode']);
  const msgs = Array.isArray(rec['messages']) ? (rec['messages'] as unknown[]).map(m => obj(m) ?? {}) : [];
  const lines = [
    `${H} ${str(rec['title']) || str(ctx?.['label']) || (kinds[kind] ?? kind)}`,
    '',
    '| | |',
    '|---|---|',
    row('type', `${kinds[kind] ?? kind}${mode ? ' · ' + (modes[mode] ?? mode) : ''}`),
    row('subject', esc(str(subj?.['title']) || str(subj?.['id']) || '—')),
    row('context', esc(str(ctx?.['label']) || i18n.t('loader.convo.wholeCourse'))),
    row('started', fmt(rec['createdAt'])),
    row('lastMessage', fmt(rec['updatedAt'])),
    row('messages', typeof stats?.['messages'] === 'number' ? stats['messages'] : msgs.length),
    row('model', esc(str(model?.['name']) || '—')),
    row('id', `\`${str(rec['id'])}\``),
    row('source', fromApp(rec) ?? appName),
    '',
    '---',
    '',
  ];
  if (rec['deleted']) lines.push(`*${i18n.t('loader.convo.deleted')}*`);
  const state = obj(rec['tutorState']);
  const lessons = Array.isArray(state?.['lessons']) ? (state['lessons'] as unknown[]).map(l => str(obj(l)?.['text'])) : [];
  if (lessons.length)
    lines.push(`${H}# 📌 ${i18n.t('loader.convo.lessons')}`, '', ...lessons.map((l, i) => `${String(i + 1)}. ${l}`), '', '---', '');
  for (const m of msgs) {
    const who = m['role'] === 'user' ? '🧑 ' + i18n.t('loader.convo.you') : `${tutorAvatar} ${tutorName}`;
    lines.push(`${H}# ${who} · ${fmt(m['createdAt']).slice(11)}`, '', demoteHeadings(str(m['content']).trim(), level + 2), '');
  }
  return lines.join('\n');
}

/** Where a record goes in the backup folder: conversations/<subject>/<YYYY-MM>/<id>.json */
export const folderOf = (rec: StoredRecord): readonly [string, string] => [
  str(obj(rec['subject'])?.['id']) || '_general',
  rec.createdAt.slice(0, 7),
];
/** The backup folder's conversations/index.json */
export function folderIndex(account: string, records: readonly StoredRecord[], at: number): Json {
  return {
    schema: 'noema.conversation-index/v1',
    account,
    generatedAt: iso(at),
    count: records.length,
    conversations: records.map(r => {
      const [subject, month] = folderOf(r);
      return {
        id: r.id,
        subject: str(obj(r['subject'])?.['id']) || null,
        kind: r.kind,
        mode: r.mode,
        title: r['title'] ?? null,
        context: str(obj(r['context'])?.['label']) || null,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        messages: r.stats.messages,
        deleted: r.deleted,
        path: `${subject}/${month}/${r.id}.json`,
      };
    }),
  };
}

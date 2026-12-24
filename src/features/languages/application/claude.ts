/**
 * The in-lesson Claude of the language courses (docs/LANGUAGES.md §7.4, §8, §10.1; LANGUAGE_RULES D3: an AI never writes
 * an answer key — it judges open answers, labelled "AI-judged", and every text it writes is tokenized and checked against
 * the course's form index). Moved from engine/lang/85_prod.js (the AI-judged answers, the reader's AI text, the tutor
 * drawer's next message), 45_grammar.js (comparison notes on request, D18) and 95_claude.js (a task of the course's queue
 * with the key on this device, a pasted answer, the connector's inbox). The screens draw; this asks and checks.
 *
 *  • provider(acc) — the learner's AI on this device, or null (the screens then show how to add a key)
 *  • judge(acc, C, L, code, task, o) — an open answer (translation, rewrite, composition) judged → { data, provider }
 *  • readerText(acc, C, L, code, o) — a new text: only the sentences the tokenizer accepts (every word in the course, at
 *    most one not learned yet)
 *  • tutorReply(acc, C, L, code, ctx, history, o) — the tutor's next message, its target-language lines checked
 *  • notes(acc, C, L, code, fid, wanted, o) — comparison notes for the learner's languages the course has none for
 *  • runTask(acc, rec, data, task, o) — one task of the queue answered with the key on this device (Claude repairs it
 *    until the course's own check accepts it) → the answer, for the caller to merge
 *  • checkPasted(rec, data, task, text, peers) — the answer pasted by the learner (copy / paste way)
 *  • pollInbox(acc, store, { only }) — the connector's answers: each checked again, merged through the store, then the
 *    inbox emptied; one poll at a time → how many were merged
 * Every call that asks an AI rejects with the client's error (its code: ai.*), as LangLlm does.
 */
import { textOf } from '../../../kernel/text.ts';
import type { Clock } from '../../../ports/clock.ts';
import type { AiProviderId } from '../../../ports/ai.ts';
import type { LangInbox, LangLlm, LlmJsonAnswer } from '../../../ports/lang-claude.ts';
import type * as LangApi from '../domain/lang-api.ts';
import type { LangCourseData, LangRecord, LangTask } from '../domain/lang-claude.ts';
import type { Native } from '../domain/lang-native.ts';
import type { AiAnswerTask, CheckedText, TutorCtx } from '../domain/lang-prod.ts';

/** The reader's AI text as the model answers (lang-prod readerTask's schema). */
interface ReaderData {
  title: string;
  sentences: { text: string; gloss?: string }[];
}
import type { Course, Learner } from '../domain/lang-types.ts';

/** What this uses of the language runtime (window.NoemaLang). */
export type ClaudeCore = Pick<
  typeof LangApi,
  | 'aiTask'
  | 'readerTask'
  | 'tutorTask'
  | 'checkText'
  | 'known'
  | 'nativeRule'
  | 'ruleLangs'
  | 'LANGJOBS'
  | 'langTaskSpec'
  | 'langTaskText'
  | 'langTaskById'
  | 'checkLangAnswer'
>;

export interface ClaudeDeps {
  readonly llm: LangLlm;
  readonly inbox: LangInbox;
  readonly clock: Pick<Clock, 'now'>;
  readonly core: () => ClaudeCore;
  /** a problem that does not stop the work (an answer refused, a row that could not be merged) */
  readonly report: (where: string, problem: unknown) => void;
}

/** The learner's languages and the tutor's name, as the course page knows them. */
export interface AiContext {
  /** the language the AI writes its explanations in (the tutor's 🗣 choice, else the course's explanation language) */
  readonly chatLang?: string;
  readonly native?: Native | null;
  readonly tutorName?: string;
}

/** A line of the tutor's conversation. */
export interface TutorLine {
  readonly role: 'user' | 'assistant' | 'error';
  readonly text: string;
}

export interface TutorReply {
  readonly reply: string;
  /** the lines it writes in the language learned, each checked against the form index */
  readonly target: readonly string[];
  readonly check: readonly CheckedText[];
  readonly provider: AiProviderId;
}

export interface ReaderSentence {
  readonly text: string;
  readonly gloss: string;
  readonly check: CheckedText;
}

export interface ReaderText {
  readonly title: string;
  /** every sentence the AI wrote */
  readonly all: number;
  /** the sentences the tokenizer accepted */
  readonly sentences: readonly ReaderSentence[];
}

/** A comparison note written by the AI (D18): for one language, how it relates, the text. */
export interface AiNote {
  readonly for: string;
  readonly rel: 'same' | 'similar' | 'different' | 'new' | 'trap';
  readonly text: string;
  readonly ai: true;
}

/** A language the notes are wanted for: its code when known, and its name for the prompt. */
export interface WantedLang {
  readonly code?: string;
  readonly name: string;
}

export type PastedAnswer =
  | { readonly ok: true; readonly answer: unknown }
  | { readonly ok: false; readonly reason: 'closed' | 'not-json' }
  | { readonly ok: false; readonly reason: 'refused'; readonly errors: readonly string[] };

/** Where the course's records and content live (95_claude.js: the synced record, IndexedDB and the private cloud storage). */
export interface InboxStore<Ctx extends { readonly data: LangCourseData }> {
  record(course: string): LangRecord | null;
  putRecord(rec: LangRecord): void;
  /** the content a task of this record works on */
  content(rec: LangRecord): Promise<Ctx>;
  /** the library courses a core task compares with */
  peers(): Promise<LangCourseData[]>;
  /** merges a checked answer and stores everything */
  apply(rec: LangRecord, ctx: Ctx, task: LangTask, answer: unknown): Promise<unknown>;
}

/** An answer older than this that has no record any more is dropped from the inbox. */
export const INBOX_STALE_MS = 7 * 864e5;

const NOTES_SCHEMA = {
  type: 'object',
  required: ['notes'],
  properties: {
    notes: {
      type: 'array',
      items: {
        type: 'object',
        required: ['for', 'rel', 'text'],
        properties: {
          for: { type: 'string' },
          rel: { type: 'string', enum: ['same', 'similar', 'different', 'new', 'trap'] },
          text: { type: 'string' },
        },
      },
    },
  },
};

/** The prompt for comparison notes (D18; the prompt stays English, the notes are written in `explainLang`). */
export function notesPrompt(o: {
  readonly point: string;
  readonly langName: string;
  readonly summary: string;
  readonly wanted: readonly WantedLang[];
  readonly explainLang: string;
  readonly nativeRule: string;
}): string {
  return `You write short comparison notes for a language course. The point: "${o.point}" in ${o.langName}.
What the course says:
${o.summary}

For each of these languages the learner speaks, write ONE note (1–2 sentences, concrete, correct; give a word or form of that language when it helps) saying how the same point looks there and what transfers, what is new or what misleads: ${o.wanted.map(k => k.name + (k.code ? ` (code ${k.code})` : '')).join('; ')}.
Use "for" = the code given (or the name when there is none). rel = same | similar | different | new | trap. If you are not sure about a language, leave it out.
Format of a text: one short sentence stays a sentence; two or more points are a list ("- " at the start of each line); an example goes on its own line starting with "→ "; **bold** for the one key word or sentence, *italic* for words cited; no headings, links or HTML.
Write the notes in the language with code "${o.explainLang}". ${o.nativeRule}`;
}

export interface ClaudeService {
  provider(acc: string): AiProviderId | null;
  judge(
    acc: string,
    C: Course,
    L: Learner,
    code: string,
    task: AiAnswerTask,
    o?: AiContext,
  ): Promise<LlmJsonAnswer<Record<string, unknown>>>;
  readerText(acc: string, C: Course, L: Learner, code: string, o?: AiContext): Promise<ReaderText>;
  tutorReply(
    acc: string,
    C: Course,
    L: Learner,
    code: string,
    ctx: TutorCtx,
    history: readonly TutorLine[],
    o?: AiContext,
  ): Promise<TutorReply>;
  notes(
    acc: string,
    C: Course,
    L: Learner,
    code: string,
    fid: string,
    wanted: readonly WantedLang[],
    o: { readonly langName: string; readonly native?: Native | null },
  ): Promise<AiNote[]>;
  runTask(
    acc: string,
    rec: LangRecord,
    data: LangCourseData,
    task: LangTask,
    o?: { readonly peers?: LangCourseData[]; readonly signal?: AbortSignal; readonly onRepair?: (problems: number) => void },
  ): Promise<unknown>;
  /** what the learner copies for a task (the copy / paste way) */
  taskText(rec: LangRecord, data: LangCourseData, task: LangTask, peers?: LangCourseData[]): string;
  checkPasted(rec: LangRecord | null, data: LangCourseData, taskId: string, text: string, peers?: LangCourseData[]): PastedAnswer;
  pollInbox<Ctx extends { readonly data: LangCourseData }>(
    acc: string,
    store: InboxStore<Ctx>,
    o?: { readonly only?: string | null },
  ): Promise<number>;
}

const isCore = (N: ClaudeCore, task: LangTask): boolean => task.kind === N.LANGJOBS.KIND.core;

export function claudeService(d: ClaudeDeps): ClaudeService {
  const { llm, inbox } = d;
  const chatLangOf = (C: Course, o?: AiContext): string => o?.chatLang || C.explainLang;

  async function poll1<Ctx extends { readonly data: LangCourseData }>(
    acc: string,
    store: InboxStore<Ctx>,
    only: string | null,
  ): Promise<number> {
    if (!inbox.signedIn(acc)) return 0;
    const N = d.core(),
      IN = N.LANGJOBS.IN;
    let n = 0,
      refused = 0;
    try {
      const rows = (await inbox.rows(IN))
        .filter(r => !only || r.key.startsWith(IN + only + ':'))
        .sort((a, b) => a.key.localeCompare(b.key));
      if (!rows.length) return 0;
      await inbox.pull(acc).catch((e: unknown) => {
        d.report('langjobs.pull', e); // the records of this device are merged against; another device's merge is seen next time
      });
      const ctxs = new Map<string, Ctx>(),
        done: string[] = [];
      let peers: LangCourseData[] | null = null;
      for (const r of rows) {
        const cid = r.key.slice(IN.length).split(':')[0] ?? '';
        let e: { task?: string; data?: unknown } | null = null;
        try {
          e = JSON.parse(r.value) as { task?: string; data?: unknown } | null;
        } catch {
          e = null; // a row that is not JSON: dropped below
        }
        const rec = store.record(cid);
        if (!rec || !e) {
          if (!e || d.clock.now() - (Date.parse(r.updatedAt) || 0) > INBOX_STALE_MS) done.push(r.key);
          continue;
        }
        const task = N.langTaskById(rec, e.task);
        if (!task) {
          done.push(r.key); // merged already (here or on another device)
          continue;
        }
        try {
          const ctx = ctxs.get(cid) ?? (await store.content(rec));
          ctxs.set(cid, ctx);
          if (isCore(N, task)) peers ??= await store.peers();
          const errs = N.checkLangAnswer(rec, ctx.data, task, e.data, { peers: isCore(N, task) ? (peers ?? []) : [] });
          if (errs.length) {
            d.report('langjobs.refused', errs);
            task.status = 'refused';
            task.error = errs.slice(0, 5).join('; ');
            task.errorInfo = null;
            store.putRecord(rec);
            refused++;
          } else {
            await store.apply(rec, ctx, task, e.data);
            n++;
          }
          done.push(r.key);
        } catch (x) {
          d.report('langjobs.merge', x); // kept in the inbox: tried again at the next poll
        }
      }
      // a record changed (merged, or a task marked refused: P1-R1-16) reaches the cloud before its answers leave the inbox
      if (n || refused)
        await inbox.push(acc).catch((x: unknown) => {
          d.report('langjobs.push', x);
        }); // the records reach the cloud before their answers leave the inbox
      for (const k of done)
        await inbox.remove(k).catch((x: unknown) => {
          d.report('langjobs.delete', x);
        });
    } catch (x) {
      d.report('langjobs.poll', x);
    }
    return n;
  }
  let chain: Promise<number> = Promise.resolve(0);

  return {
    provider(acc) {
      try {
        return llm.provider(acc);
      } catch {
        return null; // a client that cannot say (not loaded yet): no AI now
      }
    },
    judge(acc, C, L, code, task, o) {
      const t = d.core().aiTask(C, L, code, task, { chatLang: chatLangOf(C, o), native: o?.native ?? null });
      return llm.json<Record<string, unknown>>({
        acc,
        system: t.system,
        prompt: t.prompt,
        schema: t.schema,
        name: t.name,
        repairs: 1,
        maxTokens: 8000,
      });
    },
    async readerText(acc, C, L, code, o) {
      const N = d.core(),
        k = N.known(C, L, code),
        t = N.readerTask(C, L, code, { k, chatLang: chatLangOf(C, o), native: o?.native ?? null });
      const r = await llm.json<ReaderData>({
        acc,
        system: t.system,
        prompt: t.prompt,
        schema: t.schema,
        name: t.name,
        validate: t.validate,
        repairs: 2,
        maxTokens: 8000,
      });
      const rows = r.data.sentences.map(x => ({ text: x.text, gloss: x.gloss ?? '', check: N.checkText(C, code, x.text, k.R) }));
      return {
        title: r.data.title,
        all: rows.length,
        sentences: rows.filter(x => !x.check.unknown.length && x.check.unlearned.length <= 1),
      };
    },
    async tutorReply(acc, C, L, code, ctx, history, o) {
      const N = d.core(),
        k = N.known(C, L, code);
      const task = N.tutorTask(C, L, code, ctx, {
        k,
        chatLang: chatLangOf(C, o),
        tutorName: o?.tutorName ?? '',
        native: o?.native ?? null,
      });
      const convo = history
        .filter(m => m.role !== 'error')
        .map(m => `${m.role === 'user' ? 'Learner' : 'Tutor'}: ${m.text}`)
        .join('\n\n');
      const r = await llm.json<{ reply: string; target?: unknown[] }>({
        acc,
        system: task.system,
        prompt: `The conversation so far:\n\n${convo}\n\nWrite the tutor's next message.`,
        schema: task.schema,
        name: task.name,
        repairs: 1,
        maxTokens: 6000,
      });
      const target = (r.data.target ?? []).filter((x): x is string => typeof x === 'string' && !!x.trim());
      return { reply: r.data.reply, target, check: target.map(t => N.checkText(C, code, t, k.R)), provider: r.provider };
    },
    async notes(acc, C, L, code, fid, wanted, o) {
      const N = d.core(),
        g = C.lang[code]?.grammar[fid] as { summary?: string } | undefined;
      const prompt = notesPrompt({
        point: textOf(C.functions[fid]?.title ?? ''),
        langName: o.langName,
        summary: g?.summary ?? '',
        wanted,
        explainLang: C.explainLang,
        nativeRule: N.nativeRule(o.native ?? null, N.ruleLangs(C, L, o.native ?? null)),
      });
      const r = await llm.json<{ notes?: Omit<AiNote, 'ai'>[] }>({ acc, name: 'notes', schema: NOTES_SCHEMA, prompt });
      return (r.data.notes ?? []).map(n => ({ ...n, ai: true as const }));
    },
    async runTask(acc, rec, data, task, o = {}) {
      const N = d.core(),
        peers = o.peers ?? [],
        sp = N.langTaskSpec(rec, data, task, { peers });
      const r = await llm.json<unknown>({
        acc,
        provider: 'claude',
        name: 'answer',
        system: sp.system,
        prompt: sp.prompt,
        schema: sp.schema as object,
        maxTokens: 32000,
        repairs: 2,
        validate: x => N.checkLangAnswer(rec, data, task, x, { peers }),
        onRepair: errs => o.onRepair?.(errs.length),
        ...(o.signal ? { signal: o.signal } : {}),
      });
      return r.data;
    },
    taskText: (rec, data, task, peers = []) => d.core().langTaskText(rec, data, task, { mode: 'paste', peers }),
    checkPasted(rec, data, taskId, text, peers = []) {
      const N = d.core(),
        task = rec ? N.langTaskById(rec, taskId) : null;
      if (!rec || !task) return { ok: false, reason: 'closed' };
      let answer: unknown;
      try {
        answer = llm.parseJSON(text);
      } catch {
        return { ok: false, reason: 'not-json' };
      }
      const errors = N.checkLangAnswer(rec, data, task, answer, { peers: isCore(N, task) ? peers : [] });
      return errors.length ? { ok: false, reason: 'refused', errors } : { ok: true, answer };
    },
    pollInbox(acc, store, o = {}) {
      // one poll at a time: a second call waits for the running one, then looks again
      chain = chain.catch(() => 0).then(() => poll1(acc, store, o.only ?? null));
      return chain;
    },
  };
}

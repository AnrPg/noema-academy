/**
 * ✨ Making a subject with Claude and connecting Claude (docs/CLAUDE_CONNECTOR.md): the guide's use cases over narrow ports
 * of what the page has today — the Claude API's jobs (engine/claude.js), the source files (engine/srcfiles.js), the cloud's
 * sign-in and its OAuth 2.1 consent (engine/cloud.js). The composition root adapts the older globals to them at call time,
 * so phase P4 can swap the adapters without a change here.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../../kernel/result.ts';
import type { ClaudeJob, JobPack, Usage } from '../domain/claude-guide.ts';
import { newSubjectId } from '../domain/claude-guide.ts';

/* ---------------- ports ---------------- */

/** The learner's Claude API key: on this device only (remembered, or for this tab). */
export interface ClaudeKeys {
  get(acc: string): string;
  set(acc: string, key: string, remember: boolean): void;
  remembered(acc: string): boolean;
  looksValid(key: string): boolean;
}
export interface ClaudeModel {
  readonly id: string;
  readonly name: string;
}
export interface JobRunOptions {
  onLog(text: string): void;
  onUpdate(job: ClaudeJob): void;
  readonly signal: AbortSignal;
}
export interface NewJob {
  readonly acc: string;
  readonly key: string;
  readonly model: string;
  readonly title: string;
  readonly subjectId: string;
  readonly language: string;
  readonly goal: string;
  readonly notes: string;
  readonly links: readonly string[];
  readonly files: readonly File[];
  readonly budget: number;
  readonly brief: string;
  onLog(text: string): void;
}
/** The Claude API with the learner's key (engine/claude.js). */
export interface ClaudeApi {
  readonly Key: ClaudeKeys;
  models(key: string): Promise<ClaudeModel[]>;
  defaultModel(list: readonly ClaudeModel[]): string;
  cost(usage: Usage, model: string): number;
  jobs(acc: string): Promise<ClaudeJob[]>;
  create(job: NewJob): Promise<ClaudeJob>;
  run(job: ClaudeJob, key: string, o: JobRunOptions): Promise<void>;
  answer(job: ClaudeJob, key: string, text: string, o: JobRunOptions): Promise<void>;
  saveJob(job: ClaudeJob): Promise<unknown>;
  deleteJob(id: string): Promise<unknown>;
}
/** The source files kept beside a subject (engine/srcfiles.js). */
export interface SourceFiles {
  attachPackaged(
    acc: string,
    pack: JobPack,
    fileOf: (path: string) => Blob | null,
  ): Promise<{ attached: readonly unknown[]; missing: readonly string[]; bad: readonly string[] }>;
  attachActivityFiles(acc: string, pack: JobPack, fileOf: (path: string) => Blob | null): Promise<{ missing: readonly string[] }>;
  index(acc: string, subject: string): Readonly<Record<string, unknown>>;
  packaged(pack: JobPack): readonly { readonly id: string }[];
  match<S extends { readonly id: string }>(sources: readonly S[], files: readonly File[]): [S, File][];
  put(acc: string, subject: string, source: string, file: File): Promise<unknown>;
}
/** Where a failure that the learner need not see goes (NoemaCore.errors). */
export type Report = (e: unknown, where: string) => void;

/* ---------------- way A: a job ---------------- */

export interface ClaudePrefs {
  setBudget(acc: string, dollars: number): void;
  setModel(acc: string, model: string): void;
}
export interface StartForm {
  readonly acc: string;
  readonly key: string;
  readonly model: string;
  readonly title: string;
  readonly language: string;
  readonly goal: string;
  readonly notes: string;
  readonly links: readonly string[];
  readonly files: readonly File[];
  readonly budget: number;
  readonly brief: string;
}
/** Starts a job: the limit and the model are remembered for the next one, the subject gets a free id. */
export async function startJob(
  deps: { claude: ClaudeApi; prefs: ClaudePrefs; taken: (id: string) => boolean; now: () => number },
  f: StartForm,
  onLog: (text: string) => void,
): AsyncResult<ClaudeJob> {
  deps.prefs.setBudget(f.acc, f.budget);
  deps.prefs.setModel(f.acc, f.model);
  const subjectId = newSubjectId(f.title, deps.taken, deps.now());
  try {
    return ok(await deps.claude.create({ ...f, subjectId, onLog }));
  } catch (e) {
    return err(NoemaError.from(e));
  }
}

/** What attaching a finished job's files did: how many were attached, the names that could not be. */
export interface Attached {
  readonly attached: number;
  readonly bad: readonly string[];
}
/** After a job: attach its source files — first those Claude packaged (exact, checked), then the learner's own uploads for
    any source left without a file (matched by name). The packaged files are dropped from the job once attached. */
export async function attachJobFiles(
  deps: { files: SourceFiles; claude: ClaudeApi; report: Report },
  acc: string,
  j: ClaudeJob,
): Promise<Attached> {
  const pack = j.pack;
  if (!pack) return { attached: 0, bad: [] };
  const SF = deps.files,
    sid = pack.subject.id,
    bundle = j.bundleFiles;
  let n = 0;
  const bad: string[] = [];
  if (bundle && Object.keys(bundle).length) {
    const fileOf = (path: string): Blob | null => bundle[path] ?? null;
    const r = await SF.attachPackaged(acc, pack, fileOf);
    n += r.attached.length;
    bad.push(...r.missing, ...r.bad);
    // h5p@1: the .h5p files beside the pack
    try {
      bad.push(...(await SF.attachActivityFiles(acc, pack, fileOf)).missing);
    } catch (e) {
      deps.report(e, 'loader.claude.activityFiles');
    }
  }
  if (j.sourceBlobs?.length) {
    const have = SF.index(acc, sid),
      pk = new Set(SF.packaged(pack).map(x => x.id));
    const left = (pack.sources?.sources ?? []).filter(s => !have[s.id] && !pk.has(s.id));
    for (const [src, f] of SF.match(left, j.sourceBlobs)) {
      try {
        await SF.put(acc, sid, src.id, f);
        n++;
      } catch (e) {
        deps.report(e, 'loader.claude.sourceFile');
      }
    }
  }
  if (j.bundleFiles) {
    j.bundleFiles = null;
    deps.claude.saveJob(j).catch((e: unknown) => {
      deps.report(e, 'loader.claude.job');
    });
  }
  return { attached: n, bad };
}

/* ---------------- the connector's OAuth consent ---------------- */

export interface OauthDetails {
  readonly redirect_uri?: string;
  readonly redirect_url?: string;
  readonly client?: { readonly client_name?: string } | null;
}
/** The cloud's sign-in and the OAuth 2.1 server's authorizations (engine/cloud.js over Supabase Auth). */
export interface CloudAuth {
  session(): { readonly user?: { readonly email?: string } } | null;
  signIn(email: string, password: string): Promise<unknown>;
  signUp(email: string, password: string, name: string): Promise<{ readonly session?: unknown } | null | undefined>;
  recover(email: string): Promise<unknown>;
  signOut(): Promise<unknown>;
  oauthDetails(id: string): Promise<OauthDetails | null>;
  oauthConsent(id: string, action: 'approve' | 'deny'): Promise<{ readonly redirect_url?: string; readonly redirect_to?: string } | null>;
}
/** What the consent page does next: go on (the server decided already), ask the learner, or sign in again once. */
export type ConsentPlan =
  | { readonly kind: 'redirect'; readonly url: string }
  | { readonly kind: 'ask'; readonly details: OauthDetails | null }
  | { readonly kind: 'signInAgain' };

/** Reads the authorization: a sign-in the server no longer accepts (expired, or from another backend) is signed out here
    and asked once more (`retried`: it was asked already). */
export async function consentPlan(cloud: CloudAuth, authId: string, retried: boolean): AsyncResult<ConsentPlan> {
  let det: OauthDetails | null;
  try {
    det = await cloud.oauthDetails(authId);
  } catch (e) {
    if ((e as { code?: unknown } | null)?.code === 'auth.session_expired' && !retried) {
      await cloud.signOut();
      return ok({ kind: 'signInAgain' });
    }
    return err(NoemaError.from(e));
  }
  if (det?.redirect_url && !det.client) return ok({ kind: 'redirect', url: det.redirect_url });
  return ok({ kind: 'ask', details: det });
}

/** The learner's answer: → where the OAuth server sends them back (null: nowhere, the page says it is done). */
export async function answerConsent(cloud: CloudAuth, authId: string, action: 'approve' | 'deny'): AsyncResult<string | null> {
  try {
    const r = await cloud.oauthConsent(authId, action);
    return ok(r?.redirect_url || r?.redirect_to || null);
  } catch (e) {
    return err(NoemaError.from(e));
  }
}

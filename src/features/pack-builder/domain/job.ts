/**
 * A job of the pack builder ("Create with Claude" inside the app, docs/CLAUDE_CONNECTOR.md §A): what to build, the
 * conversation so far (the agent's transcript, opaque here), what it cost, its state and its progress log. A job is
 * saved after every step on this device, so a closed tab or a network error is resumed where it stopped. The record's
 * fields are the ones engine/claude.js stored (the job store keeps the jobs made before), and the Roadmaps' and the
 * library's screens read them.
 */
import type { ErrorParams } from '../../../kernel/errors.ts';
import type { AgentStep, TranscriptMessage } from '../../../ports/code-agent.ts';
import type { Json } from '../../../ports/common.ts';

export type JobStatus = 'starting' | 'running' | 'paused' | 'budget' | 'question' | 'done' | 'error' | 'failed';

export interface JobUsage {
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
  searches?: number;
}

export interface JobFile {
  readonly name: string;
  readonly type: string;
  readonly size: number;
  readonly fileId: string;
}

/** A picture the agent fetched (kept for the pack's import). */
export interface JobPicture {
  readonly data: string;
  readonly w: number;
  readonly h: number;
  readonly mime: string;
  readonly url: string;
}

export interface PackJob {
  readonly id: string;
  readonly acc: string;
  model: string;
  title: string;
  subjectId: string;
  language?: string;
  goal?: string;
  notes?: string;
  links: string[];
  budget: number;
  kind: 'subject' | 'node';
  brief: string;
  meta: unknown;
  readonly created: number;
  status: JobStatus;
  usage: JobUsage;
  log: { t: number; m: string }[];
  messages: TranscriptMessage[];
  containerId: string | null;
  outputIds: string[];
  images: Record<string, JobPicture>;
  turns: number;
  files: JobFile[];
  skillId?: string;
  /** The learner's files (this device): attached to the matching sources at import (👁 preview). */
  sourceBlobs?: Blob[];
  pdfAsDoc?: boolean;
  noSearch?: boolean;
  noFetch?: boolean;
  maxTurns?: number;
  maxSearches?: number;
  error?: string | null;
  errorInfo?: { code: string | null; params: ErrorParams; message?: string } | null;
  question?: string | null;
  result?: { subjectId: string };
  pack?: Pack;
  /** The package's files until the pack is imported. */
  bundleFiles?: Record<string, Blob> | null;
}

/** A pack as far as the builder reads it. */
export interface Pack {
  subject: { id: string };
  chapters: unknown[];
  media?: Record<string, PackMedia>;
  [k: string]: unknown;
}
export interface PackMedia {
  data?: string;
  mime?: string;
  fetch?: string;
  url?: string;
  w?: number;
  h?: number;
  [k: string]: unknown;
}

export interface NewJob {
  readonly acc: string;
  readonly model: string;
  readonly title: string;
  readonly subjectId: string;
  readonly language?: string;
  readonly goal?: string;
  readonly notes?: string;
  readonly links?: readonly string[];
  readonly budget?: number;
  readonly kind?: 'subject' | 'node';
  readonly brief?: string;
  readonly meta?: unknown;
}

export function newJob(o: NewJob, id: string, now: number): PackJob {
  return {
    id,
    acc: o.acc,
    model: o.model,
    title: o.title,
    subjectId: o.subjectId,
    ...(o.language !== undefined ? { language: o.language } : {}),
    ...(o.goal !== undefined ? { goal: o.goal } : {}),
    ...(o.notes !== undefined ? { notes: o.notes } : {}),
    links: [...(o.links ?? [])],
    budget: o.budget ?? 20,
    kind: o.kind ?? 'subject',
    brief: o.brief ?? '',
    meta: o.meta ?? null,
    created: now,
    status: 'starting',
    usage: {},
    log: [],
    messages: [],
    containerId: null,
    outputIds: [],
    images: {},
    turns: 0,
    files: [],
  };
}

/** A pack: a subject with an id and at least one chapter. */
export const isPack = (p: unknown): p is Pack => {
  const x = p as Pack | null;
  return (
    !!x &&
    typeof x === 'object' &&
    typeof x.subject === 'object' &&
    typeof x.subject.id === 'string' &&
    !!x.subject.id &&
    Array.isArray(x.chapters) &&
    x.chapters.length > 0
  );
};

/** The usage of a turn added to the job's. */
export function addUsage(u: JobUsage, t: { input: number; output: number; cacheRead: number; cacheWrite: number; searches: number }): void {
  u.input = (u.input ?? 0) + t.input;
  u.output = (u.output ?? 0) + t.output;
  u.cacheRead = (u.cacheRead ?? 0) + t.cacheRead;
  u.cacheWrite = (u.cacheWrite ?? 0) + t.cacheWrite;
  u.searches = (u.searches ?? 0) + t.searches;
}

/** The progress log keeps the newest 400 lines. */
export function logLine(job: PackJob, m: string, t: number): void {
  job.log.push({ t, m });
  if (job.log.length > 400) job.log.splice(0, job.log.length - 400);
}

/** What the agent's web image tool returns (JSON for the agent). */
export const pictureResult = (
  got: { url: string; w: number; h: number; mime: string; pw?: number; ph?: number },
  asked: string,
  note: string,
): Json => ({
  ok: true,
  url: got.url || asked,
  w: got.w,
  h: got.h,
  mime: got.mime,
  ...(got.pw ? { shown_at: `${got.pw}×${got.ph ?? 0}` } : {}),
  note,
});

/** One progress line for a step of the agent (in the UI language through `t`; the agent's own text stays as written). */
export function stepLine(s: AgentStep, t: (key: string, params?: Record<string, string | number>) => string): string {
  const base = (p: string): string => p.split('/').pop() ?? '';
  switch (s.kind) {
    case 'text':
      return s.text.trim() ? '💬 ' + (s.text.trim().split('\n')[0] ?? '').slice(0, 220) : '';
    case 'search':
      return '🔎 ' + t('err.ui.claude.searching', { query: s.query });
    case 'fetch':
      return '📖 ' + t('err.ui.claude.reading', { url: s.url.replace(/^https?:\/\//, '').slice(0, 90) });
    case 'command': {
      const c = s.command;
      return (
        '🛠️ ' +
        (/make_pack/.test(c)
          ? t('err.ui.claude.building')
          : /pdf_text|pdftotext/.test(c)
            ? t('err.ui.claude.readingPdf')
            : /extract_images/.test(c)
              ? t('err.ui.claude.findingPictures')
              : /svgkit|Diagram|Plot/.test(c)
                ? t('err.ui.claude.drawing')
                : /chapters|json\.dump/.test(c)
                  ? t('err.ui.claude.writingChapters')
                  : t('err.ui.claude.working', { command: (c.split('\n')[0] ?? '').slice(0, 90) }))
      );
    }
    case 'file':
      return '📝 ' + t(s.view ? 'err.ui.claude.fileReading' : 'err.ui.claude.fileWriting', { file: base(s.path) });
    case 'tool': {
      const input = (s.input ?? {}) as { url?: Json; query?: Json };
      const str = (v: Json | undefined): string => (typeof v === 'string' ? v : '');
      if (s.name === 'noema_web_image') return '🖼️ ' + t('err.ui.claude.fetchingPicture', { file: base(str(input.url)).slice(0, 80) });
      if (s.name === 'noema_image_search') return '🔎 ' + t('err.ui.claude.searchingPictures', { query: str(input.query).slice(0, 80) });
      return '';
    }
  }
}

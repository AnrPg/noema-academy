/* The result of a check (the owner's pick 4 A): the list of the task's conditions, each ✓ or ✗ with what Noema found and, when it
   does not hold, what the task wants; the API call that read it in a tooltip; the score as a bar with its maths in a tooltip; a dot
   for each attempt. When the tool could not read a part (a stopped SQL warehouse, no Foundry folder, a part the key may not
   read: the snapshot's `partial`, review T9), a short note above the list says so and what to do, and each condition on that
   part says "not read" with the reason, its detail in the tooltip. A grade from a published pack that is not this copy of the
   course (review 2 U6) gets a calm note above the list: update the course to check the task. The runtime announces the verdict
   in its one live region. */
import type { Assertion, SavedFile, SavedProblem, ToolCheckReport } from '../../contracts/tool-task.ts';
import type { PartialPart } from './session.ts';
import { h } from '../dom.ts';
import { icon } from './icons.ts';
import { chip, dayAndTime, info, type T } from './kit.ts';

/** a save older than this, when the check read it, is shaded (Q2 A: the learner may have changes they have not saved) */
const SAVED_OLD_MS = 10 * 60_000;

/** the lines above a program's result (Q2 A of phase 5): which saved file the check read (the learner's work among the
    targets: review 2 Q1) and when it was saved; a file that is not saved yet, or cannot be read, says so instead, and so do the
    task's other targets that could not be read (review P13). An old save is told by its icon and its words, not by the colour
    alone (review 2 Q7). Used by the streamed program (desktop.ts) and by a program on the learner's computer (local.ts) */
export function savedLines(t: T, saved: SavedFile, checkedAt: number, now: number): HTMLElement[] {
  const savedMs = saved.at ? Date.parse(saved.at) : NaN;
  const problemLine = (file: string, p: SavedProblem): string =>
    t(
      p === 'missing'
        ? 'engine.act.tool.desk.notSaved'
        : p === 'too-big'
          ? 'engine.act.tool.desk.fileTooBig'
          : p === 'not-read'
            ? 'engine.act.tool.desk.notRead'
            : 'engine.act.tool.desk.fileUnreadable',
      { file },
    );
  const when = Number.isFinite(savedMs) ? dayAndTime(savedMs, now) : null;
  const line = saved.problem
    ? problemLine(saved.file, saved.problem)
    : when
      ? when.today
        ? t('engine.act.tool.desk.savedAt', { file: saved.file, time: when.time })
        : t('engine.act.tool.desk.savedAtOn', { file: saved.file, date: when.date, time: when.time })
      : '';
  const lines: { text: string; problem: boolean; old: boolean }[] = [];
  if (line) lines.push({ text: line, problem: !!saved.problem, old: !saved.problem && checkedAt - savedMs > SAVED_OLD_MS });
  for (const o of saved.others ?? []) lines.push({ text: problemLine(o.file, o.problem), problem: true, old: false });
  return lines.map((l, i) =>
    h(
      'p',
      { class: 'tt-saved' + (l.problem || l.old ? ' old' : ''), 'data-k': i ? 'saved-other' : 'saved' },
      icon(document, l.problem || l.old ? 'alert' : 'clock'),
      h('span', {}, l.text, l.old ? ' ' + t('engine.act.tool.desk.savedOld') : ''),
      i ? '' : info(t('engine.act.tool.desk.savedTip')),
    ),
  );
}

/* i18n-ignore-start */ // the vendors' API calls, by the first parts of a path (code, not text)
const API: readonly (readonly [RegExp, string])[] = [
  [/^s3\.buckets.*\.versioning/, 's3:GetBucketVersioning'],
  [/^s3\.buckets.*\.(objects|objectCount|truncated)/, 's3:ListObjectsV2'],
  [/^s3\.buckets.*\.region/, 's3:GetBucketLocation'],
  [/^s3/, 's3:ListAllMyBuckets'],
  [/^iam\.users.*\.policies/, 'iam:ListUsers, iam:ListAttachedUserPolicies'],
  [/^iam\.users/, 'iam:ListUsers'],
  [/^iam\.roles.*\.policies/, 'iam:ListRoles, iam:ListAttachedRolePolicies'],
  [/^iam\.roles/, 'iam:ListRoles'],
  [/^iam/, 'iam:ListPolicies'],
  [/^lambda/, 'lambda:ListFunctions'],
  [/^dynamodb\.tables\[[^\]]*\]\./, 'dynamodb:ListTables, dynamodb:DescribeTable'],
  [/^dynamodb/, 'dynamodb:ListTables'],
  [/^unity\.catalogs.*\.tables/, 'GET /api/2.1/unity-catalog/tables'],
  [/^unity\.catalogs.*\.schemas/, 'GET /api/2.1/unity-catalog/schemas'],
  [/^unity/, 'GET /api/2.1/unity-catalog/catalogs'],
  [/^warehouses/, 'GET /api/2.0/sql/warehouses'],
  [/^jobs/, 'GET /api/2.2/jobs/list'],
  [/^clusters/, 'GET /api/2.1/clusters/list'],
  [/^workspace/, 'GET /api/2.0/workspace/list'],
  [/^sql/, 'POST /api/2.0/sql/statements'],
  [/^workspaces.*\.tables/, 'GET /v1/workspaces/{id}/lakehouses/{id}/tables'],
  [/^workspaces.*\.items/, 'GET /v1/workspaces/{id}/items'],
  [/^workspaces/, 'GET /v1/workspaces'],
  [/^ontologies.*\.objectTypes/, 'GET /api/v2/ontologies/{ontology}/objectTypes'],
  [/^ontologies/, 'GET /api/v2/ontologies'],
  [/^datasets.*\.schema/, 'GET /api/v2/datasets/{rid}/getSchema'],
  [/^datasets.*\.branches/, 'GET /api/v2/datasets/{rid}/branches'],
  [/^datasets/, 'GET /api/v2/filesystem/folders/{rid}/children'],
];
/* i18n-ignore-end */

/** the API call that read a path (for the ⓘ of a condition) */
export const apiOf = (path: string): string => API.find(([re]) => re.test(path))?.[1] ?? path.split(/[.[]/)[0] ?? path;

const json = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v));

/** the words of a part the tool could not read: [short, what to do] (keys of i18n/engine) */
export const PARTIAL_WORDS: Readonly<Record<string, readonly [string, string]>> = {
  'warehouse.not_running': ['engine.act.tool.partial.warehouse', 'engine.act.tool.partial.warehouseDo'],
  'scope.missing': ['engine.act.tool.partial.noScope', 'engine.act.tool.partial.noScopeDo'],
  'scope.not_found': ['engine.act.tool.partial.scopeGone', 'engine.act.tool.partial.scopeGoneDo'],
  'tool.denied': ['engine.act.tool.partial.denied', 'engine.act.tool.partial.deniedDo'],
  'dependency.timeout': ['engine.act.tool.partial.timeout', 'engine.act.tool.partial.timeoutDo'],
  // Fusion on the learner's computer (fusion@1, docs/adr/084): the add-in's partial answers
  'fusion.busy': ['engine.act.tool.partial.fusionBusy', 'engine.act.tool.partial.fusionBusyDo'],
  'fusion.timeout': ['engine.act.tool.partial.fusionSlow', 'engine.act.tool.partial.fusionSlowDo'],
  'fusion.too_big': ['engine.act.tool.partial.fusionBig', 'engine.act.tool.partial.fusionBigDo'],
  'fusion.no_design': ['engine.act.tool.partial.fusionNone', 'engine.act.tool.partial.fusionNoneDo'],
};
const partialWords = (code: string): readonly [string, string] =>
  PARTIAL_WORDS[code] ?? ['engine.act.tool.partial.unread', 'engine.act.tool.partial.unreadDo'];
/** the part of the snapshot a path reads (its first key: "sql", "datasets", "s3") */
export const partOf = (path: string): string => path.split(/[.[]/)[0] ?? path;

/** what the task wants of a condition, in a few words */
export function wantOf(t: T, a: Assertion | undefined): string {
  if (!a) return '';
  const range = (): string =>
    a.min !== undefined && a.max !== undefined
      ? `${String(a.min)}–${String(a.max)}`
      : a.min !== undefined
        ? `≥ ${String(a.min)}`
        : a.max !== undefined
          ? `≤ ${String(a.max)}`
          : '';
  switch (a.op) {
    case 'exists':
      return t('engine.act.tool.want.exists');
    case 'absent':
      return t('engine.act.tool.want.absent');
    case 'equals':
      return json(a.value);
    case 'includes':
      return t('engine.act.tool.want.includes', { value: json(a.value) });
    case 'matches':
      return `/${a.pattern ?? ''}/`;
    case 'range':
      return range();
    case 'count':
      return t('engine.act.tool.want.count', { range: range() });
    default:
      return '';
  }
}

export interface ResultView {
  /** the time it was read (in the learner's language) and where ("your LocalStack") */
  readonly at: string;
  readonly where: string;
  readonly hintsUsed: number;
  readonly attempts: readonly boolean[];
  /** the parts the tool could not read */
  readonly partial?: readonly PartialPart[];
  /** opens Settings › Accounts at the tool's page (a Foundry folder to set), where the app has it */
  readonly manage?: () => void;
  /** graded with a published pack that is not this copy of the course (review 2 U6): a note asks the learner to update it */
  readonly outdated?: boolean;
  /** the id of the verdict's heading (the runtime moves the focus there after a check) */
  readonly headingId?: string;
  /** whether a failed condition may show what the task wants: only once a hint of a step that closes it was taken (the owner's
      pick, 2026-12-24: the hint's ×0.85 keeps its meaning); without it, every condition shows it */
  readonly wantShown?: (checkId: string) => boolean;
}

/** the result of one check */
export function resultList(
  t: T,
  num: (n: number) => string,
  report: ToolCheckReport,
  assertions: readonly Assertion[],
  label: (key: string | null, a: Assertion | undefined) => string,
  v: ResultView,
): HTMLElement {
  const held = report.results.filter(r => r.ok).length,
    total = report.results.length;
  const all = held === total && total > 0;
  const tw = report.results.reduce((s, r) => s + r.weight, 0) || 1;
  const share = Math.round((report.results.filter(r => r.ok).reduce((s, r) => s + r.weight, 0) / tw) * 100);
  const pct = Math.round(report.score * 100);
  const maths = v.hintsUsed
    ? t('engine.act.tool.scoreMath', { held, total, share: num(share), hints: v.hintsUsed, score: num(pct) })
    : t('engine.act.tool.scoreMathNoHint', { held, total, share: num(share), score: num(pct) });
  const byId = new Map(assertions.map(a => [a.id, a] as const));
  const unread = new Map((v.partial ?? []).map(p => [p.key, p] as const));
  const conds = h(
    'ul',
    { class: 'tt-conds' },
    ...report.results.map(r => {
      const a = byId.get(r.id);
      const gap = !r.ok && a ? unread.get(partOf(a.path)) : undefined;
      // exists and absent ask whether something is there, not what it is: "present", not the whole object
      // a result read back from the state has no values (they never leave the page: review 2 U7): no "found …" then, unless
      // nothing was there or the question is only whether something is
      const found = gap
        ? t(partialWords(gap.code)[0])
        : r.found === 0
          ? t('engine.act.tool.foundNothing')
          : a?.op === 'exists' || a?.op === 'absent'
            ? t('engine.act.tool.want.exists')
            : (r.got ?? null);
      const api = gap
        ? `${t(partialWords(gap.code)[1], { part: gap.key })} ${t('engine.act.tool.readWith', { api: apiOf(a?.path ?? '') })}`
        : t('engine.act.tool.readWith', { api: apiOf(a?.path ?? '') });
      return h(
        'li',
        { class: r.ok ? 'ok' : gap ? 'bad unread' : 'bad' },
        h('span', { class: 'tt-dot ' + (r.ok ? 'ok' : 'bad') }, icon(document, r.ok ? 'check' : 'x')),
        h(
          'div',
          {},
          h(
            'span',
            { class: 'l' },
            h('span', { class: 'tt-sr' }, t(r.ok ? 'engine.act.tool.holds' : 'engine.act.tool.fails'), ' '),
            label(r.label, a),
          ),
          h(
            'span',
            { class: 'o' },
            gap || found === null ? null : [t('engine.act.tool.foundLabel'), ' '],
            found === null ? null : h('span', { class: gap ? 'why' : 'mono' }, found),
            r.ok || gap || (v.wantShown && !v.wantShown(r.id))
              ? null
              : [found === null ? '' : ' · ', t('engine.act.tool.wantLabel'), ' ', h('span', { class: 'mono want' }, wantOf(t, a))],
            ' ',
            h('button', { type: 'button', class: 'tt-infob', 'aria-label': api, 'data-tip': api }, icon(document, 'info')),
          ),
        ),
      );
    }),
  );
  // what the tool could not read: one short line per reason, what to do in it, before the list
  const codes = [...new Set((v.partial ?? []).map(p => p.code))];
  const notes = codes.length
    ? h(
        'div',
        { class: 'tt-partial', role: 'note' },
        ...codes.map(code => {
          const parts = (v.partial ?? []).filter(p => p.code === code).map(p => p.key);
          const [, todo] = partialWords(code);
          const go =
            v.manage && (code === 'scope.missing' || code === 'scope.not_found')
              ? h('button', { type: 'button', class: 'tt-lnk' }, t('engine.act.tool.manage'))
              : null;
          if (go && v.manage) go.addEventListener('click', v.manage);
          return h('p', {}, icon(document, 'alert'), h('span', {}, t(todo, { part: parts.join(', ') }), go ? ' ' : null, go));
        }),
      )
    : null;
  // the course has a newer version (review 2 U6): its conditions and what they want may be the copy's, not the published ones
  const outdated = v.outdated
    ? h(
        'div',
        { class: 'tt-partial tt-outdated', role: 'note' },
        h('p', {}, icon(document, 'info'), h('span', {}, t('engine.act.tool.packOutdated'))),
      )
    : null;
  const verdict = h(
    'h4',
    { class: 'tt-verdict', tabindex: '-1', ...(v.headingId ? { id: v.headingId } : {}) },
    h('span', { class: 'tt-dot ' + (all ? 'ok' : 'bad') }, icon(document, all ? 'check' : 'x')),
    h('span', {}, all ? t('engine.act.tool.allPass') : t('engine.act.tool.somePass', { n: held, total })),
    chip(v.at, { ico: 'clock', tip: t('engine.act.tool.readAt', { time: v.at, where: v.where }) }),
  );
  const score = h(
    'div',
    { class: 'tt-score', 'data-tip': maths, tabindex: '0', 'aria-label': `${t('engine.act.tool.score', { score: num(pct) })}. ${maths}` },
    h('span', { 'aria-hidden': 'true' }, t('engine.act.tool.score', { score: num(pct) })),
    h('span', { class: 'tt-bar', 'aria-hidden': 'true' }, h('i', { style: { width: `${String(pct)}%` } })),
  );
  const attempts = v.attempts.length
    ? h(
        'div',
        {
          class: 'tt-attempts',
          'data-tip': t('engine.act.tool.attemptsTip'),
          tabindex: '0',
          'aria-label': `${t('engine.act.tool.attempt', { n: v.attempts.length })}. ${t('engine.act.tool.attemptsTip')}`,
        },
        ...v.attempts.map(ok => h('i', { class: ok ? 'ok' : '', 'aria-hidden': 'true' })),
        h('span', { 'aria-hidden': 'true' }, t('engine.act.tool.attempt', { n: v.attempts.length })),
      )
    : null;
  return h('div', { class: 'tt-res' }, verdict, outdated, notes, conds, score, attempts);
}

/** the score, as the live region says it after a check whose verdict heading took the focus (review 2 U17) */
export function scoreWords(t: T, num: (n: number) => string, report: ToolCheckReport): string {
  return t('engine.act.tool.score', { score: num(Math.round(report.score * 100)) });
}

/** the words a screen reader hears after a check (the runtime's one live region): the verdict and the score */
export function verdictWords(t: T, num: (n: number) => string, report: ToolCheckReport): string {
  const held = report.results.filter(r => r.ok).length,
    total = report.results.length;
  const v = held === total && total > 0 ? t('engine.act.tool.allPass') : t('engine.act.tool.somePass', { n: held, total });
  return `${v}. ${t('engine.act.tool.score', { score: num(Math.round(report.score * 100)) })}`;
}

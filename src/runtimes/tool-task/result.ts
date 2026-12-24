/* The result of a check (the owner's pick 4 A): the list of the task's conditions, each ✓ or ✗ with what Noema found and, when it
   does not hold, what the task wants; the API call that read it in a tooltip; the score as a bar with its maths in a tooltip; a dot
   for each attempt. Announced politely to screen readers (aria-live). */
import type { Assertion, ToolCheckReport } from '../../contracts/tool-task.ts';
import { h } from '../dom.ts';
import { icon } from './icons.ts';
import { chip, type T } from './kit.ts';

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
  /** the time it was read (HH:MM) and where ("your LocalStack") */
  readonly at: string;
  readonly where: string;
  readonly hintsUsed: number;
  readonly attempts: readonly boolean[];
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
  const conds = h(
    'ul',
    { class: 'tt-conds' },
    ...report.results.map(r => {
      const a = byId.get(r.id);
      // exists and absent ask whether something is there, not what it is: "present", not the whole object
      const found =
        r.found === 0 || r.got === undefined
          ? t('engine.act.tool.foundNothing')
          : a?.op === 'exists' || a?.op === 'absent'
            ? t('engine.act.tool.want.exists')
            : r.got;
      const api = t('engine.act.tool.readWith', { api: apiOf(a?.path ?? '') });
      return h(
        'li',
        { class: r.ok ? 'ok' : 'bad' },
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
            t('engine.act.tool.foundLabel'),
            ' ',
            h('span', { class: 'mono' }, found),
            r.ok ? null : [' · ', t('engine.act.tool.wantLabel'), ' ', h('span', { class: 'mono want' }, wantOf(t, a))],
            ' ',
            h('button', { type: 'button', class: 'tt-infob', 'aria-label': api, 'data-tip': api }, icon(document, 'info')),
          ),
        ),
      );
    }),
  );
  const verdict = h(
    'div',
    { class: 'tt-verdict' },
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
  return h('div', { class: 'tt-res' }, verdict, conds, score, attempts);
}

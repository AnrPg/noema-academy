/* noema_learning — the learner's own learning model, read from the log their app synced (plan task LX-MCP; Ξ32): Claude as
   a mirror. Each view is the app's own operation (src/contracts/operations/catalog/learner.ts), run on the same model, so
   Claude reads what the app concludes; nothing is written, no exercise solution is ever in an answer. */
import { fail, text, type Tool } from '../tool.ts';
import { learnerBus, learnerContent, learnerEvents } from '../services/learning.ts';
import { str } from '../util.ts';
import { siteFile } from '../env.ts';

const VIEWS: Readonly<Record<string, { op: string; input: (a: Record<string, string>) => Record<string, unknown> | string }>> = {
  progress: { op: 'learn.get_progress', input: a => (a['subject'] ? { subject: a['subject'] } : {}) },
  hypotheses: { op: 'learn.list_hypotheses', input: a => ({ open: true, ...(a['subject'] ? { subject: a['subject'] } : {}) }) },
  hypothesis: { op: 'learn.explain_hypothesis', input: a => (a['id'] ? { id: a['id'] } : 'view "hypothesis" needs id') },
  metacog: { op: 'learn.get_metacog_profile', input: a => (a['subject'] ? { subject: a['subject'] } : {}) },
  trace: {
    op: 'learn.get_failure_trace',
    input: a => (a['subject'] && a['item'] ? { subject: a['subject'], item: a['item'] } : 'view "trace" needs subject and item'),
  },
  model: { op: 'learn.get_learner_model', input: a => (a['subject'] ? { subject: a['subject'] } : {}) },
};

/** The model's internal numbers never leave it (D §7): the learner reads states and evidence, not probabilities. */
const INTERNAL: ReadonlySet<string> = new Set(['posterior', 'p', 'prior', 'priors', 'probability', 'probabilities', 'likelihood']);
export function learnerFacing(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(learnerFacing);
  if (x !== null && typeof x === 'object')
    return Object.fromEntries(Object.entries(x).flatMap(([k, v]) => (INTERNAL.has(k) ? [] : [[k, learnerFacing(v)]])));
  return x;
}

/** The most characters of one answer (a whole model of a long history is large). */
const MAX = 60_000;

export const tool: Tool = {
  definition: {
    name: 'noema_learning',
    description:
      'The learner’s own learning model, from the log their noema-academy app synced: what the app observed and concluded, read-only. view: progress (each learnable’s state, open mistakes by kind, retention, this week against last), hypotheses (why errors happen: the open ones), hypothesis (one explained, observation and next step first; id), metacog (calibration, stage, study methods, timeline), trace (one exercise’s evidence; subject + item), model (every layer). Use it as a mirror: talk the learner through it, never grade from it or give exercise solutions.',
    inputSchema: {
      type: 'object',
      properties: {
        view: { type: 'string', enum: Object.keys(VIEWS) },
        subject: { type: 'string', description: 'a subject id (noema_list_subjects); none: every subject' },
        item: { type: 'string', description: 'an exercise id (view trace)' },
        id: { type: 'string', description: 'a hypothesis id (view hypothesis), as view hypotheses lists it' },
      },
      required: ['view'],
    },
    annotations: { readOnlyHint: true },
  },
  async handler(args, ctx) {
    const view = VIEWS[str(args['view'])];
    if (!view) return fail(`view is one of ${Object.keys(VIEWS).join(', ')}`);
    const a: Record<string, string> = {};
    for (const k of ['subject', 'item', 'id']) if (typeof args[k] === 'string' && args[k]) a[k] = args[k];
    const input = view.input(a);
    if (typeof input === 'string') return fail(input);
    const events = await learnerEvents(ctx.sb);
    if (!events.length) return text('No learning log yet: the app syncs it once the learner has studied while signed in.');
    // a shared library subject's pack, from the site (where noema_get_pack_url finds it)
    const library = async (s: string): Promise<string | null> => {
      if (!(ctx.env.config.library ?? []).some(x => x.id === s)) return null;
      const r = await fetch(siteFile(ctx.env.config, `library/subjects/${s}/pack.json`)).catch(() => null);
      return r?.ok ? r.text() : null;
    };
    const packs = new Map<string, Promise<Awaited<ReturnType<typeof learnerContent>>>>();
    const content = (s: string) => {
      let p = packs.get(s);
      if (!p) packs.set(s, (p = learnerContent(ctx.storage, ctx.uid, s, library)));
      return p;
    };
    const bus = learnerBus(events, content);
    const r = await bus.call(view.op, input, { principal: { id: ctx.uid, kind: 'learner', scopes: ['learn:*'] } });
    if (!r.ok) return fail(`${r.error.code}: ${r.error.message}`);
    const out = JSON.stringify(learnerFacing(r.value.data), null, 1);
    return text(out.length > MAX ? `${out.slice(0, MAX)}\n… (cut at ${String(MAX)} characters: name a subject to see less)` : out);
  },
};

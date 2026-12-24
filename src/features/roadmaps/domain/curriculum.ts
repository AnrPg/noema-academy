/* noema-academy — a Roadmap being built by the four agents (docs/CURRICULUM.md §1): the new record, and how each agent's answer
   changes it — the DAG creator's graph, the prerequisite auditor's additions, the goal expander's sub-graph (the application,
   not the model, rebuilds the graph around the trusted base) and the chapter planner's plans. Pure: the ids and every time
   are arguments. Also the domains Explore files a shared Roadmap or subject under. */
import type { AnswerEdge, AuditAnswer, DagAnswer, ExpandAnswer, PlanAnswer } from './agents.ts';
import { order, topo } from './graph.ts';
import { dropI18n, stampAfter } from './i18n.ts';
import type { Edge, Roadmap, Step } from './model.ts';
import { PART } from './model.ts';
import { planLocked } from './work.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import { NoemaError } from '../../../kernel/errors.ts';

export const CURRICULUM_FORMAT = 'noema.curriculum/v1';

/** A short random id part (base 36): the time's last digits and three random ones. */
export const uid = (now: number, random: () => number): string => now.toString(36).slice(-5) + random().toString(36).slice(2, 5);

/** What the learner chose for a new Roadmap (the dialog, an import, From your sources). */
export interface NewRoadmap {
  goal: string;
  language?: string;
  learner?: string;
  depth?: string;
  apps?: [number, number];
  scope?: string;
  constraints?: string;
  provider?: string;
  model?: string;
  prefetch?: number;
  nodeBudget?: number;
}

export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/** A Roadmap as the builder holds it: the record with the fields the four agents fill. */
export interface BuildingRoadmap extends Roadmap {
  goal: string;
  title: string;
  stage: string;
  status: string;
  log?: { t: number; m: string; via?: string }[];
  usage?: Usage;
  goalId: string | null;
  synthesisId?: string | null;
  bottlenecks?: { node: string; why: string }[];
  coveragePlan?: string[];
  audit?: unknown[];
}

/** A new, empty Roadmap (stage 'dag': the first agent runs next). id: 'c' + uid. */
export function blank(o: NewRoadmap, id: string, nowIso: string): BuildingRoadmap {
  return {
    format: CURRICULUM_FORMAT,
    id,
    goal: o.goal.trim(),
    title: o.goal.trim(),
    language: o.language || 'en',
    learner: (o.learner ?? '').trim(),
    depth: o.depth || 'deep',
    apps: o.apps ?? [3, 6],
    scope: (o.scope ?? '').trim(),
    constraints: (o.constraints ?? '').trim(),
    provider: o.provider || 'auto',
    model: o.model ?? '',
    prefetch: o.prefetch ?? 3,
    nodeBudget: o.nodeBudget || 8,
    created: nowIso,
    updated: nowIso,
    status: 'building',
    stage: 'dag',
    log: [],
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    nodes: {},
    edges: [],
    goalId: null,
    synthesisId: null,
    bottlenecks: [],
    paths: { minimal: [], deep: [] },
    coveragePlan: [],
    audit: [],
  };
}

/** Add a step; its part of the map follows its role. */
export function addNode(c: Pick<Roadmap, 'nodes'>, n: { id: string; title: string; role: string; [k: string]: unknown }): void {
  const step: Step = { chapters: [], learningGoals: [], ...n };
  const part = PART[n.role];
  if (part !== undefined) step.part = part;
  else Reflect.deleteProperty(step, 'part');
  c.nodes[n.id] = step;
}

const edges = (es: readonly AnswerEdge[]): Edge[] => es.map(e => ({ from: e.fromRef, to: e.toRef, why: e.rationale || '' }));

/* ---------- the agents' whole answers (agents.ts types what the checks read; these add what the record takes) ---------- */
export interface DagResult extends DagAnswer {
  readonly nodes: readonly {
    readonly ref: string;
    readonly title: string;
    readonly role: string;
    readonly summary?: string;
    readonly knowledgeDomains?: readonly string[];
  }[];
  readonly mastery: readonly {
    readonly nodeRef: string;
    readonly knowledgeDomain?: string;
    readonly processingLevels?: readonly string[];
  }[];
  readonly bottlenecks: readonly { readonly nodeRef: string; readonly explanation: string }[];
}
export interface AuditResult extends AuditAnswer {
  readonly added: readonly {
    readonly ref: string;
    readonly title: string;
    readonly summary?: string;
    readonly knowledgeDomains?: readonly string[];
    readonly knowledgeDomain?: string;
    readonly processingLevels?: readonly string[];
    readonly why?: string;
  }[];
  readonly notes?: readonly unknown[];
}
export interface ExpandResult extends ExpandAnswer {
  readonly introductionTitle: string;
  readonly synthesisTitle: string;
  readonly aspects: readonly { readonly ref: string; readonly title: string; readonly atomic: boolean; readonly coverage?: string }[];
  readonly subtopics: readonly { readonly ref: string; readonly title: string; readonly aspectRef: string; readonly coverage?: string }[];
  readonly coveragePlan?: readonly string[];
}
export interface PlanResult extends PlanAnswer {
  readonly plans: readonly {
    readonly nodeId: string;
    readonly learningGoals?: readonly string[];
    readonly chapters: readonly {
      readonly ref: string;
      readonly title?: string;
      readonly teachingGoals?: readonly string[];
      readonly requiredCoverage?: readonly string[];
      readonly material?: string;
    }[];
  }[];
}

/** What agent 1's graph holds (for the log line). */
export interface DagCounts {
  pre: number;
  apps: number;
  links: number;
}
/** Agent 1's answer → the graph (also answers from the Claude app, the jobs). */
export function applyDag(c: BuildingRoadmap, data: DagResult): DagCounts {
  c.nodes = {};
  const mastery = new Map(data.mastery.map(m => [m.nodeRef, m]));
  for (const n of data.nodes)
    addNode(c, {
      id: n.ref,
      title: n.title,
      summary: n.summary,
      role: n.role === 'goal' ? 'goal' : n.role,
      domains: n.knowledgeDomains ? [...n.knowledgeDomains] : undefined,
      kDomain: mastery.get(n.ref)?.knowledgeDomain,
      levels: [...(mastery.get(n.ref)?.processingLevels ?? [])],
    });
  c.edges = edges(data.edges);
  c.goalId = data.goalRef;
  c.bottlenecks = data.bottlenecks.map(b => ({ node: b.nodeRef, why: b.explanation }));
  c.paths = { minimal: [...data.minimalLearningPath], deep: [...data.deepLearningPath] };
  return { pre: data.nodes.filter(n => n.role === 'foundation').length, apps: data.applicationRefs.length, links: data.edges.length };
}

/** The auditor's answer → the foundations it added (their titles, for the log line). */
export function applyAudit(c: BuildingRoadmap, data: AuditResult): string[] {
  for (const n of data.added)
    addNode(c, {
      id: n.ref,
      title: n.title,
      summary: n.summary,
      role: 'foundation',
      domains: n.knowledgeDomains ? [...n.knowledgeDomains] : undefined,
      kDomain: n.knowledgeDomain,
      levels: n.processingLevels ? [...n.processingLevels] : undefined,
      audit: n.why,
    });
  c.edges.push(...edges(data.edges));
  c.audit = [...(data.notes ?? [])];
  return data.added.map(n => n.title);
}

/** The expander's sub-graph replaces the goal: introduction → aspects → sub-topics (+ related) → synthesis → applications.
    The application rebuilds the graph around the trusted base snapshot. An error: the result would have a cycle (a bug). */
export function applyExpansion(c: BuildingRoadmap, x: ExpandResult): Result<void> {
  const gid = c.goalId ?? '';
  const goal = c.nodes[gid];
  if (!goal) return err(new NoemaError('invariant.failed', 'internal: the goal step is missing'));
  goal.role = 'intro';
  goal.part = 'core';
  goal.goalTitle = goal.title;
  goal.title = x.introductionTitle;
  const toApps = c.edges.filter(e => e.from === gid && c.nodes[e.to]?.role === 'application');
  c.edges = c.edges.filter(e => e.from !== gid);
  const syn = 'goal_synthesis';
  for (const a of x.aspects) {
    addNode(c, { id: a.ref, title: a.title, summary: a.coverage, coverage: a.coverage, role: 'aspect' });
    c.edges.push({ from: gid, to: a.ref, why: '' });
  }
  for (const s of x.subtopics) {
    addNode(c, { id: s.ref, title: s.title, summary: s.coverage, coverage: s.coverage, role: 'subtopic', aspect: s.aspectRef });
    c.edges.push({ from: s.aspectRef, to: s.ref, why: '' });
  }
  for (const e of x.internalEdges) c.edges.push({ from: e.fromRef, to: e.toRef, why: '' });
  for (const r of x.relatedTopics) {
    addNode(c, { id: r.ref, title: r.title, role: 'related' });
    c.edges.push({ from: r.parentRef === 'introduction' ? gid : r.parentRef, to: r.ref, why: '' });
  }
  addNode(c, { id: syn, title: x.synthesisTitle, summary: (x.coveragePlan ?? []).slice(0, 2).join(' '), role: 'synthesis' });
  c.synthesisId = syn;
  const exp = new Set([...x.aspects.map(a => a.ref), ...x.subtopics.map(s => s.ref), ...x.relatedTopics.map(r => r.ref)]);
  const hasChild = new Set(c.edges.filter(e => exp.has(e.from) && exp.has(e.to)).map(e => e.from));
  for (const r of exp) if (!hasChild.has(r)) c.edges.push({ from: r, to: syn, why: '' });
  const apps = toApps.length
    ? toApps.map(e => e.to)
    : Object.values(c.nodes)
        .filter(n => n.role === 'application' && !c.edges.some(e => e.to === n.id))
        .map(n => n.id);
  for (const a of apps) c.edges.push({ from: syn, to: a, why: toApps.find(e => e.to === a)?.why ?? '' });
  c.coveragePlan = [...(x.coveragePlan ?? [])];
  // the paths: the goal becomes introduction → the expansion (topological) → synthesis
  const core = order(c).filter(id => exp.has(id));
  const paths = (c.paths ??= {});
  for (const k of ['minimal', 'deep'] as const) {
    const p = paths[k] ?? [];
    const i = p.indexOf(gid);
    paths[k] =
      i < 0
        ? p
        : [...p.slice(0, i + 1), ...(k === 'deep' ? core : core.filter(id => c.nodes[id]?.role !== 'related')), syn, ...p.slice(i + 1)];
  }
  if (!topo(Object.keys(c.nodes), c.edges).order)
    return err(new NoemaError('invariant.failed', 'internal: the expanded graph has a cycle')); // i18n-ignore (a bug, never a learner's doing)
  return ok(undefined);
}

/** The chapter planner's answer → the steps (a step already prepared keeps its chapters; its translations of the plan go). */
export function applyPlans(c: Roadmap, data: PlanResult, now: number): void {
  for (const p of data.plans) {
    const n = c.nodes[p.nodeId];
    if (!n || planLocked(n)) continue;
    n.learningGoals = [...(p.learningGoals ?? [])];
    n.chapters = p.chapters.map(ch => ({
      ref: ch.ref,
      title: ch.title ?? '',
      ...(ch.teachingGoals ? { goals: [...ch.teachingGoals] } : {}),
      ...(ch.requiredCoverage ? { coverage: [...ch.requiredCoverage] } : {}),
      ...(ch.material && ch.material !== '—' ? { material: ch.material } : {}),
    }));
    n.plannedAt = stampAfter(now, n.plannedAt, n.replanAt);
    Reflect.deleteProperty(n, 'replan');
    Reflect.deleteProperty(n, 'planWish');
    dropI18n(c, p.nodeId, ['learningGoals', 'chapters'], now);
  }
}

/* ---------- domains: how Explore groups what others share ---------- */

/** The domains, in the order Explore shows them. */
export const DOMAINS = ['cs', 'math', 'health', 'science', 'eng', 'business', 'society', 'humanities', 'lang', 'other'] as const;
export type Domain = (typeof DOMAINS)[number];
/* i18n-ignore-start — word stems to match, not words to show */
// prettier-ignore
const DOMAIN_STEMS: Readonly<Partial<Record<Domain, readonly string[]>>> = {
  cs: ['data', 'databricks', 'spark', 'sql', 'python', 'javascript', 'typescript', ' java ', 'programm', 'software', 'comput', 'machine learning', 'deep learning', ' ai ', 'artificial intelligence', 'llm', 'cloud', 'devops', 'kubernetes', 'docker', 'network', 'cyber', ' web ', 'algorithm', 'database', 'lakehouse', ' etl ', 'analytics', 'linux', ' rust ', 'golang', 'frontend', 'backend', 'πληροφορ', 'προγραμματ', 'δεδομέν', 'υπολογιστ', 'τεχνητή νοημοσύνη', 'αλγόριθ', 'данн', 'программ', 'информат', 'компьют', 'нейросет', 'informatique', 'donnée', 'logiciel', 'réseau', 'intelligence artificielle'],
  math: ['math', 'algebra', 'calculus', 'geometr', 'statistic', 'probabilit', 'topolog', 'number theory', 'μαθηματ', 'άλγεβρ', 'γεωμετρ', 'στατιστ', 'πιθανοτ', 'λογισμ', 'математ', 'алгебр', 'геометр', 'статист', 'вероятн', 'mathémat', 'algèbre', 'géométr', 'statistique'],
  health: ['medic', 'anatom', 'physiolog', 'pharmac', 'nursing', 'health', 'clinical', 'radiolog', 'patholog', 'surgery', 'dentist', 'nutrition', 'ιατρ', 'ανατομ', 'φυσιολογ', 'φαρμακ', 'νοσηλ', 'υγεί', 'κλινικ', 'ακτινολ', 'медиц', 'анатом', 'физиолог', 'фармак', 'здоров', 'médec', 'médical', 'santé'],
  science: ['physic', 'chemi', 'biolog', 'astronom', 'geolog', 'ecolog', 'genetic', 'quantum', 'neuroscien', 'evolution', 'φυσικ', 'χημ', 'βιολογ', 'αστρον', 'γεωλογ', 'γενετικ', 'κβαντ', 'физик', 'хими', 'биолог', 'астроном', 'геолог', 'physique', 'chimie', 'biologie', 'astronomie'],
  eng: ['engineer', 'mechanic', 'electric', 'electronic', 'robotic', 'circuit', 'thermodynam', 'control system', 'μηχανικ', 'ηλεκτρ', 'ρομποτ', 'инженер', 'механ', 'электр', 'ingénier', 'mécaniq', 'électr'],
  business: ['business', 'econom', 'financ', 'accounting', 'marketing', 'management', 'invest', 'startup', 'οικονομ', 'χρηματ', 'λογιστ', 'μάρκετινγκ', 'διοίκησ', 'επιχειρ', 'эконом', 'финанс', 'бухгалт', 'маркет', 'менеджм', 'бизнес', 'économ', 'comptab', 'entreprise'],
  society: ['psycholog', 'sociolog', 'politic', ' law ', 'legal', 'education', 'pedagog', 'linguistic', 'anthropolog', 'ψυχολογ', 'κοινωνιολ', 'πολιτικ', 'δίκαι', 'νομικ', 'εκπαίδ', 'психолог', 'социолог', 'политик', 'право', 'юрид', 'образован', 'politique', 'droit', 'juridique', 'éducation'],
  humanities: ['histor', 'philosoph', 'religio', 'theolog', 'literatur', 'music', ' art ', ' arts ', 'archaeolog', 'ιστορ', 'φιλοσοφ', 'θρησκ', 'λογοτεχν', 'μουσικ', 'τέχν', 'αρχαιολ', 'истор', 'философ', 'религ', 'литерат', 'музык', 'искусств', 'histoire', 'littérat', 'musique'],
  lang: ['language', 'grammar', 'vocabular', 'γλώσσ', 'γραμματικ', 'λεξιλόγ', 'язык', 'граммат', 'langue', 'grammaire', 'vocabulaire'],
};
/* i18n-ignore-end */
const isDomain = (x: unknown): x is Domain => (DOMAINS as readonly unknown[]).includes(x);

/** The domain of a Roadmap (its goal's knowledge domain, title and goal), a subject (its group, title and description) or a
    text: stems in the four interface languages, the domain with most hits wins (ties: the earlier one); what the author named
    counts twice. */
export function domainOf(x: unknown): Domain {
  let text: unknown = x;
  if (x && typeof x === 'object') {
    const o = x as Record<string, unknown>;
    if (isDomain(o.domain)) return o.domain;
    const nodes = (o.nodes ?? {}) as Record<string, Partial<Step> | undefined>;
    const g = (typeof o.goalId === 'string' ? nodes[o.goalId] : undefined) ?? {};
    const own = [o.group, g.kDomain, ...(Array.isArray(g.domains) ? g.domains : [])];
    text = [o.title, o.goal, o.description, ...own, ...own].filter(Boolean).join(' ');
  }
  const t =
    ' ' +
    (typeof text === 'string' ? text : typeof text === 'number' ? String(text) : '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ') +
    ' ';
  let best: Domain = 'other',
    n = 0;
  for (const d of DOMAINS) {
    const k = (DOMAIN_STEMS[d] ?? []).reduce((a, w) => a + t.split(w).length - 1, 0);
    if (k > n) {
      n = k;
      best = d;
    }
  }
  return best;
}

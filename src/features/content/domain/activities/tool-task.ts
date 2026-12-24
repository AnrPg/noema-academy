/* noema-academy — tool-task@1, the activity in the REAL software (docs/TOOL_TASKS.md, docs/adr/057-tool-tasks.md): the learner works in
   AWS (later Blender, Excel…), a Tool adapter observes the tool's state and the item's checks — declarative assertions, never code —
   grade it. One pure check of an item in its pack form, shared by the app, the connector and the tools. No user-visible text: these
   are messages for the author. */
import {
  GRADED_CHANNELS,
  TOOL_CATALOG,
  TOOL_LIM,
  ASSERTION_ID_RE,
  assertionListProblem,
  assertionProblems,
  type ToolEnvironment,
} from '../../../../contracts/tool-task.ts';
import { prepareProblems } from '../../../../contracts/tool-prepare.ts';
import { queryProblems } from '../../../../contracts/tool-sql.ts';
import { WORKSPACE_IMAGE_IDS, workspaceFilesProblem } from '../../../../contracts/workspaces.ts';
import { DESKTOP_IMAGE_IDS } from '../../../../contracts/streams.ts';
import { has, isNum, isObj, qv, type Obj } from '../util.ts';
import { KEY_RE } from './rules.ts';

/** the fields of a tool-task@1 item besides the ones every item has */
const OWN = ['tool', 'environments', 'goal', 'title', 'prepare', 'steps', 'checks', 'pass', 'costNote', 'region', 'queries', 'workspace'];
const COMMON = [
  'id',
  'runtime',
  'entry',
  'stateVersion',
  'capabilities',
  'height',
  'fallback',
  'origin',
  'credit',
  'license',
  'strings',
  'sha256',
  'bytes',
];
const STEP_KEYS = ['id', 'text', 'hints', 'checks', 'needs', 'expected', 'command'];
/** a step's command a terminal task offers to paste (terminal@1): one line, typed as it is (never translated) */
const COMMAND_CHARS = 200;

/** checkToolTaskItem(item) → the problems of a tool-task@1 item in its pack form */
export function checkToolTaskItem(a: Obj): string[] {
  const E: string[] = [];
  for (const k of Object.keys(a))
    if (!OWN.includes(k) && !COMMON.includes(k)) E.push(`unknown field ${k} (a tool task has ${OWN.join(', ')})`);
  const tables = isObj(a.strings) ? a.strings : {};
  const key = (v: unknown, w: string, required: boolean): void => {
    if (v == null) {
      if (required) E.push(`${w} is required: a key of the activity's string tables`);
      return;
    }
    if (!(typeof v === 'string' && KEY_RE.test(v))) {
      E.push(`${w} must be a key of the activity's string tables`);
      return;
    }
    const miss = Object.keys(tables).filter(l => !(isObj(tables[l]) && has(tables[l], v)));
    if (miss.length) E.push(`${w}: the string ${v} is missing in strings.${miss.sort().join(', strings.')}`);
  };
  const tool = typeof a.tool === 'string' && has(TOOL_CATALOG, a.tool) ? TOOL_CATALOG[a.tool] : undefined;
  if (!tool) {
    E.push(`tool ${qv(a.tool)} is not a tool of the app (${Object.keys(TOOL_CATALOG).sort().join(', ')}); ask for a new one on #/engines`);
    return E;
  }
  if (!GRADED_CHANNELS.includes(tool.channel))
    E.push(
      `tool ${tool.id} is seen through channel ${tool.channel}: only channels ${GRADED_CHANNELS.join(', ')} grade a task (owner's rule)`,
    );
  key(a.goal, 'goal', true);
  key(a.title, 'title', false);

  // where the learner works: the tool's own environments, LocalStack (no account, no card) first where the tool has it
  const envs = a.environments ?? [tool.environments[0]?.id];
  const known = tool.environments.map(e => e.id);
  let allowed: ToolEnvironment[] = [];
  if (!(Array.isArray(envs) && envs.length >= 1 && envs.every(e => typeof e === 'string')))
    E.push(`environments must list where the learner may work, the default first (${known.join(', ')})`);
  else {
    allowed = envs.filter((e): e is ToolEnvironment => (known as readonly string[]).includes(e));
    for (const e of envs)
      if (!(known as readonly string[]).includes(e)) E.push(`environments: ${tool.id} has no environment ${qv(e)} (${known.join(', ')})`);
    if (new Set(envs).size !== envs.length) E.push('environments lists one twice');
    if (known.includes('localstack') && envs[0] !== 'localstack')
      E.push(
        'environments: LocalStack comes first, the default (no account and no card); a step that needs a real account says so ("needs")',
      );
  }
  const costly = allowed.filter(e => (tool.environments.find(x => x.id === e)?.cost ?? 'none') !== 'none');
  if (costly.length) key(a.costNote, 'costNote', true);
  else if (a.costNote != null) key(a.costNote, 'costNote', false);
  if (a.region != null && !(typeof a.region === 'string' && /^[a-z]{2}(-[a-z]+)+-\d{1,2}$/.test(a.region)))
    E.push('region must be a region of the tool (e.g. "eu-central-1")');
  else if (typeof a.region === 'string' && /^(?:cn|us-gov|us-iso[a-z]?|eu-iso[a-z]?)-/.test(a.region))
    E.push(`region ${a.region} is in another AWS partition (China, GovCloud, ISO): the tool reaches the standard partition only`);

  if (a.prepare != null) for (const m of prepareProblems(tool.id, a.prepare)) E.push(`prepare: ${m}`);
  // a tool in a terminal workspace (terminal@1, docs/TOOL_TASKS.md §19): the image, the starting files, where the shell starts
  if (tool.workspace) {
    const w = a.workspace;
    // a streamed desktop (desktop@1, docs/TOOL_TASKS.md §20) names a desktop image; a terminal one of the terminal images
    const images = tool.desktop ? DESKTOP_IMAGE_IDS : WORKSPACE_IMAGE_IDS;
    if (!isObj(w)) E.push(`workspace is required for ${tool.id}: {image, files?, cwd?} (images: ${images.join(', ')})`);
    else {
      for (const k of Object.keys(w))
        if (!['image', 'files', 'cwd'].includes(k)) E.push(`workspace: unknown field ${k} (image, files, cwd)`);
      if (!(typeof w.image === 'string' && images.includes(w.image))) E.push(`workspace.image must be one of ${images.join(', ')}`);
      const files = w.files ?? {};
      if (!isObj(files) || !Object.values(files).every(v => typeof v === 'string'))
        E.push('workspace.files is path → text (the starting files under the home)');
      else if (w.cwd != null && typeof w.cwd !== 'string') E.push('workspace.cwd is a folder under the home');
      else {
        const why = workspaceFilesProblem(files, typeof w.cwd === 'string' ? w.cwd : undefined);
        if (why) E.push(`workspace: ${why}`);
      }
    }
  } else if (a.workspace != null) E.push(`workspace is for a tool in a workspace (terminal@1, desktop@1), not ${tool.id}`);
  // fixed read-only queries the author declares (Databricks SQL): one SELECT each, nothing that writes or calls out
  for (const m of queryProblems(a.queries, tool.queries)) E.push(m.startsWith('queries') ? m : `queries: ${m}`);

  // the checks: assertions over the tool's snapshot
  const ids = new Set<string>();
  const cs = a.checks;
  if (!(Array.isArray(cs) && cs.length >= 1 && cs.length <= TOOL_LIM.assertions))
    E.push(`checks must be a list of 1–${String(TOOL_LIM.assertions)} assertions {id, path, op, …} over the tool's snapshot`);
  else {
    const why = assertionListProblem(cs);
    if (why) E.push(`checks: ${why}`);
    cs.forEach((c, i) => {
      const w = `checks[${String(i)}]`;
      for (const m of assertionProblems(c, tool.observes, tool.paths)) E.push(`${w}: ${m}`);
      if (isObj(c) && typeof c.id === 'string') {
        if (ids.has(c.id)) E.push(`${w}: id ${c.id} is used twice`);
        ids.add(c.id);
        key(c.label, `${w}.label`, false);
      }
    });
  }
  if (a.pass != null && !(isNum(a.pass) && a.pass > 0 && a.pass <= 1))
    E.push('pass must be a number in (0, 1] (the share of the checks that passes)');

  // the steps: each with its text, at least one hint, and the checks that close it
  const used = new Set<string>();
  const st = a.steps;
  if (!(Array.isArray(st) && st.length >= 1 && st.length <= TOOL_LIM.steps))
    E.push(`steps must be a list of 1–${String(TOOL_LIM.steps)} steps {id, text, hints, checks}`);
  else {
    const stepIds = new Set<string>();
    st.forEach((x, i) => {
      const w = `steps[${String(i)}]`;
      if (!isObj(x)) {
        E.push(`${w} must be {id, text, hints, checks, needs?, expected?}`);
        return;
      }
      for (const k of Object.keys(x)) if (!STEP_KEYS.includes(k)) E.push(`${w}: unknown field ${k}`);
      if (!(typeof x.id === 'string' && ASSERTION_ID_RE.test(x.id))) E.push(`${w}.id is lower-case letters, digits and - (a letter first)`);
      else if (stepIds.has(x.id)) E.push(`${w}: id ${x.id} is used twice`);
      else stepIds.add(x.id);
      key(x.text, `${w}.text`, true);
      const hs = x.hints;
      if (!(Array.isArray(hs) && hs.length >= 1 && hs.length <= TOOL_LIM.hints))
        E.push(`${w}.hints: 1–${String(TOOL_LIM.hints)} hints, from a nudge to the answer (each used hint: score × 0.85)`);
      else
        hs.forEach((h, j) => {
          key(h, `${w}.hints[${String(j)}]`, true);
        });
      const xc = x.checks;
      if (!(Array.isArray(xc) && xc.length >= 1 && xc.every(c => typeof c === 'string')))
        E.push(`${w}.checks must list the ids of the checks that close the step`);
      else
        for (const c of xc) {
          if (!ids.has(c)) E.push(`${w}.checks: no check ${qv(c)}`);
          used.add(c);
        }
      // what the step's result looks like: shown, not graded, to a learner who only watches the step (LocalStack and a step
      // that needs a real account, docs/TOOL_TASKS.md §6)
      key(x.expected, `${w}.expected`, false);
      if (x.command != null) {
        if (!tool.workspace || tool.desktop)
          E.push(`${w}.command is for a terminal task (terminal@1): the command its Paste button puts in the terminal`);
        else if (!(typeof x.command === 'string' && x.command.trim() && x.command.length <= COMMAND_CHARS && !/[\r\n]/.test(x.command)))
          E.push(`${w}.command is one line of at most ${String(COMMAND_CHARS)} characters (pasted, never run by itself)`);
      }
      if (x.expected != null && x.needs == null)
        E.push(`${w}.expected is for a step that needs a real account ("needs"): only such a step is watched`);
      if (x.needs != null) {
        if (!(typeof x.needs === 'string' && known.includes(x.needs as ToolEnvironment) && x.needs !== 'localstack'))
          E.push(
            `${w}.needs names the environment the step needs (${known.filter(k => k !== 'localstack').join(', ')}): Noema tells the learner first, with costNote`,
          );
        else if (!allowed.includes(x.needs as ToolEnvironment)) E.push(`${w}.needs ${x.needs}: list it in environments`);
      }
    });
  }
  for (const id of ids) if (!used.has(id)) E.push(`check ${id} closes no step: name it in a step's checks`);
  return E;
}

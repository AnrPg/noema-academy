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
import {
  WORKSPACE_IMAGES,
  WORKSPACE_IMAGE_IDS,
  WORKSPACE_LIM,
  WORKSPACE_PATH_RE,
  probeTargetsProblem,
  workspaceBlobsProblem,
  workspaceFilesProblem,
  type WorkspaceImage,
} from '../../../../contracts/workspaces.ts';
import { wiresharkQueriesProblem } from '../../../../contracts/probe-wireshark.ts';
import { COMPANION_FILE_EXTS, MIN_LOCAL_BLENDER, companionFileExtOk, versionAtLeast } from '../../../../contracts/companion.ts';
import { DESKTOP_IMAGE_IDS } from '../../../../contracts/streams.ts';
import { has, isNum, isObj, qv, type Obj } from '../util.ts';
import { KEY_RE } from './rules.ts';

/** the fields of a tool-task@1 item besides the ones every item has */
const OWN = [
  'tool',
  'environments',
  'goal',
  'title',
  'prepare',
  'steps',
  'checks',
  'pass',
  'costNote',
  'region',
  'queries',
  'workspace',
  'local',
];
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

/** the fields of a task's "workspace": a terminal's, and a streamed desktop's (phase 5, docs/adr/072 "Phase 5": the binary starting
    files, the file its program opens, what its image's probe reads) */
const WORKSPACE_KEYS = ['image', 'files', 'cwd'];
const WORKSPACE_KEYS_DESKTOP = [...WORKSPACE_KEYS, 'blobs', 'open', 'probe'];
/** the folders a task's probe may read before they exist: what the learner makes there (a render, an export) */
export const OUTPUT_FOLDERS: readonly string[] = Object.freeze(['exports', 'renders']);
/** what a Blender task's render may ask at most before the validator warns (llvmpipe renders on the CPU: docs/TOOL_TASKS.md §21) */
export const BLENDER_RENDER_WARN = Object.freeze({ resolutionX: 640, resolutionY: 360, samples: 32 });

/** the fields of a task's "local" (a task on the learner's own computer, environment companion: docs/adr/084) */
const LOCAL_KEYS = ['folder', 'blobs', 'open', 'probe', 'minVersion'];
/** the task folder's own name (in the granted folder, under the subject's): one plain name */
const LOCAL_FOLDER_RE = /^[A-Za-z0-9_+-][A-Za-z0-9._+-]{0,63}$/;
/** a program's oldest version a task may name: Fusion's build month ("2026.11"), Blender's release ("4.2") */
const MIN_VERSION_RE: Readonly<Record<string, RegExp>> = {
  'fusion@1': /^20[2-9][0-9]\.(?:[1-9]|1[0-2])$/,
  'blender@1': /^[0-9]{1,2}\.[0-9]{1,2}$/,
};
/** the values of a Fusion snapshot that are measured (rounded to 4 decimals after a unit change): an equals check of one
    warns (a range is safer) */
const FUSION_MEASURES = /\.(?:value|distance|taper|angle|size|diameter|depth|thickness|spacing|volume|area|mass|x|y|z)$/;
/** what Blender's probe reads differently before 5.0 (Material.use_nodes is a switch before 5; EEVEE is BLENDER_EEVEE_NEXT
    in 4.2–4.5): a task on the learner's own Blender, which may be 4.2, warns when it checks them */
const BLENDER_DIFFERS_BEFORE_5 = /(?:\.useNodes|\.render\.engine)$/;

const toolOfImage = (image: string): string => Object.values(TOOL_CATALOG).find(t => t.images?.includes(image))?.id ?? 'its own tool';
const firstSegment = (p: string): string => p.split('/')[0] ?? '';

/** the problems of a streamed desktop's workspace beyond the image and the text files: its blobs (path → {sha256, bytes}; the
    pack's builder writes them from activities/<id>/files/), the file its program opens (a starting file with an extension its
    image's probe reads), its probe targets (starting files, or files the learner makes under an output folder) and a Wireshark
    task's dissections */
function desktopWorkspaceProblems(image: WorkspaceImage, w: Obj, files: Obj, observes: readonly string[]): string[] {
  const E: string[] = [];
  const blobsWhy = workspaceBlobsProblem(image, w.blobs, files);
  if (blobsWhy) E.push(`workspace.blobs: ${blobsWhy}`);
  const blobs = !blobsWhy && isObj(w.blobs) ? w.blobs : {};
  const starting = (p: string): boolean => has(files, p) || has(blobs, p);
  const exts = image.probeExtensions;
  const extOk = (p: string): boolean => !exts || exts.some(e => p.length > e.length && p.toLowerCase().endsWith(e));
  if (w.open != null) {
    if (!(
      typeof w.open === 'string' &&
      w.open.length <= WORKSPACE_LIM.pathChars &&
      WORKSPACE_PATH_RE.test(w.open) &&
      !w.open.startsWith('-')
    ))
      E.push('workspace.open is the path of a starting file under the home (letters, digits, . _ + -, folders with /)');
    else if (!starting(w.open))
      E.push(`workspace.open: ${w.open} is not a starting file of the task (workspace.files, or activities/<id>/files/ → workspace.blobs)`);
    else if (!extOk(w.open))
      E.push(`workspace.open: the program of the image ${image.id} opens ${(exts ?? []).join(', ')} files, not ${w.open}`);
  }
  const p = w.probe;
  if (p != null) {
    if (!isObj(p)) E.push('workspace.probe is {targets, queries?}: what the image’s probe reads');
    else {
      for (const k of Object.keys(p))
        if (!['targets', 'queries'].includes(k)) E.push(`workspace.probe: unknown field ${k} (targets, queries)`);
      // the published task's reader keeps a probe only with its list of targets (src/adapters/storage/public-tool-tasks.ts)
      const why = p.targets === undefined ? 'targets is required: a list of paths' : probeTargetsProblem(image, p.targets);
      if (why) E.push(`workspace.probe.targets: ${why}`);
      else if (Array.isArray(p.targets)) {
        // Wireshark's probe reads every capture under the home without targets; Blender's opens only the files it is given
        if (!p.targets.length && image.probe?.kind !== 'wireshark')
          E.push('workspace.probe.targets lists at least one file (the first is the main one)');
        for (const t of p.targets as string[])
          if (!starting(t) && !OUTPUT_FOLDERS.includes(firstSegment(t)))
            E.push(
              `workspace.probe.targets: ${t} is not a starting file, nor under a folder the learner makes files in (${OUTPUT_FOLDERS.map(f => f + '/').join(', ')})`,
            );
      }
      if (p.queries != null) {
        if (image.probe?.kind !== 'wireshark')
          E.push(`workspace.probe.queries: dissections are for a Wireshark task (wireshark@1), not ${image.id}`);
        else {
          const qw = wiresharkQueriesProblem(p.queries);
          if (qw) E.push(`workspace.probe.${qw}`);
          else
            for (const q of p.queries as Obj[]) {
              const c = String(q.capture);
              if (!starting(c) && !OUTPUT_FOLDERS.includes(firstSegment(c)))
                E.push(
                  `workspace.probe.queries: the capture ${c} of ${String(q.id)} is not a starting file, nor under ${OUTPUT_FOLDERS.map(f => f + '/').join(', ')}`,
                );
            }
          if (!observes.includes('wireshark')) E.push('workspace.probe.queries: the tool observes no dissections');
        }
      }
    }
  } else if (image.probe && !(image.probe.kind === 'wireshark'))
    E.push(`workspace.probe.targets is required for the image ${image.id}: the files its probe opens (the first is the main one)`);
  return E;
}

/** the problems of a task's "local" (environment companion, docs/adr/084): its folder's name, its starting files (Blender:
    .blend blobs, built from activities/<id>/files/ as workspace.blobs are), the file the program opens, what Blender's probe
    reads (starting files, or what the learner makes under an output folder), the program's oldest version. Fusion reads the
    open design: no files and no targets; its starting designs wait for phase 6b (O12 of the phase 6 plan) */
function localProblems(toolId: string, l: Obj): string[] {
  const E: string[] = [];
  for (const k of Object.keys(l)) if (!LOCAL_KEYS.includes(k)) E.push(`local: unknown field ${k} (${LOCAL_KEYS.join(', ')})`);
  if (l.folder != null && !(typeof l.folder === 'string' && LOCAL_FOLDER_RE.test(l.folder)))
    E.push('local.folder is one plain name: the task’s folder inside the folder the learner granted (default: the activity id)');
  if (l.minVersion != null) {
    const re = MIN_VERSION_RE[toolId];
    if (!(typeof l.minVersion === 'string' && re?.test(l.minVersion)))
      E.push(
        `local.minVersion is the program’s oldest version: ${toolId === 'fusion@1' ? 'a build month such as "2026.11"' : 'a release such as "4.2"'}`,
      );
    else if (toolId === 'blender@1' && !versionAtLeast(l.minVersion, MIN_LOCAL_BLENDER))
      E.push(`local.minVersion: the Companion runs Blender ${MIN_LOCAL_BLENDER} or later`);
  }
  if (toolId === 'fusion@1') {
    for (const k of ['blobs', 'open'])
      if (l[k] != null) E.push(`local.${k}: starting designs for Fusion come in phase 6b; a Fusion task starts from a new design`);
    if (l.probe != null) E.push('local.probe: Fusion’s add-in reads the design open in Fusion, not files');
    return E;
  }
  const image = WORKSPACE_IMAGES['blender'];
  const blobsWhy = workspaceBlobsProblem(image, l.blobs, {});
  if (blobsWhy) E.push(`local.blobs: ${blobsWhy}`);
  // the Helper writes only the files of its allow-list: a starting file it would refuse is refused here (phase 6 review 2, D2)
  if (!blobsWhy && isObj(l.blobs))
    for (const p of Object.keys(l.blobs))
      if (!companionFileExtOk(p))
        E.push(`local.blobs: the Noema Helper does not write ${p} on the learner’s computer (it writes ${COMPANION_FILE_EXTS.join(', ')})`);
  const blobs = !blobsWhy && isObj(l.blobs) ? l.blobs : {};
  const exts = image?.probeExtensions;
  if (l.open != null) {
    if (!(
      typeof l.open === 'string' &&
      l.open.length <= WORKSPACE_LIM.pathChars &&
      WORKSPACE_PATH_RE.test(l.open) &&
      !l.open.startsWith('-')
    ))
      E.push('local.open is the path of a starting file in the task folder (letters, digits, . _ + -, folders with /)');
    else if (!has(blobs, l.open)) E.push(`local.open: ${l.open} is not a starting file of the task (activities/<id>/files/ → local.blobs)`);
    else if (exts && !exts.some(e => (l.open as string).toLowerCase().endsWith(e)))
      E.push(`local.open: Blender opens ${exts.join(', ')} files, not ${l.open}`);
  }
  const p = l.probe;
  if (!isObj(p))
    E.push('local.probe.targets is required for Blender on the learner’s computer: the files its probe opens (the first is the main one)');
  else {
    for (const k of Object.keys(p)) if (k !== 'targets') E.push(`local.probe: unknown field ${k} (targets)`);
    const why = p.targets === undefined ? 'targets is required: a list of paths' : probeTargetsProblem(image, p.targets);
    if (why) E.push(`local.probe.targets: ${why}`);
    else if (Array.isArray(p.targets)) {
      if (!p.targets.length) E.push('local.probe.targets lists at least one file (the first is the main one)');
      for (const t of p.targets as string[])
        if (!has(blobs, t) && !OUTPUT_FOLDERS.includes(firstSegment(t)))
          E.push(
            `local.probe.targets: ${t} is not a starting file, nor under a folder the learner makes files in (${OUTPUT_FOLDERS.map(f => f + '/').join(', ')})`,
          );
    }
  }
  return E;
}

/** toolTaskWarnings(item) → what the author should know about a tool-task@1 item that is not a fault: starting files that
    reach the learner only from a published course, a Blender render the server's software renderer makes slowly, a
    Wireshark task without capture targets (its probe then reads every capture under the home: review P12) */
export function toolTaskWarnings(a: Obj): string[] {
  const W: string[] = [];
  const w = isObj(a.workspace) ? a.workspace : null;
  if (w && isObj(w.blobs) && Object.keys(w.blobs).length)
    W.push(
      `workspace.blobs: its ${String(Object.keys(w.blobs).length)} starting file(s) (activities/${typeof a.id === 'string' ? a.id : '<id>'}/files/) reach the learner only from the published course (the server reads them beside the published pack); the local pack's task cannot open its desktop: publish the pack`,
    );
  const probe = w && isObj(w.probe) ? w.probe : null;
  const envs = Array.isArray(a.environments) ? (a.environments as unknown[]) : [];
  const checks = Array.isArray(a.checks) ? (a.checks as unknown[]).filter(isObj) : [];
  // Fusion's measured values are rounded after a unit change (mm, mm², mm³, g): a range is safer than equals (docs/adr/084)
  if (a.tool === 'fusion@1')
    for (const c of checks)
      if (c.op === 'equals' && typeof c.path === 'string' && FUSION_MEASURES.test(c.path) && typeof c.value === 'number')
        W.push(
          `checks ${typeof c.id === 'string' ? c.id : '?'}: ${c.path} is a measured value (rounded to 4 decimals after the unit change): check it with op range and a small tolerance, not equals`,
        );
  // the learner's own Blender may be 4.2: a check of what reads differently before 5.0
  if (a.tool === 'blender@1' && envs.includes('companion')) {
    const l = isObj(a.local) ? a.local : null;
    const min = l && typeof l.minVersion === 'string' ? l.minVersion : MIN_LOCAL_BLENDER;
    if (!versionAtLeast(min, '5.0'))
      for (const c of checks)
        if (typeof c.path === 'string' && BLENDER_DIFFERS_BEFORE_5.test(c.path))
          W.push(
            `checks ${typeof c.id === 'string' ? c.id : '?'}: ${c.path} reads differently in Blender before 5.0 (use_nodes is a switch there; EEVEE is BLENDER_EEVEE_NEXT in 4.x), and the learner’s own Blender may be ${min}: set local.minVersion "5.0" or check something else`,
          );
  }
  if (a.tool === 'wireshark@1' && w && !(probe && Array.isArray(probe.targets) && probe.targets.length > 0))
    W.push(
      'workspace.probe.targets: name the captures the checks read (the starting capture, exports/…): without targets the probe reads every capture under the home, the learner’s own too, within its time',
    );
  if (a.tool === 'blender@1' && Array.isArray(a.checks))
    for (const c of a.checks) {
      if (!isObj(c) || typeof c.path !== 'string') continue;
      const m = /\.render\.(resolutionX|resolutionY|samples)$/.exec(c.path);
      if (!m) continue;
      const key = m[1] as keyof typeof BLENDER_RENDER_WARN;
      const asks = c.op === 'equals' && isNum(c.value) ? c.value : c.op === 'range' && isNum(c.min) ? c.min : null;
      if (asks !== null && asks > BLENDER_RENDER_WARN[key])
        W.push(
          `checks ${typeof c.id === 'string' ? c.id : '?'}: a render with ${key} ${String(asks)} (over ${String(BLENDER_RENDER_WARN.resolutionX)}×${String(BLENDER_RENDER_WARN.resolutionY)} or ${String(BLENDER_RENDER_WARN.samples)} samples) is slow on the server's software renderer (llvmpipe, 3 CPUs): ask for a smaller one`,
        );
    }
  return W;
}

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
      if (!(known as readonly string[]).includes(e))
        E.push(
          e === 'companion'
            ? `environments: ${tool.id} cannot run on the learner’s computer (companion is for ${Object.values(TOOL_CATALOG)
                .filter(t => t.local)
                .map(t => t.id)
                .join(', ')})`
            : `environments: ${tool.id} has no environment ${qv(e)} (${known.join(', ')})`,
        );
    if (new Set(envs).size !== envs.length) E.push('environments lists one twice');
    if (known.includes('localstack') && envs[0] !== 'localstack')
      E.push(
        'environments: LocalStack comes first, the default (no account and no card); a step that needs a real account says so ("needs")',
      );
  }
  const costly = allowed.filter(e => (tool.environments.find(x => x.id === e)?.cost ?? 'none') !== 'none');
  // Fusion: the costNote is the licence the learner needs (their own Fusion, signed in: Personal Use or Education)
  if (costly.length || tool.id === 'fusion@1') key(a.costNote, 'costNote', true);
  else if (a.costNote != null) key(a.costNote, 'costNote', false);
  if (a.region != null && !(typeof a.region === 'string' && /^[a-z]{2}(-[a-z]+)+-\d{1,2}$/.test(a.region)))
    E.push('region must be a region of the tool (e.g. "eu-central-1")');
  else if (typeof a.region === 'string' && /^(?:cn|us-gov|us-iso[a-z]?|eu-iso[a-z]?)-/.test(a.region))
    E.push(`region ${a.region} is in another AWS partition (China, GovCloud, ISO): the tool reaches the standard partition only`);

  if (a.prepare != null) for (const m of prepareProblems(tool.id, a.prepare)) E.push(`prepare: ${m}`);
  // the program on the learner's own computer (environment companion, docs/adr/084)
  const onComputer = allowed.includes('companion');
  if (a.local != null) {
    if (!onComputer) E.push(`local is for a task on the learner’s computer: list companion in environments (${tool.id})`);
    else if (!isObj(a.local)) E.push('local is {folder?, blobs?, open?, probe?, minVersion?}');
    else E.push(...localProblems(tool.id, a.local));
  } else if (onComputer && tool.id === 'blender@1')
    E.push('local is required for Blender on the learner’s computer: {probe: {targets}} (the files its probe opens, in the task folder)');
  // a tool whose only place is the learner's computer needs no workspace (blender@1 listing companion alone)
  const inWorkspace = !!tool.workspace && (allowed.includes('workspace') || !Array.isArray(a.environments));
  // a tool in a terminal workspace (terminal@1, docs/TOOL_TASKS.md §19): the image, the starting files, where the shell starts
  if (tool.workspace && !inWorkspace) {
    if (a.workspace != null) E.push(`workspace is for the environment workspace: list it in environments (${tool.id})`);
  } else if (tool.workspace) {
    const w = a.workspace;
    // a streamed desktop (desktop@1, docs/TOOL_TASKS.md §20) names a desktop image; a terminal one of the terminal images;
    // a tool with images of its own (blender@1, wireshark@1, §21–22) one of them
    const images = tool.images ?? (tool.desktop ? DESKTOP_IMAGE_IDS.filter(i => !WORKSPACE_IMAGES[i]?.probe) : WORKSPACE_IMAGE_IDS);
    if (!isObj(w)) E.push(`workspace is required for ${tool.id}: {image, files?, cwd?} (images: ${images.join(', ')})`);
    else {
      const keys = tool.desktop ? WORKSPACE_KEYS_DESKTOP : WORKSPACE_KEYS;
      for (const k of Object.keys(w))
        if (!keys.includes(k))
          E.push(
            WORKSPACE_KEYS_DESKTOP.includes(k)
              ? `workspace.${k} is for a task in a streamed desktop (desktop@1, blender@1, wireshark@1), not ${tool.id}`
              : `workspace: unknown field ${k} (${keys.join(', ')})`,
          );
      const image = typeof w.image === 'string' && has(WORKSPACE_IMAGES, w.image) ? WORKSPACE_IMAGES[w.image] : undefined;
      if (!(typeof w.image === 'string' && images.includes(w.image)))
        E.push(
          image && tool.desktop && !tool.images && image.kind === 'desktop' && image.probe
            ? `workspace.image ${image.id} is the image of ${toolOfImage(image.id)}: name that tool (its probe reads the task's files), or one of ${images.join(', ')}`
            : `workspace.image must be one of ${images.join(', ')}`,
        );
      const files = w.files ?? {};
      const filesOk = isObj(files) && Object.values(files).every(v => typeof v === 'string');
      if (!filesOk) E.push('workspace.files is path → text (the starting files under the home)');
      else if (w.cwd != null && typeof w.cwd !== 'string') E.push('workspace.cwd is a folder under the home');
      else {
        const why = workspaceFilesProblem(files, typeof w.cwd === 'string' ? w.cwd : undefined);
        if (why) E.push(`workspace: ${why}`);
      }
      if (tool.desktop && image && images.includes(image.id))
        E.push(...desktopWorkspaceProblems(image, w, filesOk ? files : {}, tool.observes));
    }
  } else if (a.workspace != null)
    E.push(`workspace is for a tool in a workspace (terminal@1, desktop@1, blender@1, wireshark@1), not ${tool.id}`);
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

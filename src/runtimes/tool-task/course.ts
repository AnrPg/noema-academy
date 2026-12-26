/* The course's choice for a tool with a free emulator (AWS: LocalStack or the learner's own account; the owner's pick 3 B): asked
   once per subject, before its first task. What the choice screen says comes from the pack itself: how many of the course's
   tasks of that tool run fully on the emulator (their steps all run there) and which only show some steps done, and what the
   authors say a real account may cost (each task's costNote: listed as written, never added up or guessed). */
import { TOOL_CATALOG, type ToolEnvironment } from '../../contracts/tool-task.ts';
import type { ToolPlace } from '../../ports/tool.ts';
import { readTask, type TaskModel } from './session.ts';

type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);

/** does this task ask the course's question: an emulator and an account among its environments */
export function asksPlace(task: TaskModel): boolean {
  const envs = TOOL_CATALOG[task.tool]?.environments ?? [];
  const where = (e: ToolEnvironment) => envs.find(x => x.id === e)?.where;
  return task.environments.some(e => where(e) === 'device') && task.environments.some(e => where(e) === 'api');
}

/** does this task ask the course's other question (the owner's pick M5 A): the program on the learner's computer (environment
    companion) and a workspace on our server among its environments (Blender) */
export function asksComputer(task: TaskModel): boolean {
  const envs = TOOL_CATALOG[task.tool]?.environments ?? [];
  const where = (e: ToolEnvironment) => envs.find(x => x.id === e)?.where;
  return task.environments.some(e => where(e) === 'companion') && task.environments.includes('workspace');
}

/** where a task runs for a course's choice */
export function environmentFor(task: TaskModel, place: ToolPlace | null): ToolEnvironment {
  const envs = TOOL_CATALOG[task.tool]?.environments ?? [];
  const device = task.environments.find(e => envs.find(x => x.id === e)?.where === 'device');
  const account = task.environments.find(e => envs.find(x => x.id === e)?.where === 'api');
  // the program on the learner's own computer (environment companion, docs/adr/078)
  const computer = task.environments.find(e => envs.find(x => x.id === e)?.where === 'companion');
  // a workspace on our server (Blender's desktop)
  const server = task.environments.find(e => e === 'workspace');
  if (place === 'computer' && computer) return computer;
  if (place === 'server' && server) return server;
  if (place === 'account' && account) return account;
  if (place === 'emulator' && device) return device;
  return task.environments[0] ?? 'localstack';
}

export interface CourseTasks {
  readonly total: number;
  /** tasks whose every step runs on the emulator */
  readonly full: number;
  /** tasks with steps that are only watched there */
  readonly watched: number;
  /** what the authors say a real account may cost: per task, its title and its note (as written in the pack) */
  readonly costs: readonly { readonly title: string; readonly note: string }[];
}

/** the course's tasks of one tool (the open pack's activities), with the words of the learner's locale */
export function courseTasks(items: Readonly<Record<string, unknown>>, tool: string, locale: string | null): CourseTasks {
  let total = 0,
    full = 0,
    watched = 0;
  const costs: { title: string; note: string }[] = [];
  for (const [id, raw] of Object.entries(items)) {
    if (!isObj(raw) || raw.runtime !== 'tool-task@1' || raw.tool !== tool) continue;
    const task = readTask({ ...raw, id: typeof raw.id === 'string' ? raw.id : id });
    if (!task || !asksPlace(task)) continue;
    total++;
    if (task.steps.some(s => s.needs !== null)) watched++;
    else full++;
    const words = stringsOf(raw, locale);
    const note = task.costNote ? words[task.costNote] : undefined;
    if (typeof note === 'string' && note.trim())
      costs.push({ title: (task.title ? words[task.title] : undefined) ?? words[task.goal] ?? task.id, note });
  }
  return { total, full, watched, costs };
}

/** an item's string table in a locale (then English, then its first) */
function stringsOf(item: Obj, locale: string | null): Readonly<Record<string, string>> {
  const all = isObj(item.strings) ? item.strings : {};
  for (const l of [locale, 'en', Object.keys(all)[0]]) {
    const tb = l ? all[l] : undefined;
    if (isObj(tb)) return tb as Readonly<Record<string, string>>;
  }
  return {};
}

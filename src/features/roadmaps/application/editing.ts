/* noema-lite — 🧭 editing a Roadmap's map (docs/CURRICULUM.md §4, §9): a step's texts and links, new and removed steps,
   subjects the learner attaches to steps (📦), new chapter plans, and the learner's own files of a step (📎).
   The surface is the old window.NoemaCurriculum.Edit: { ok } | { error } in the learner's words. */
import {
  addStep,
  askReplan,
  assignBlock,
  cannotAssign,
  fileUsed,
  generated,
  isSubjectPack,
  outlineIn,
  packSignature,
  packSummary,
  pageRange,
  patchStep,
  possibleParents,
  possibleChildren,
  removeStep,
  type EditRefusal,
  type StepPatch,
  type SubjectPack,
} from '../domain/editing.ts';
import { NoemaError } from '../../../kernel/errors.ts';
import type { PlanResult } from '../domain/curriculum.ts';
import { asText } from '../domain/texts.ts';
import { planBatch } from '../domain/work.ts';
import { ROLES, type MaterialFile, type Roadmap, type Step } from '../domain/model.ts';
import type { CurriculumCore, CurriculumInternals } from './curriculum.ts';
import type { CurriculumDeps } from './curriculum-ports.ts';

type Refused = { error: string; code?: string };

/** A file the learner adds to a step: a file alone, or with the pages of it that belong to the step, or one already stored. */
export type MaterialItem =
  | Blob
  | { file: Blob & { name?: string }; range?: readonly unknown[] | null }
  | { fileId: string; range?: readonly unknown[] | null; file?: undefined };
const isItem = (x: MaterialItem): x is Exclude<MaterialItem, Blob> => typeof x === 'object' && ('file' in x || 'fileId' in x);

interface FileInfo {
  name: string;
  size: number;
  type: string;
  pages: number | null;
  outline: unknown[];
  sha256: string | null;
  added: string;
}

export function createEditing(C: CurriculumCore, inner: CurriculumInternals, deps: CurriculumDeps) {
  const { reporter, llm, clock } = deps;
  const rt = C.rt,
    errW = C.errW;
  const push = (acc: string | null): void => {
    deps.cloud.push(acc);
  };
  const refusal = (why: EditRefusal): string =>
    why === 'stepNotFound'
      ? rt('roadmap.stepNotFound')
      : why === 'planLocked'
        ? rt('roadmap.edit.planLocked')
        : why === 'loop'
          ? rt('roadmap.edit.loop')
          : rt('roadmap.edit.needName');
  const metaKey = (acc: string | null, subjectId: string): string => `noema1:${String(acc)}:a:packmeta:${subjectId}`;
  const readMeta = (acc: string | null, subjectId: string): Record<string, unknown> | null => {
    try {
      return JSON.parse(deps.kv.get(metaKey(acc, subjectId)) ?? 'null') as Record<string, unknown> | null;
    } catch (e) {
      reporter.report('roadmaps.edit.packmeta', e, 'warning');
      return null;
    }
  };

  /** Change a step. patch: { title, summary, role, learningGoals, chapters, parents, children }. Chapters and learning goals
      change only BEFORE the step is generated; the rest always. → { ok: true } | { error } */
  function update(acc: string | null, cid: string, id: string, patch: StepPatch): { ok: true } | Refused {
    const c = C.get(acc, cid);
    if (!c?.nodes[id]) return { error: rt('roadmap.stepNotFound') };
    const r = patchStep(c, id, patch, { nowIso: inner.iso(), stamp: clock.now().toString(36).slice(-3) });
    if ('error' in r) return { error: refusal(r.error) };
    const n = c.nodes[id];
    if (patch.title != null && n.pack?.id && !n.pack.assigned)
      C.kvSet(acc, 'subjoverride:' + n.pack.id, {
        ...C.kvGet<Record<string, unknown>>(acc, 'subjoverride:' + n.pack.id, {}),
        title: n.title,
      });
    if (r.changed.length) C.dropI18n(c, id, r.changed); // 🌐 their translations no longer fit
    C.save(acc, c);
    return { ok: true };
  }
  /** Add a step → its id. */
  function add(
    acc: string | null,
    cid: string,
    o: { title: unknown; summary?: string; role?: string; parents?: readonly string[]; children?: readonly string[] },
  ): { ok: true; id: string } | Refused {
    const c = C.get(acc, cid);
    if (!c) return { error: rt('roadmap.notFound') };
    const r = addStep(c, o);
    if ('error' in r) return { error: refusal(r.error) };
    C.save(acc, c);
    return r;
  }
  /** Remove a step. bridge: its prerequisites become prerequisites of its dependents (keeps the order). deleteMaterial: the
      subject made for it goes too (else it stays a normal subject). */
  async function remove(
    acc: string | null,
    cid: string,
    id: string,
    { bridge = true, deleteMaterial = true }: { bridge?: boolean; deleteMaterial?: boolean } = {},
  ): Promise<{ ok: true } | Refused> {
    const c = C.get(acc, cid);
    const n = c ? removeStep(c, id, bridge) : null;
    if (!c || !n) return { error: rt('roadmap.stepNotFound') };
    if (n.material?.files?.length && !n.pack?.id) {
      if (deps.files.available())
        deps.files.removeAll(acc, C.packId(c, id)).catch((e: unknown) => {
          reporter.report('roadmaps.edit.remove', e, 'warning');
        });
      for (const f of n.material.files) if (f.fileId) dropUnused(acc, c, f.fileId);
    }
    const P = C.kvGet<Record<string, unknown>>(acc, 'curprog:' + cid, {});
    if (P[id]) {
      Reflect.deleteProperty(P, id);
      C.kvSet(acc, 'curprog:' + cid, P);
    }
    C.save(acc, c);
    const pid = n.pack?.id;
    if (pid && deps.library.available()) {
      // 📦 a subject the learner attached (or that other steps use) stays — 📚 on the Shelf when no step uses it any more
      if (n.pack?.assigned || C.stepsOf(acc, pid).length) toShelf(acc, cid, id, pid);
      else if (deleteMaterial)
        await deps.library.deleteSubject({ id: pid, curriculum: null }).catch((e: unknown) => {
          reporter.report('roadmaps.edit.deleteSubject', e, 'warning');
        });
      else {
        const m = readMeta(acc, pid);
        if (m) unlink(acc, pid, m); // keep it as a normal subject
      }
    }
    return { ok: true };
  }
  /** A subject made for this step (its metadata names the step) becomes a normal subject — 📚 on the Shelf. */
  function toShelf(acc: string | null, cid: string, nid: string | null, subjectId: string): void {
    const m = readMeta(acc, subjectId);
    if (m && m.curriculum === cid && (!nid || m.node === nid)) unlink(acc, subjectId, m);
  }
  /** The subject's metadata no longer names a Roadmap step. */
  function unlink(acc: string | null, subjectId: string, m: Record<string, unknown>): void {
    Reflect.deleteProperty(m, 'curriculum');
    Reflect.deleteProperty(m, 'node');
    deps.kv.set(metaKey(acc, subjectId), JSON.stringify(m));
  }
  const assignNo = (why: string): string =>
    why === 'generating' ? rt('roadmap.assign.generating') : why === 'missing' ? rt('roadmap.stepNotFound') : rt('roadmap.notFound');

  /** 📦 Attach a subject pack the learner already has to a step. The step is then taught by that pack — it is never
      generated — and ONLY this step is re-planned to describe the pack; it stays closed until its new plan is here. The
      subject keeps its id (its progress, notes and conversations stay); the same subject may teach several steps. A subject
      this step had prepared goes to 📚 the Shelf. In a shared Roadmap the group keeps the step's shared plan (n.groupPlan).
      from: who chose it ('me' | 'import' | 'claude' | 'share'). → { ok, replan } | { error, code } */
  async function assign(
    acc: string | null,
    cid: string,
    nid: string,
    subjectId: string,
    { from = 'me' }: { from?: string } = {},
  ): Promise<{ ok: true; replan: boolean } | Refused> {
    let c = C.get(acc, cid);
    let n = c?.nodes[nid];
    const no = c ? assignBlock(n) : 'roadmap';
    if (no) return { error: assignNo(no), code: no };
    if (n?.pack?.id === subjectId && n.pack.assigned) return { ok: true, replan: !!n.replan };
    if (subjectId.startsWith('lang:')) return { error: rt('roadmap.assign.language'), code: 'language' };
    const meta = deps.library.available() ? (await deps.library.subjectsFor(acc)).find(s => s.id === subjectId) : undefined;
    if (!meta) return { error: rt('roadmap.assign.notInLibrary'), code: 'notInLibrary' };
    if (meta.kind === 'language') return { error: rt('roadmap.assign.language'), code: 'language' };
    let pack: SubjectPack | null;
    try {
      const p = await deps.library.loadSubject(acc, subjectId);
      pack = isSubjectPack(p) ? p : null;
    } catch (e) {
      return { error: (e instanceof Error && e.message ? errW(e) : '') || rt('roadmap.assign.loadFailed'), code: 'load' };
    }
    if (!pack?.chapters.length) return { error: rt('roadmap.assign.noChapters'), code: 'empty' };
    c = C.get(acc, cid);
    n = c?.nodes[nid];
    const again = c ? assignBlock(n) : 'roadmap';
    if (again || !c || !n) return { error: assignNo(again ?? 'missing'), code: again ?? 'missing' };
    const old = n.pack?.id && !n.pack.assigned && n.pack.id !== subjectId ? n.pack.id : null;
    const at = inner.iso();
    const s = packSummary(pack);
    n.pack = {
      id: subjectId,
      status: 'ready',
      assigned: { from, at },
      title: asText(meta.title || pack.subject?.title) || subjectId,
      description: asText(meta.description || pack.subject?.description).slice(0, 400), // a card's words may be anything: text
      version: pack.version || meta.version || null,
      sections: s.sections,
      exercises: s.exercises,
      chapters: s.chapters,
      outline: s.outline,
    };
    n.assignedAt = at;
    if (c.shared && !c.shared.ended && !n.groupPlan) n.groupPlan = C.planOf(n); // 👥 shared: the new plan is mine only
    const replan = !!n.chapters?.length || c.stage === 'done'; // while the map is being created, the plan stage plans it with the others
    if (replan) askReplan(c, n, clock.now()); // only this step: its plan now follows the pack
    (c.log ??= []).push({
      t: clock.now(),
      m: '📦 ' + rt('roadmap.assign.log', { step: n.title, subject: n.pack.title ?? '', replan: replan ? 'yes' : 'no' }),
    });
    C.save(acc, c);
    if (old) toShelf(acc, cid, nid, old);
    push(acc);
    return { ok: true, replan };
  }

  /** 📦 A subject that teaches steps got a new version (an update from 🌍 Explore, a share accepted again, a new import):
      each step it teaches follows it — only those steps are re-planned (the subject is never changed by a plan). → how many */
  function refreshAssigned(acc: string | null, subjectId: string, pack: unknown): number {
    if (!isSubjectPack(pack) || !pack.chapters.length) return 0;
    let k = 0;
    const next = packSummary(pack);
    for (const { c: c0, nid } of C.stepsOf(acc, subjectId)) {
      const c = C.get(acc, c0.id),
        n = c?.nodes[nid];
      if (!c || !n?.pack?.assigned || n.pack.id !== subjectId || packSignature(n.pack) === packSignature(next)) continue;
      n.pack = { ...n.pack, ...(JSON.parse(JSON.stringify(next)) as typeof next) };
      askReplan(c, n, clock.now());
      (c.log ??= []).push({ t: clock.now(), m: '📦 ' + rt('roadmap.assign.newVersion', { subject: n.pack.title ?? '', step: n.title }) });
      C.save(acc, c);
      k++;
    }
    if (k) push(acc);
    return k;
  }
  /** 📦 Take an attached subject off a step: the subject stays (📚 on the Shelf when no other step uses it); the step is
      planned and prepared again the usual way — in a shared Roadmap it gets the group's plan and prepared step back. */
  function detach(acc: string | null, cid: string, nid: string): { ok: true; group: boolean } | Refused {
    const c = C.get(acc, cid);
    const n = c?.nodes[nid];
    if (!c || !n?.pack?.assigned) return { error: rt('roadmap.detach.none') };
    const title = n.pack.title ?? '';
    n.pack = null;
    n.assignedAt = inner.iso();
    Reflect.deleteProperty(n, 'planFrom');
    Reflect.deleteProperty(n, 'reviewed');
    const group = !!n.groupPlan;
    if (group) {
      // 👥 shared: back to the group's plan (and its prepared step)
      C.setPlan(n, n.groupPlan as ReturnType<typeof C.planOf>);
      Reflect.deleteProperty(n, 'groupPlan');
      Reflect.deleteProperty(n, 'replan');
    } else {
      if (n.chapters?.length) {
        n.replan = true;
        n.replanAt = C.stampAfter(n.plannedAt, n.replanAt);
      } else Reflect.deleteProperty(n, 'replan');
      if (c.stage === 'done') c.stage = 'plan';
    }
    (c.log ??= []).push({ t: clock.now(), m: '📦 ' + rt('roadmap.detach.log', { subject: title, step: n.title }) });
    C.save(acc, c);
    push(acc);
    return { ok: true, group };
  }
  /** (Re)plan the chapters of some steps with the chapter planner — e.g. a step you added, or with your own instruction. */
  async function plan(
    acc: string | null,
    cid: string,
    ids0: readonly string[],
    { instruction = '', onLog = () => undefined }: { instruction?: string; onLog?: (m: string) => void } = {},
  ): Promise<{ ok: true; queued?: boolean; stale?: string[] } | Refused> {
    const c = C.get(acc, cid);
    if (!c) return { error: rt('roadmap.notFound') };
    const ids = ids0.filter(id => c.nodes[id] && !C.planLocked(c.nodes[id]));
    if (!ids.length) return { ok: true };
    if (c.provider === 'claudeapp') {
      // the learner chose the Claude app (their Claude plan) for this Roadmap: it plans them (the jobs), no API cost here
      for (const id of ids) {
        const n = c.nodes[id];
        if (!n) continue;
        n.replan = true;
        n.replanAt = C.stampAfter(n.plannedAt, n.replanAt);
        if (instruction) n.planWish = instruction;
        else Reflect.deleteProperty(n, 'planWish');
      }
      if (c.stage === 'done') c.stage = 'plan';
      C.save(acc, c);
      push(acc);
      return { ok: true, queued: true };
    }
    const x = C.ctx(c);
    onLog('📚 ' + rt('roadmap.plan.planning'));
    const asked = (n: Step | undefined): string => JSON.stringify([n?.pack?.id ?? null, n?.assignedAt ?? null]); // 📦 which subject teaches each step now
    const was = Object.fromEntries(ids.map(id => [id, asked(c.nodes[id])]));
    const provider = llm.pick(acc, c.provider);
    const { data, usage } = await llm.json<PlanResult>({
      acc,
      provider,
      model: provider === 'claude' ? (c.model as string | undefined) || undefined : undefined,
      system: C.prompts.PLANNER_SYSTEM,
      prompt:
        C.prompts.planPrompt(x, C.snapshot(c, { withSummaries: true }), ids) +
        C.prompts.materialText(c, ids) +
        C.packageText(c, ids) +
        (await C.materialPages(acc, c, ids)) +
        C.prompts.wishText(instruction || ''),
      schema: C.schemas.S_PLAN,
      name: 'submit_chapter_plans',
      maxTokens: 16000,
      validate: d => C.validatePlans(d, ids, c),
    });
    const cur = C.get(acc, cid) ?? c;
    // a subject attached / taken off meanwhile: this plan is for the old one
    const stale = data.plans.filter(p => p.nodeId in was && was[p.nodeId] !== asked(cur.nodes[p.nodeId])).map(p => p.nodeId);
    C.applyPlans(cur, { ...data, plans: data.plans.filter(p => !stale.includes(p.nodeId)) });
    const total = (cur.usage ??= { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }) as Record<string, number>;
    for (const k of Object.keys(total)) total[k] = (total[k] ?? 0) + ((usage as Record<string, number | undefined> | undefined)?.[k] ?? 0);
    C.save(acc, cur);
    return { ok: true, stale };
  }
  /** ✨ Re-plan every step that is not prepared yet, the way the Roadmap is planned (the Claude app, an API key or Gemini).
      Prepared steps keep their chapters. The re-planned steps are reviewed again before they are prepared.
      → { ok, count, queued } (queued: the Claude app will do it) */
  async function replanAll(
    acc: string | null,
    cid: string,
    {
      instruction = '',
      onLog = () => undefined,
      signal,
    }: { instruction?: string; onLog?: (m: string, extra?: { progress: number }) => void; signal?: AbortSignal } = {},
  ): Promise<{ ok?: true; count: number; queued?: boolean; error?: string }> {
    const c = C.get(acc, cid);
    if (!c) return { error: rt('roadmap.notFound'), count: 0 };
    const ids = C.order(c).filter(id => c.nodes[id] && !generated(c.nodes[id]));
    if (!ids.length) return { ok: true, count: 0 };
    for (const id of ids) {
      const n = c.nodes[id];
      if (!n) continue;
      if (!c.autoApprove) Reflect.deleteProperty(n, 'reviewed');
      const s = n.pack?.status;
      if (n.pack && (s === 'app' || s === 'failed' || s === 'paused')) n.pack = { ...n.pack, status: null, queuedAt: null };
    }
    C.save(acc, c);
    if (c.provider === 'claudeapp') {
      const r = await plan(acc, cid, ids, { instruction });
      return { ...r, count: ids.length };
    }
    let rest = ids.slice(),
      done = 0;
    while (rest.length) {
      if (signal?.aborted) return { error: rt('roadmap.stopped'), count: done };
      const b = planBatch(C.get(acc, cid) ?? c, rest);
      onLog(
        '📚 ' +
          rt('roadmap.plan.batch', {
            from: done + 1,
            to: done + b.length,
            n: ids.length,
            list: b.map(id => c.nodes[id]?.title).join(', '),
          }),
        { progress: done / ids.length },
      );
      await plan(acc, cid, b, { instruction });
      done += b.length;
      rest = rest.filter(id => !b.includes(id));
    }
    onLog('✅ ' + rt('roadmap.plan.replanned', { n: ids.length }), { progress: 1 });
    return { ok: true, count: ids.length };
  }
  /** A file of the Roadmap that no step uses any more is deleted (device + cloud). Mutates and saves c. */
  function dropUnused(acc: string | null, c: Roadmap, fileId: string): void {
    if (fileUsed(c, fileId)) return;
    if (deps.files.available())
      deps.files.remove(acc, C.curStore(c.id), fileId).catch((e: unknown) => {
        reporter.report('roadmaps.edit.dropFile', e, 'warning');
      });
    const files = c.files;
    if (files) {
      Reflect.deleteProperty(files, fileId);
      C.save(acc, c);
    }
  }
  const filesOf = (c: Roadmap): Record<string, FileInfo> => (c.files ?? {}) as Record<string, FileInfo>;
  /** Store a file once for the Roadmap (the same file again → the same id) → fileId */
  async function storeFile(
    acc: string | null,
    cid: string,
    file: Blob & { name?: string },
    onLog: (m: string) => void = () => undefined,
  ): Promise<string> {
    let c = C.get(acc, cid);
    if (!c) throw new NoemaError('state.not_found', rt('roadmap.notFound'), { params: { key: 'roadmap.notFound' } });
    const name = file.name ?? '';
    const same = Object.entries(filesOf(c)).find(([, x]) => x.name === name && x.size === file.size);
    if (same) return same[0];
    let k = Object.keys(filesOf(c)).length + 1;
    while (filesOf(c)['f' + String(k)]) k++;
    const fileId = 'f' + String(k);
    onLog(`📎 ${name}…`);
    await deps.files.put(acc, C.curStore(cid), fileId, file, { name });
    const info: FileInfo = { name, size: file.size, type: file.type || '', pages: null, outline: [], sha256: null, added: inner.iso() };
    try {
      const x = await deps.viewer.extract(file, name, { maxPages: 1 });
      info.pages = x.pageCount || null;
      info.outline = (x.outline ?? []).slice(0, 150);
    } catch (e) {
      reporter.report('roadmaps.material', e, 'warning');
    }
    if (file.size < 300 * 1048576)
      info.sha256 = await deps.files.sha256(file).catch((e: unknown) => {
        reporter.report('roadmaps.material.sha256', e, 'info');
        return null;
      });
    c = C.get(acc, cid) ?? c;
    c.files = { ...filesOf(c), [fileId]: info };
    C.save(acc, c);
    return fileId;
  }
  /** 📎 The learner's own files for a step (before it is prepared). items: File | { file, range } | { fileId, range } (range
      = [first, last] page of the file that belongs to this step). Each file is stored once per Roadmap; the step gets an
      entry with its pages, the part of the outline in them and the first lines — for the planner. */
  async function addMaterial(
    acc: string | null,
    cid: string,
    id: string,
    items: readonly MaterialItem[],
    { onLog = () => undefined }: { onLog?: (m: string) => void } = {},
  ): Promise<{ ok: true; added: MaterialFile[] } | Refused> {
    let c = C.get(acc, cid);
    const n = c?.nodes[id];
    if (!c || !n) return { error: rt('roadmap.stepNotFound') };
    if (generated(n)) return { error: rt('roadmap.material.locked') };
    if (!deps.files.available()) return { error: rt('roadmap.material.noFiles') };
    const added: MaterialFile[] = [];
    for (const it0 of items) {
      const it = isItem(it0) ? it0 : { file: it0 as Blob & { name?: string }, range: null };
      const fileId = 'fileId' in it && it.fileId ? it.fileId : await storeFile(acc, cid, it.file as Blob & { name?: string }, onLog);
      c = C.get(acc, cid) ?? c;
      const info = filesOf(c)[fileId];
      if (!info) continue;
      const have = c.nodes[id]?.material?.files ?? [];
      const range = pageRange(it.range, true);
      if ([...have, ...added].some(x => x.fileId === fileId && String(x.range) === String(range))) continue;
      let k = have.length + added.length + 1;
      const used = new Set([...have, ...added].map(x => x.srcId));
      while (used.has('m' + String(k))) k++;
      let excerpt = '';
      try {
        const blob = it.file ?? (await deps.files.get(acc, C.curStore(cid), fileId))?.blob;
        if (blob) {
          const x = await deps.viewer.extract(blob, info.name, { maxPages: 6, outline: false, from: range ? range[0] : 1 });
          excerpt = (x.pages ?? []).join('\n').slice(0, 1500);
        }
      } catch (e) {
        reporter.report('roadmaps.material', e, 'warning');
      }
      added.push({
        srcId: 'm' + String(k),
        fileId,
        name: info.name,
        size: info.size,
        type: info.type,
        pages: info.pages,
        range,
        outline: outlineIn(info.outline, range),
        excerpt,
        sha256: info.sha256,
        added: inner.iso(),
      });
    }
    c = C.get(acc, cid) ?? c;
    const m = c.nodes[id];
    if (m) m.material = { files: [...(m.material?.files ?? []), ...added] };
    C.save(acc, c);
    return { ok: true, added };
  }
  async function removeMaterial(acc: string | null, cid: string, id: string, srcId: string): Promise<{ ok: true } | Refused> {
    const c = C.get(acc, cid);
    const n = c?.nodes[id];
    if (!c || !n) return { error: rt('roadmap.stepNotFound') };
    if (generated(n)) return { error: rt('roadmap.material.locked') };
    const f = (n.material?.files ?? []).find(x => x.srcId === srcId);
    n.material = { files: (n.material?.files ?? []).filter(x => x.srcId !== srcId) };
    C.save(acc, c);
    if (f?.fileId) dropUnused(acc, c, f.fileId);
    else if (deps.files.available())
      await deps.files.remove(acc, C.packId(c, id), srcId).catch((e: unknown) => {
        reporter.report('roadmaps.edit.removeMaterial', e, 'warning');
      });
    return { ok: true };
  }
  /** Change the pages of a step's material entry (before it is prepared). */
  function setMaterialRange(
    acc: string | null,
    cid: string,
    id: string,
    srcId: string,
    range: readonly unknown[] | null,
  ): { ok: true } | Refused {
    const c = C.get(acc, cid);
    const f = c?.nodes[id]?.material?.files?.find(x => x.srcId === srcId);
    if (!c || !f) return { error: rt('roadmap.material.notFound') };
    if (generated(c.nodes[id])) return { error: rt('roadmap.material.prepared') };
    f.range = pageRange(range, false);
    const info = f.fileId ? filesOf(c)[f.fileId] : undefined;
    if (info) f.outline = outlineIn(info.outline, f.range);
    C.save(acc, c);
    return { ok: true };
  }
  return {
    update,
    add,
    remove,
    plan,
    replanAll,
    possibleParents,
    possibleChildren,
    generated,
    planLocked: C.planLocked,
    assign,
    detach,
    refreshAssigned,
    cannotAssign,
    assignBlock: (_c: unknown, n: Step | null | undefined) => assignBlock(n),
    toShelf,
    ROLES: [...ROLES] as string[],
    addMaterial,
    removeMaterial,
    setMaterialRange,
    storeFile,
  };
}

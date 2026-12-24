/**
 * 📦 A subject the learner already has, on a step of a Roadmap (docs/CURRICULUM.md §9): attach it, then re-plan only that
 * step — right away here (an API key / Gemini), or by the Claude app (it does it by itself). Another subject attached while a
 * re-plan runs: its answer is dropped (plan → stale) and the step is planned again. What happens is told as news (the screens
 * say it in the learner's words).
 */
import type { Roadmap } from '../domain/model.ts';

export interface AttachDeps {
  get(account: string, roadmapId: string): Roadmap | null;
  save(account: string, c: Roadmap): void;
  /** the curriculum's assign: → its refusal, or whether the step needs a new plan */
  assign(
    account: string,
    roadmapId: string,
    stepId: string,
    subjectId: string,
    o: { from: string },
  ): Promise<{ error?: unknown; replan?: boolean }>;
  /** the curriculum's plan of these steps: queued for the Claude app, or the steps whose answer came too late — or its
      refusal (the Roadmap is gone: deleted on another device while the plan ran) */
  plan(
    account: string,
    roadmapId: string,
    stepIds: readonly string[],
  ): Promise<{ queued?: boolean; stale?: readonly string[]; error?: unknown } | null | undefined>;
  detach(account: string, roadmapId: string, stepId: string): { error?: unknown };
  /** this AI can plan here (its key is on this device) */
  keyReady(account: string, provider: string): boolean;
}

export type AttachNews =
  | { readonly kind: 'error'; readonly error: unknown }
  | { readonly kind: 'teaches'; readonly subject: string; readonly title: string }
  | { readonly kind: 'attachedApp'; readonly title: string }
  | { readonly kind: 'attachedNoKey'; readonly title: string }
  | { readonly kind: 'attachedNow'; readonly title: string }
  | { readonly kind: 'appReplans'; readonly title: string }
  | { readonly kind: 'newPlan'; readonly title: string; readonly assigned: boolean }
  | { readonly kind: 'replanFail'; readonly title: string; readonly error: unknown };

export interface StepAttach {
  /** 🔄 re-plan a step a subject was attached to (a second call while it runs plans it again afterwards) */
  replanNow(account: string, roadmapId: string, stepId: string): Promise<void>;
  /** attach, then re-plan only that step: → true when attached (quiet: no news when nothing else happens) */
  attach(account: string, roadmapId: string, stepId: string, subjectId: string, o?: { from?: string; quiet?: boolean }): Promise<boolean>;
  /** ↩ take the subject off; the step is re-planned when it needs it and an AI can: → the refusal, or null */
  detach(account: string, roadmapId: string, stepId: string): unknown;
}

export function createStepAttach(deps: AttachDeps, tell: (news: AttachNews) => void): StepAttach {
  const busy = new Set<string>(),
    again = new Set<string>();

  async function replanNow(acc: string, cid: string, nid: string): Promise<void> {
    const key = cid + '/' + nid;
    if (busy.has(key)) {
      again.add(key);
      return;
    }
    busy.add(key);
    const title = deps.get(acc, cid)?.nodes[nid]?.title || nid;
    try {
      let r: Awaited<ReturnType<AttachDeps['plan']>>;
      do {
        again.delete(key);
        r = await deps.plan(acc, cid, [nid]);
      } while ((again.has(key) || !!r?.stale?.includes(nid)) && !!deps.get(acc, cid)?.nodes[nid]?.replan);
      if (r?.error) tell({ kind: 'replanFail', title, error: r.error });
      else if (r?.queued) tell({ kind: 'appReplans', title });
      else tell({ kind: 'newPlan', title, assigned: !!deps.get(acc, cid)?.nodes[nid]?.pack?.assigned });
    } catch (e) {
      tell({ kind: 'replanFail', title, error: e });
    } finally {
      busy.delete(key);
      again.delete(key);
      const cc = deps.get(acc, cid);
      if (cc) deps.save(acc, cc);
    }
  }

  async function attach(
    acc: string,
    cid: string,
    nid: string,
    sid: string,
    { from = 'me', quiet = false }: { from?: string; quiet?: boolean } = {},
  ): Promise<boolean> {
    const r = await deps.assign(acc, cid, nid, sid, { from });
    if (r.error) {
      tell({ kind: 'error', error: r.error });
      return false;
    }
    const c = deps.get(acc, cid),
      n = c?.nodes[nid];
    if (!c || !n) return true;
    if (!r.replan) {
      if (!quiet) tell({ kind: 'teaches', subject: n.pack?.title ?? '', title: n.title });
      return true;
    }
    if (c.provider === 'claudeapp') tell({ kind: 'attachedApp', title: n.title });
    else if (!deps.keyReady(acc, c.provider ?? '')) tell({ kind: 'attachedNoKey', title: n.title });
    else {
      tell({ kind: 'attachedNow', title: n.title });
      void replanNow(acc, cid, nid);
    }
    return true;
  }

  function detach(acc: string, cid: string, nid: string): unknown {
    const r = deps.detach(acc, cid, nid);
    if (r.error) return r.error;
    const cc = deps.get(acc, cid);
    if (cc?.nodes[nid]?.replan && (cc.provider === 'claudeapp' || deps.keyReady(acc, cc.provider ?? ''))) void replanNow(acc, cid, nid);
    return null;
  }

  return { replanNow, attach, detach };
}

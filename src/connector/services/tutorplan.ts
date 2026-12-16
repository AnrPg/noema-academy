/* Who may use tutor mode (docs/TUTOR_MODE.md §5, the plan for charging). Off by default: every signed-in account may use it.
   With the server's switch NOEMA_TUTOR_PAYWALL=1 an account needs an active row in noema_entitlements (written only by the
   payment webhook with the service key; the learner can read their own row, never write it — cloud/supabase.sql, to come
   with the payment provider) or is inside the free trial (FREE_SESSIONS sessions). The trial is counted from the learner's
   own rows, so it is a courtesy limit, not a lock: the lock is the entitlement row. */
import type { ToolContext } from '../tool.ts';

export const FREE_SESSIONS = 3;
export interface Access {
  ok: boolean;
  plan: 'open' | 'paid' | 'trial' | 'none';
  /** one line for the learner (what they have, or how to get access) */
  note: string;
}

interface Entitlement {
  plan?: string;
  tutor_until?: string | null;
}

export async function tutorAccess(ctx: ToolContext, sessionsSoFar: number, starting: boolean): Promise<Access> {
  if (!ctx.env.secrets?.tutorPaywall) return { ok: true, plan: 'open', note: '' };
  let row: Entitlement | null = null;
  try {
    const r = await ctx.sb.request<Entitlement[] | null>(`/rest/v1/noema_entitlements?select=plan,tutor_until&user_id=eq.${ctx.uid}`);
    row = r?.[0] ?? null;
  } catch {
    row = null;
  }
  if (row?.tutor_until && Date.parse(row.tutor_until) > Date.now())
    return { ok: true, plan: 'paid', note: `Tutor plan active until ${row.tutor_until.slice(0, 10)}.` };
  const site = ctx.env.config.siteUrl.replace(/\/+$/, '');
  if (!starting) return { ok: true, plan: 'trial', note: '' };
  if (sessionsSoFar < FREE_SESSIONS)
    return {
      ok: true,
      plan: 'trial',
      note: `Free trial: ${String(FREE_SESSIONS - sessionsSoFar - 1)} more tutor session(s) after this one. Plans: ${site}/#/plans`,
    };
  return {
    ok: false,
    plan: 'none',
    note: `The free tutor sessions of this account are used up. The tutor plan unlocks unlimited sessions: ${site}/#/plans — tell the learner this link, and that their profile and past sessions are kept.`,
  };
}

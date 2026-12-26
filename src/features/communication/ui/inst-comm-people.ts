/**
 * Who a person of the school may pick on the screens of "comm" (a new conversation, a member of the staff's office
 * hours), from what the server already lets them read: staff — the tenant's members (iam.list_members); a learner — the
 * staff of their classes (class.list_staff) and the people they already converse with; a guardian — the staff they
 * already converse with or who announced something to them (the server names no ward's teachers to a guardian yet).
 */
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { tenantMembers, type Member } from '../../../ui/screens/inst/kit.ts';

const STAFF_ROLES = ['owner', 'admin', 'teacher', 'staff'];

/** people the person may write to or book, by name (never themselves); `staffOnly`: members of the staff only */
export async function contacts(ctx: InstContext, staffOnly = false): Promise<readonly Member[]> {
  const tenantId = ctx.tenant.id;
  if (ctx.can('owner', 'admin', 'teacher', 'staff')) {
    const all = await tenantMembers(ctx);
    return all.filter(m => m.id !== ctx.person && (!staffOnly || m.roles.some(r => STAFF_ROLES.includes(r))));
  }
  const ids = new Set<string>();
  const convs = await ctx.ops.commListConversations({ tenantId, limit: 100 }).catch(() => ({ conversations: [] }));
  for (const c of convs.conversations) {
    const staffSide = c.watching || ['staff', 'adult', 'minor', 'guardian'].includes(c.rule.code);
    if (!staffOnly || staffSide) ids.add(c.watching ? c.with : c.with);
  }
  if (ctx.can('learner')) {
    const spaces = await ctx.ops.classListSpaces({ tenantId }).catch(() => ({ spaces: [] }));
    const staff = await Promise.all(
      spaces.spaces.map(s => ctx.ops.classListStaff({ tenantId, classId: s.id }).catch(() => ({ staff: [] }))),
    );
    for (const s of staff) for (const p of s.staff) ids.add(p.personId);
  } else {
    const anns = await ctx.ops.commListAnnouncements({ tenantId, received: true, limit: 100 }).catch(() => ({ announcements: [] }));
    for (const a of anns.announcements) ids.add(a.createdBy);
  }
  ids.delete(ctx.person);
  await ctx.people.load([...ids]);
  return [...ids]
    .map(id => ({ id, name: ctx.people.name(id), roles: [] as string[] }))
    .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));
}

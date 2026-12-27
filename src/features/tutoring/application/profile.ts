/**
 * The public profile of a member of the staff on the operation bus (plan S1-OFF, docs/adr/088): tutor.publish_profile
 * and tutor.get_public_profile, in the caller's unit of work (through a profile's link, as nobody). Asked for one's own
 * profile, tutor.get_public_profile also answers `own`: every part's level and value, the link and the revision.
 *
 *  · A part is shown only to the audience its person chose (../domain/profile.ts): off, the school (staff and learners),
 *    the families too, or anyone with the link. Everything starts off except the name and the role, which the school sees.
 *    The database keeps one row per part that is not off, so row-level security answers who reads it.
 *  · The role is the person's roles when they publish (with a title of their own); the classes they teach now are read
 *    when they publish, with the open term's name; office hours and contact are read live.
 *  · The tenant's switch `office` (docs/adr/016): off, both are refused with the reason switched_off, and a link shows
 *    nothing. Every publish is audited with its event (ids only).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import {
  PROFILE_AUDIENCES,
  PROFILE_PARTS,
  type OfficeHours,
  type OfficeRule,
  type ProfileAudience,
  type ProfileLevel,
  type ProfilePart,
  type ProfilePartRow,
  type ProfileValues,
  type StaffProfile,
} from '../../../contracts/office.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited, check } from '../../identity/application/access.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { anyPublic, audienceOf, defaultLevels, emptyValues, partRows, profileProblem, viewFor } from '../domain/profile.ts';

export interface ProfileDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

/** who asks through a link: nobody (as iam.find_sso does) */
const NOBODY = 'anonymous';
const STAFF_ROLES = ['owner', 'admin', 'staff', 'teacher'];
const iso = (t: number): string => new Date(t).toISOString();
const rule = (r: OfficeRule): NoemaError => new NoemaError('input.constraint', `refused: ${r}`, { params: { rule: r } });
const notFound = (): NoemaError => new NoemaError('state.not_found', 'no profile', { params: { entity: 'profile' } });
const invalid = (field: string, why: string): NoemaError => new NoemaError('input.invalid', why, { params: { field } });
const stale = (revision: number): NoemaError =>
  new NoemaError('state.stale_revision', `it is at revision ${String(revision)}`, { params: { revision } });

interface PublishInput {
  readonly tenantId: string;
  readonly levels?: Partial<Record<ProfilePart, ProfileLevel>>;
  readonly name?: string;
  readonly title?: string;
  readonly photo?: string;
  readonly subjects?: string[];
  readonly bio?: string;
  readonly email?: string;
  readonly phone?: string;
  readonly qualifications?: string[];
  readonly languages?: string[];
  readonly resetLink?: boolean;
  readonly revision?: number;
}

/** an empty text clears the value */
const orNull = (s: string | undefined, was: string | null): string | null => (s === undefined ? was : s.trim() ? s.trim() : null);
const cleanList = (xs: string[] | undefined, was: readonly string[]): readonly string[] =>
  xs === undefined ? was : [...new Set(xs.map(x => x.trim()).filter(Boolean))];

/** Office hours as a profile shows them: the days and times, the slot lengths and the kind of place. */
const hoursOnProfile = (h: OfficeHours | null): Record<string, unknown> | true =>
  h
    ? {
        timeZone: h.timeZone,
        windows: h.windows.map(w => ({ day: w.day, start: w.start, end: w.end, slotMinutes: w.slotMinutes, place: w.place.kind })),
      }
    : true;

export function handleProfileOperations(bus: OperationBus, d: ProfileDeps): void {
  const denied = (tx: TenancyTx, ctx: CallContext, tenantId: string, op: string, reason: string) =>
    tx.audit.append(
      { tenantId, action: op, target: null, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null },
      d.now(),
    );
  const gate = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, write = false): Promise<Result<readonly string[]>> => {
    const member = await check(tx, ctx.principal.id, 'tenant.read', { tenantId }, { now: d.now() }, 'tenant', ctx.correlationId);
    if (!member.ok) return member;
    if (!(await featureOn(tx, tenantId, 'office'))) {
      await denied(tx, ctx, tenantId, op, 'switched_off');
      return err(switchedOff(op));
    }
    if (write && !(await tx.classroom.writable(tenantId))) {
      await denied(tx, ctx, tenantId, op, 'erasing');
      return err(rule('erasing'));
    }
    return ok(member.value.membership?.roles ?? []);
  };
  /** the classes the person teaches now, and the open term's name (the school's root calendar), if one is */
  const classesNow = async (tx: TenancyTx, tenantId: string): Promise<ProfileValues['classes']> => {
    const [spaces, standings] = await Promise.all([tx.classroom.spaces(tenantId), tx.classroom.standings(tenantId)]);
    const list = spaces
      .filter(s => standings.get(s.id)?.teacher === true)
      .map(s => ({ classId: s.id, title: s.title }))
      .sort((a, b) => a.title.localeCompare(b.title));
    const root = (await tx.school.units(tenantId, { archived: false })).find(u => u.parentId === null);
    const cal = root ? await tx.school.calendar(tenantId, root.id) : null;
    const term = cal?.periods.find(p => p.kind === 'term' && p.status === 'open')?.name ?? null;
    return { term, list };
  };
  /** the view of rows for an audience, with office hours read live */
  const view = async (tx: TenancyTx, rows: readonly ProfilePartRow[], audience: ProfileAudience, hours?: OfficeHours | null) => {
    const v = viewFor(rows, audience);
    if (v['officeHours'] === true) {
      const first = rows[0];
      const h = hours !== undefined ? hours : first ? await tx.office.officeHours(first.tenantId, first.personId) : null;
      v['officeHours'] = hoursOnProfile(h);
    }
    return v;
  };

  bus.handle('tutor.publish_profile', async (input: PublishInput, ctx) => {
    const me = ctx.principal.id;
    const op = 'tutor.publish_profile';
    return d.transact(me, async tx => {
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      if (!g.value.some(r => STAFF_ROLES.includes(r))) {
        await denied(tx, ctx, input.tenantId, op, 'not_staff');
        return err(rule('not_staff'));
      }
      const was = await tx.office.profile(input.tenantId);
      if (was && input.revision === undefined) return err(invalid('revision', 'a change names the revision it was read at'));
      if (was && input.revision !== was.revision) return err(stale(was.revision));
      const roles = g.value.filter(r => STAFF_ROLES.includes(r));
      const own = await tx.tenancy.member(input.tenantId, me);
      const base = was?.values ?? emptyValues(own?.displayName ?? '', roles);
      const values: ProfileValues = {
        name: input.name !== undefined ? input.name.trim() : base.name,
        role: { roles, title: orNull(input.title, base.role.title) },
        photo: orNull(input.photo, base.photo),
        subjects: cleanList(input.subjects, base.subjects),
        bio: orNull(input.bio, base.bio),
        email: orNull(input.email, base.email),
        phone: orNull(input.phone, base.phone),
        qualifications: cleanList(input.qualifications, base.qualifications),
        languages: cleanList(input.languages, base.languages),
        classes: await classesNow(tx, input.tenantId),
      };
      const levels = { ...(was?.levels ?? defaultLevels()), ...(input.levels ?? {}) } as Record<ProfilePart, ProfileLevel>;
      const problem = profileProblem(levels, values);
      if (problem) {
        await denied(tx, ctx, input.tenantId, op, problem);
        return err(rule(problem));
      }
      const at = d.now();
      const token = anyPublic(levels)
        ? input.resetLink === true || !was?.token
          ? `pp_${[d.newId(), d.newId(), d.newId()]
              .join('')
              .replace(/[^A-Za-z0-9_-]/g, '')
              .padEnd(16, '0')
              .slice(0, 64)}`
          : was.token
        : null;
      const p: StaffProfile = {
        tenantId: input.tenantId,
        personId: me,
        levels,
        values,
        token,
        publishedAt: at,
        revision: (was?.revision ?? 0) + 1,
      };
      const rows = partRows(p);
      if (!(await tx.office.saveProfile(p, rows, was?.revision ?? 0))) {
        const now = await tx.office.profile(input.tenantId);
        return err(stale(now?.revision ?? 0));
      }
      await audited(tx, ctx, at, input.tenantId, op, me, token !== null ? ['public'] : []);
      const e: CloudEvent = {
        specversion: '1.0',
        id: d.newId(),
        source: '/noema/tutor',
        type: 'noema.tutor.ProfilePublished.v1',
        subject: me,
        time: iso(at),
        datacontenttype: 'application/json',
        tenantid: input.tenantId,
        ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
        data: { tenantId: input.tenantId, personId: me, parts: rows.map(r => r.part), public: token !== null },
      };
      await tx.outbox.append([e]);
      const hours = await tx.office.officeHours(input.tenantId, me);
      const preview: Record<string, unknown> = {};
      for (const a of PROFILE_AUDIENCES) preview[a] = await view(tx, rows, a, hours);
      return ok({
        data: {
          tenantId: input.tenantId,
          personId: me,
          levels: Object.fromEntries(PROFILE_PARTS.map(x => [x, levels[x]])),
          values,
          ...(token !== null ? { link: token } : {}),
          preview,
          publishedAt: iso(at),
          revision: p.revision,
        },
        events: [e.id],
      });
    });
  });

  bus.handle(
    'tutor.get_public_profile',
    async (input: { tenantId?: string; personId?: string; token?: string; as?: ProfileAudience }, ctx) => {
      if (input.token !== undefined) {
        const token = input.token;
        const p = await d.transact(NOBODY, tx => tx.office.publicProfile(token));
        if (!p) return err(notFound());
        const v = viewFor(p.parts, 'public');
        if (v['officeHours'] === true) v['officeHours'] = hoursOnProfile(p.officeHours);
        return ok({ data: { personId: p.personId, audience: 'public', profile: v } });
      }
      const { tenantId, personId } = input;
      if (tenantId === undefined || personId === undefined)
        return err(invalid('personId', 'name the school and the person, or give the link'));
      const me = ctx.principal.id;
      return d.transact(me, async tx => {
        const g = await gate(tx, ctx, 'tutor.get_public_profile', tenantId);
        if (!g.ok) return g;
        if (input.as !== undefined && personId !== me) return err(invalid('as', 'a preview is of your own profile'));
        const audience = input.as ?? (personId === me ? 'school' : audienceOf(g.value));
        if (!audience) return err(notFound());
        const rows = await tx.office.profileParts(tenantId, personId);
        const profile = await view(tx, rows, audience);
        if (!Object.keys(profile).length) return err(notFound());
        // one's own: also every part's level and value, the link and the revision a change names (the profile's screen, UI-4)
        const mine = personId === me ? await tx.office.profile(tenantId) : null;
        const own = mine
          ? {
              levels: Object.fromEntries(PROFILE_PARTS.map(x => [x, mine.levels[x]])),
              values: mine.values,
              ...(mine.token !== null ? { link: mine.token } : {}),
              revision: mine.revision,
            }
          : undefined;
        return ok({ data: { tenantId, personId, audience, profile, ...(own ? { own } : {}) } });
      });
    },
  );
}

-- noema-api: invitations and enrolments (plan E1-INV, docs/adr/018). The API's role (noema_app) owns no table, so
-- row-level security applies (policies generated into 090_policies.sql). Accepting runs only through
-- inst.accept_invitation (security definer): the person accepting is not a member yet. Idempotent: safe to run again.
-- Needs 002 to 005.

create table if not exists inst.invitations (
  id         text primary key,
  tenant_id  text not null references inst.tenants (id) on delete cascade,
  code       text not null unique check (code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$'),
  role       text not null check (role in ('teacher', 'staff', 'learner', 'guardian')),
  class_id   text,
  max_uses   integer not null check (max_uses between 1 and 500),
  uses       integer not null default 0 check (uses >= 0 and uses <= max_uses),
  expires_at bigint,
  status     text not null default 'active' check (status in ('active', 'revoked')),
  created_by text not null,
  created_at bigint not null,
  revoked_by text,
  revoked_at bigint,
  check ((status = 'revoked') = (revoked_at is not null))
);
create index if not exists invitations_tenant on inst.invitations (tenant_id, created_at);

create table if not exists inst.enrolments (
  id            text primary key,
  tenant_id     text not null references inst.tenants (id) on delete cascade,
  person_id     text not null,
  invitation_id text not null references inst.invitations (id) on delete cascade,
  role          text not null,
  class_id      text,
  from_ms       bigint not null,
  until_ms      bigint,
  -- one enrolment per invitation and person: the same invitation accepted twice enrols once
  unique (invitation_id, person_id)
);
create index if not exists enrolments_person on inst.enrolments (tenant_id, person_id);

-- what a code shows before it is accepted: the tenant's name and kind, the role and whether it can still be used
-- (null: no such code). Anyone signed in may ask; nothing else of the tenant is shown
create or replace function inst.invitation_preview(p_code text, p_now bigint) returns jsonb
  language sql stable security definer set search_path = inst, pg_temp as $$
  select case when inst.current_person() is null then null else (
    select jsonb_build_object(
      'tenantId', t.id, 'tenantName', t.name, 'tenantKind', t.kind, 'role', i.role, 'classId', i.class_id,
      'state', case when i.status = 'revoked' then 'revoked'
                    when i.expires_at is not null and i.expires_at <= p_now then 'expired'
                    when i.uses >= i.max_uses then 'used_up' else 'active' end,
      'expiresAt', i.expires_at)
      from inst.invitations i join inst.tenants t on t.id = i.tenant_id where i.code = p_code) end
$$;
revoke all on function inst.invitation_preview(text, bigint) from public;

-- accept an invitation as the person named for the transaction: the membership (when they have none, or theirs
-- ended) and the enrolment, in one go; the same person again gets the same enrolment and uses nothing more.
-- Answers {status, ...}: enrolled | already | not_found | revoked | expired | used_up | suspended | full | no_dpa
create or replace function inst.accept_invitation(p_code text, p_enrolment text, p_at bigint) returns jsonb
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare
  v_person text := inst.current_person();
  i        inst.invitations;
  t        inst.tenants;
  m        inst.memberships;
  e        inst.enrolments;
  v_joined boolean := false;
begin
  if v_person is null then return jsonb_build_object('status', 'not_found'); end if;
  select * into i from inst.invitations where code = p_code for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  select * into e from inst.enrolments where invitation_id = i.id and person_id = v_person;
  if found then
    return jsonb_build_object('status', 'already', 'tenantId', i.tenant_id, 'invitationId', i.id, 'enrolmentId', e.id,
                              'role', e.role, 'joined', false, 'invitedBy', i.created_by);
  end if;
  if i.status = 'revoked' then return jsonb_build_object('status', 'revoked'); end if;
  if i.expires_at is not null and i.expires_at <= p_at then return jsonb_build_object('status', 'expired'); end if;
  if i.uses >= i.max_uses then return jsonb_build_object('status', 'used_up'); end if;
  select * into t from inst.tenants where id = i.tenant_id;
  if t.status <> 'active' or not t.enabled then return jsonb_build_object('status', 'suspended'); end if;
  -- no learner is admitted before the tenant's owner signed the DPA in force (GDPR art. 28; docs/adr/023)
  if i.role = 'learner' and not exists (select 1 from inst.dpa_signatures d
                                         where d.tenant_id = t.id and d.text_version = inst.dpa_version()) then
    return jsonb_build_object('status', 'no_dpa');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('inst.memberships:' || t.id, 0));
  -- nobody joins while their erasure runs: erase_step takes the same lock for its enrolment and identity steps
  if exists (select 1 from inst.erasure_requests x where x.tenant_id = t.id and x.subject_id = v_person
               and x.status in ('requested', 'running')) then
    return jsonb_build_object('status', 'suspended');
  end if;
  select * into m from inst.memberships where tenant_id = t.id and person_id = v_person for update;
  if found and m.status = 'suspended' then return jsonb_build_object('status', 'suspended'); end if;
  if not found or m.status = 'ended' then
    -- an ended membership holds no place either: both take one only if the tenant has room
    if (select count(*) from inst.memberships where tenant_id = t.id and status <> 'ended') >= t.max_members then
      return jsonb_build_object('status', 'full');
    end if;
    if not found then
      insert into inst.memberships (tenant_id, person_id, roles, status) values (t.id, v_person, array[i.role], 'active');
    else
      update inst.memberships set roles = array[i.role], status = 'active', updated_at = now()
       where tenant_id = t.id and person_id = v_person;
    end if;
    v_joined := true;
  elsif m.status <> 'active' or not (i.role = any (m.roles)) then
    -- an invited membership becomes active by accepting; the role is added when missing
    update inst.memberships
       set roles = case when i.role = any (m.roles) then m.roles else m.roles || i.role end, status = 'active',
           updated_at = now()
     where tenant_id = t.id and person_id = v_person;
  end if;
  update inst.invitations set uses = uses + 1 where id = i.id;
  insert into inst.enrolments (id, tenant_id, person_id, invitation_id, role, class_id, from_ms)
    values (p_enrolment, t.id, v_person, i.id, i.role, i.class_id, p_at) returning * into e;
  return jsonb_build_object('status', 'enrolled', 'tenantId', t.id, 'invitationId', i.id, 'enrolmentId', e.id,
                            'role', e.role, 'joined', v_joined, 'invitedBy', i.created_by);
end $$;
revoke all on function inst.accept_invitation(text, text, bigint) from public;

alter table inst.invitations enable row level security;
alter table inst.enrolments enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    -- the use count starts at 0 and only acceptance moves it; a revocation changes only its own columns
    execute 'revoke insert, update on inst.invitations from noema_app';
    execute 'grant select on inst.invitations to noema_app';
    execute 'grant insert (id, tenant_id, code, role, class_id, max_uses, expires_at, status, created_by, created_at) on inst.invitations to noema_app';
    execute 'grant update (status, revoked_by, revoked_at) on inst.invitations to noema_app';
    execute 'grant select on inst.enrolments to noema_app';
    execute 'grant execute on function inst.invitation_preview(text, bigint), inst.accept_invitation(text, text, bigint) to noema_app';
  end if;
end $$;

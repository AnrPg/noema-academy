-- noema-api: a tutor's progress reports to a client and reminders of lessons (plan T1-TUT, docs/adr/044). A report is
-- previewed first (a draft: its figures worked out by the API) and then sent, once: a sent report is never changed, and
-- the client's learner, a paying guardian and the tenant's managers read it only once sent (drafts are the tutor's
-- alone). The worker reminds the learner, a paying guardian and the tutor of a lesson a day ahead, once per booking
-- (notification kind tutor.reminder, 010_notify.sql; the booking's reminded_at, 019_tutoring.sql). Who reads and writes comes from the generated policies (090_policies.sql).
-- Runs after 020_payments.sql and before 090_policies.sql. Idempotent: safe to run again. Needs 002 to 020.

create table if not exists inst.tutor_reports (
  id           text primary key check (id ~ '^rp_[A-Za-z0-9_-]{6,64}$'),
  tenant_id    text not null,
  tutor_id     text not null,
  client_id    text not null,
  -- the client's learner, copied by the trigger (who may read it)
  learner_id   text not null default '',
  period_from  bigint not null,
  period_to    bigint not null,
  -- the figures as previewed (lessons, minutes, cancellings, balances): the API's, never changed
  figures      jsonb not null check (jsonb_typeof(figures) = 'object'),
  message      text not null default '' check (char_length(message) <= 4000),
  status       text not null default 'draft' check (status in ('draft', 'sent')),
  recipients   text[] not null default '{}',
  created_at   bigint not null,
  sent_at      bigint,
  check (period_to > period_from),
  check ((status = 'sent') = (sent_at is not null)),
  foreign key (tenant_id, client_id) references inst.tutor_clients (tenant_id, id) on delete cascade
);
create index if not exists tutor_reports_client on inst.tutor_reports (client_id, created_at);

-- a report is of the client's own tutor, made a draft; afterwards only sent, once, and nothing else changes
create or replace function inst.tutor_report_check() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from inst.tutor_clients c where c.id = new.client_id and c.tenant_id = new.tenant_id
                     and c.tutor_id = new.tutor_id) then
      raise exception 'a report is of the client''s own tutor' using errcode = '42501';
    end if;
    if new.status <> 'draft' or new.sent_at is not null or cardinality(new.recipients) > 0 then
      raise exception 'a report is made a draft' using errcode = '23514';
    end if;
    new.learner_id := (select c.learner_id from inst.tutor_clients c where c.id = new.client_id);
    return new;
  end if;
  if old.status <> 'draft' or new.status <> 'sent' or new.figures <> old.figures or new.message <> old.message
     or new.period_from <> old.period_from or new.period_to <> old.period_to or new.client_id <> old.client_id
     or new.tutor_id <> old.tutor_id or new.learner_id <> old.learner_id or new.created_at <> old.created_at then
    raise exception 'a report is sent once, as it was previewed' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function inst.tutor_report_check() from public;
drop trigger if exists tutor_report_check on inst.tutor_reports;
create trigger tutor_report_check before insert or update on inst.tutor_reports
  for each row execute function inst.tutor_report_check();

-- the worker: remind of the confirmed lessons that start within `p_ahead` ms of `p_now`, once per booking, a batch at a
-- time; the learner, a paying guardian and the tutor are told (tutor.reminder), the tutor as the teller. Returns how
-- many bookings it reminded of.
create or replace function inst.tutor_remind(p_now bigint, p_ahead bigint, p_limit integer) returns integer
language plpgsql security definer set search_path = pg_catalog, inst as $$
declare b record; n integer := 0; who text;
begin
  if inst.current_person() is not null then
    raise exception 'the worker''s function, not a person''s' using errcode = '42501';
  end if;
  for b in select k.id, k.tenant_id, k.tutor_id, k.client_id, k.learner_id, c.guardian_id, c.payer
             from inst.tutor_bookings k join inst.tutor_clients c on c.id = k.client_id
            where k.status = 'confirmed' and k.reminded_at is null and k.starts_at > p_now and k.starts_at <= p_now + p_ahead
            order by k.starts_at limit greatest(1, p_limit)
              for update of k skip locked loop
    foreach who in array array_remove(array[b.learner_id, case when b.payer = 'guardian' then b.guardian_id end, b.tutor_id], null) loop
      insert into inst.notifications (id, person_id, tenant_id, kind, params, source, created_by, created_at)
      values ('nt_rm_' || md5(b.id || ':' || who), who, b.tenant_id, 'tutor.reminder',
              jsonb_build_object('bookingId', b.id, 'clientId', b.client_id), b.id, b.tutor_id, p_now);
    end loop;
    update inst.tutor_bookings set reminded_at = p_now where id = b.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function inst.tutor_remind(bigint, bigint, integer) from public;

alter table inst.tutor_reports enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert on inst.tutor_reports to noema_app';
    execute 'revoke update, delete on inst.tutor_reports from noema_app';
    execute 'grant update (status, sent_at, recipients) on inst.tutor_reports to noema_app';
    -- a newer preview of the same period replaces the tutor's own draft (the policy keeps it to drafts)
    execute 'grant delete on inst.tutor_reports to noema_app';
    execute 'grant execute on function inst.tutor_remind(bigint, bigint, integer) to noema_app';
  end if;
end $$;

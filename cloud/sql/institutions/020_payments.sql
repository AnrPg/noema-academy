-- noema-api: a tutor's ledger with each client and lesson packages (plan T1-TUT, docs/adr/043; TD-15). The ledger is
-- append-only: charges (a lesson, a late cancelling, a package, other), payments received and refunds given; nothing is
-- changed or deleted (no update or delete grant, no policy). Money is an integer of the currency's minor units. The
-- triggers keep every entry to the client's own tutor, a booking's charge to that client's booking (once), a covered
-- lesson to a package with a lesson left, and a refund to a payment of the client, never more than was paid. Who reads
-- and writes comes from the generated policies (090_policies.sql). Runs after 019_tutoring.sql and before
-- 090_policies.sql. Idempotent: safe to run again. Needs 002 to 019.

create table if not exists inst.tutor_packages (
  id          text primary key check (id ~ '^pk_[A-Za-z0-9_-]{6,64}$'),
  tenant_id   text not null,
  tutor_id    text not null,
  client_id   text not null,
  -- the client's learner, copied by the trigger (who may read it)
  learner_id  text not null default '',
  lessons     integer not null check (lessons between 1 and 200),
  amount      bigint not null check (amount between 0 and 100000000),
  currency    text not null check (currency ~ '^[A-Z]{3}$'),
  bought_at   bigint not null,
  expires_at  bigint,
  check (expires_at is null or expires_at > bought_at),
  unique (tenant_id, id),
  foreign key (tenant_id, client_id) references inst.tutor_clients (tenant_id, id) on delete cascade
);
create index if not exists tutor_packages_client on inst.tutor_packages (client_id, bought_at);

create table if not exists inst.tutor_ledger (
  id            text primary key check (id ~ '^le_[A-Za-z0-9_-]{6,64}$'),
  tenant_id     text not null,
  tutor_id      text not null,
  client_id     text not null,
  -- the client's learner, copied by the trigger (who may read it)
  learner_id    text not null default '',
  kind          text not null check (kind in ('charge', 'payment', 'refund')),
  category      text not null,
  amount        bigint not null check (amount between 0 and 100000000),
  currency      text not null check (currency ~ '^[A-Z]{3}$'),
  booking_id    text,
  package_id    text,
  payment_id    text,
  provider      text not null default 'manual' check (char_length(provider) between 1 and 40),
  provider_ref  text check (provider_ref is null or char_length(provider_ref) <= 200),
  description   text not null default '' check (char_length(description) <= 500),
  recorded_by   text not null,
  recorded_at   bigint not null,
  check ((kind = 'charge' and category in ('lesson', 'late_cancel', 'package', 'other'))
      or (kind in ('payment', 'refund') and category in ('cash', 'bank_transfer', 'card', 'online', 'other'))),
  check ((kind = 'refund') = (payment_id is not null)),
  check (kind <> 'charge' or category not in ('lesson', 'late_cancel') or booking_id is not null),
  check (kind <> 'charge' or category <> 'package' or package_id is not null),
  check (amount > 0 or (kind = 'charge' and category = 'lesson' and package_id is not null)),
  foreign key (tenant_id, client_id) references inst.tutor_clients (tenant_id, id) on delete cascade
);
create index if not exists tutor_ledger_client on inst.tutor_ledger (client_id, recorded_at);
-- a booking is charged once; a package once
create unique index if not exists tutor_ledger_booking_once on inst.tutor_ledger (booking_id)
  where kind = 'charge' and category in ('lesson', 'late_cancel');
create unique index if not exists tutor_ledger_package_once on inst.tutor_ledger (package_id)
  where kind = 'charge' and category = 'package';

-- a package is of the client's own tutor
create or replace function inst.tutor_package_check() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if not exists (select 1 from inst.tutor_clients c where c.id = new.client_id and c.tenant_id = new.tenant_id
                   and c.tutor_id = new.tutor_id) then
    raise exception 'a package is of the client''s own tutor' using errcode = '42501';
  end if;
  new.learner_id := (select c.learner_id from inst.tutor_clients c where c.id = new.client_id);
  return new;
end $$;
revoke all on function inst.tutor_package_check() from public;
drop trigger if exists tutor_package_check on inst.tutor_packages;
create trigger tutor_package_check before insert on inst.tutor_packages for each row execute function inst.tutor_package_check();

-- every entry is of the client's own tutor, and what it names is that client's
create or replace function inst.tutor_ledger_check() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
declare b inst.tutor_bookings; p inst.tutor_packages; pay inst.tutor_ledger; given bigint; used integer;
begin
  if not exists (select 1 from inst.tutor_clients c where c.id = new.client_id and c.tenant_id = new.tenant_id
                   and c.tutor_id = new.tutor_id) then
    raise exception 'an entry is of the client''s own tutor' using errcode = '42501';
  end if;
  new.learner_id := (select c.learner_id from inst.tutor_clients c where c.id = new.client_id);
  if new.booking_id is not null then
    select * into b from inst.tutor_bookings where id = new.booking_id;
    if b.id is null or b.client_id <> new.client_id then
      raise exception 'the booking is the client''s' using errcode = '23514';
    end if;
    if new.category = 'late_cancel' and not (b.status = 'cancelled' and b.late) then
      raise exception 'a late cancelling is charged only for a booking cancelled late' using errcode = '23514';
    end if;
    if new.category = 'lesson' and b.status <> 'confirmed' then
      raise exception 'a lesson is charged only for a confirmed booking' using errcode = '23514';
    end if;
  end if;
  if new.package_id is not null then
    select * into p from inst.tutor_packages where id = new.package_id;
    if p.id is null or p.client_id <> new.client_id then
      raise exception 'the package is the client''s' using errcode = '23514';
    end if;
    if new.kind = 'charge' and new.category = 'lesson' then
      perform pg_advisory_xact_lock(hashtextextended('inst.tutor_package:' || p.id, 0));
      select count(*) into used from inst.tutor_ledger
       where package_id = p.id and kind = 'charge' and category = 'lesson';
      if used >= p.lessons or (p.expires_at is not null and new.recorded_at >= p.expires_at) or new.amount <> 0 then
        raise exception 'the package has no lesson left' using errcode = '23514';
      end if;
    end if;
  end if;
  if new.kind = 'refund' then
    select * into pay from inst.tutor_ledger where id = new.payment_id;
    if pay.id is null or pay.kind <> 'payment' or pay.client_id <> new.client_id or pay.currency <> new.currency then
      raise exception 'a refund gives back a payment of the client, in its currency' using errcode = '23514';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('inst.tutor_refund:' || pay.id, 0));
    select coalesce(sum(amount), 0) into given from inst.tutor_ledger where payment_id = pay.id and kind = 'refund';
    if given + new.amount > pay.amount then
      raise exception 'a refund is never more than was paid' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
revoke all on function inst.tutor_ledger_check() from public;
drop trigger if exists tutor_ledger_check on inst.tutor_ledger;
create trigger tutor_ledger_check before insert on inst.tutor_ledger for each row execute function inst.tutor_ledger_check();

alter table inst.tutor_packages enable row level security;
alter table inst.tutor_ledger enable row level security;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant select, insert on inst.tutor_packages, inst.tutor_ledger to noema_app';
    execute 'revoke update, delete on inst.tutor_packages, inst.tutor_ledger from noema_app';
  end if;
end $$;

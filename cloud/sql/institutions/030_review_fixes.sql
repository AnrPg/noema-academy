-- noema-api: fixes of the phase-2 review that need the database (round 1, the server's leftovers). Runs after
-- 029_features.sql and before 090_policies.sql. Idempotent: safe to run again. Needs 009.

-- S2-18: a daily total of the shared events is replaced only by a total stamped no earlier than the row's. The device's
-- outbox may deliver out of order; ShareStore.receive keeps an older total out by its own `where`, and this trigger
-- refuses the same from any other update the API's role could make (it holds update (data, hlc, received_at)).
create or replace function inst.shared_event_forward() returns trigger
language plpgsql set search_path = pg_catalog, inst as $$
begin
  if new.hlc < old.hlc then
    raise exception 'a shared daily total is replaced only by a newer one' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function inst.shared_event_forward() from public;
drop trigger if exists shared_events_forward on inst.shared_events;
create trigger shared_events_forward before update of hlc on inst.shared_events
  for each row execute function inst.shared_event_forward();

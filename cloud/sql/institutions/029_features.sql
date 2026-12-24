-- noema-api: indexes the features' reads need (phase 2 review, S2-15). Runs after the files numbered before it and
-- before 090_policies.sql. Idempotent: safe to run again. Needs 007 and 009.

-- a class's current members: ClassroomStore.members, the pending-work board's roster, every inst.person_in_class call
create index if not exists enrolments_class_current on inst.enrolments (class_id) where until_ms is null;

-- a contract's shared events in the log's order (ShareStore.events pages by contract, stamp, event id; the primary key
-- (contract_id, event_id) cannot serve that order)
create index if not exists shared_events_contract_order on inst.shared_events (contract_id, hlc, event_id);

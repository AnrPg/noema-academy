-- noema-api: the fixes of the phase-2 review (round 1, slice S1) that need the database: the members' own display names
-- and the people directory (iam.list_members, iam.get_people), the guards of memberships, the worker's leases, the audit
-- log's actor kind, outsiders' refusals kept apart from a tenant's log, the audit anchors, the erasure gaps and the
-- worker-only functions behind their own role. Runs after 027_pedagogy.sql and before 090_policies.sql. Idempotent:
-- safe to run again.

-- ── the worker's periodic tasks (S1-19): one replica runs a task per period; the period's end outlives a rollout ──────
create table if not exists inst.worker_leases (
  task   text primary key check (task ~ '^[a-z][a-z0-9_.]{2,80}$'),
  holder text not null check (char_length(holder) between 1 and 200),
  until  timestamptz not null
);

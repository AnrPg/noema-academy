# ADR 023 · Retention, erasure and the audit log

* **Status:** accepted (2026-12-22); built in phase 2 of docs/plan/INSTITUTIONS_PLAN.md, the decision is fixed now so that phase 1 does not close it off.
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md §12.3

## Context

Schools must keep grades for years; learners may ask for erasure; every sensitive action must be traceable.

## Decision

- Each category of data has a retention policy as a tenant setting (`retention.*`).
- Erasure under GDPR is a saga across every context with a catalogue of dependencies, and it produces a receipt.
- The audit log is append-only with a hash chain per tenant, so any tampering shows.

## Consequences

- On the device the learner's log already never deletes: an undo is an event (log.restored, subject.reset).

## Implementation of the audit log (X1-AUD, phase 2)

- `inst.audit_log` (`cloud/sql/institutions/004_audit.sql`): one chain per tenant, numbered without gaps. The API's role
  only reads it (a tenant's managers, `audit.read`) and appends through `inst.audit_append`, which names the person
  asking as the actor, takes a per-tenant lock and hashes the canonical form of `canonicalEntry()` in
  `src/contracts/audit.ts` (built the same by `inst.audit_canonical`: each field as its UTF-8 byte length, a colon and the
  text, a missing one as `-`, the reasons as their count and each reason so, then SHA-256; no two entries give the same
  text). Nobody updates or deletes an entry.
- What is written: every successful change of the tenancy and authorisation operations, and every refusal of
  authorize(): an outsider's refused attempt too, so attempts show (nothing for a tenant that does not exist). Entries
  hold ids and reason codes, never names or free text, and commit with the change they record.
- `audit.search` pages through a tenant's log; `audit.verify_chain` checks it end to end in pages and names the first
  entry where it breaks (`hash`, `link`, `gap`, `tenant`). Someone who rewrites the whole chain from the start can make it
  hold again: its head then differs from a head read earlier, so heads kept outside the database (a later task) close that.
- Gates: `tests/audit_chain.js` (every field of every entry changed in turn, an entry removed, swapped, forged and re-hashed)
  and `tests/rls_isolation.py` (the SQL hashing recomputed in Python, tampering by the database's owner found).

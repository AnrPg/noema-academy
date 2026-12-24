-- noema-api: the words an institution renamed for itself ("Edit Ontology terms"), kept with its settings (plan O1-ORG,
-- docs/adr/049). One more column of inst.org_settings (026_org.sql): a JSON list of overrides { term, locale, word } — a
-- word of the app (class, learner, teacher, unit, period, assignment, client, lesson, each singular and plural) and the
-- word the tenant uses instead in one of the app's languages, at most one per term and language (the API checks each
-- entry: src/features/org/domain/settings.ts). An empty list: the words of the tenant's kind. No person's data. The rows'
-- rules stay those of the settings (090_policies.sql): every member reads, its owner and admins save.
-- Runs after 026 and before 090_policies.sql. Idempotent: safe to run again. Needs 026.

alter table inst.org_settings
  add column if not exists terms jsonb not null default '[]'::jsonb
    check (jsonb_typeof(terms) = 'array' and jsonb_array_length(terms) <= 200);

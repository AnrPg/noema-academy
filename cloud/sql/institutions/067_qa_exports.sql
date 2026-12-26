-- noema-api: quality-assurance packs (plan U1-QA, docs/adr/106). A pack is worked out by the worker from what the school
-- already keeps (programmes, registrations, results, attendance, evaluations, transcripts) and kept as S1-REP's export
-- receipt (inst.report_exports, 058: kind `qa_pack`, the manifest's sha-256, never the content). No new table: this file
-- only widens the checks other files keep — the export kind and the tenant's switch `qa_exports`. Runs after 058 and
-- before 090_policies.sql. Idempotent: safe to run again. Needs 002 to 064.

do $$
declare
  v text[];
begin
  -- the tenant's feature switches (docs/adr/016): `qa_exports`
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.feature_switches', 'feature_switches_feature_check')
    || array['qa_exports']) x);
  execute 'alter table inst.feature_switches drop constraint if exists feature_switches_feature_check';
  execute format('alter table inst.feature_switches add constraint feature_switches_feature_check check (feature = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
  -- S1-REP's export receipts (058): the kind `qa_pack`, added to what the check holds
  v := (select array_agg(distinct x order by x) from unnest(inst.check_values('inst.report_exports', 'report_exports_kind_check')
    || array['report_csv', 'report_sheet', 'oneroster_results', 'xapi', 'qa_pack']) x);
  execute 'alter table inst.report_exports drop constraint if exists report_exports_kind_check';
  execute format('alter table inst.report_exports add constraint report_exports_kind_check check (kind = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(x), ', ') from unnest(v) as x));
end $$;

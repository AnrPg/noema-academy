-- noema-api: the worker's queue of the credentials sweep (CRED_SWEEP_SUBSCRIBER, src/features/credentials/application/vc/
-- sweep.ts). The worker subscribes to it, but no file created it, and pgmq.create needs the owner: once the outbox
-- dispatched again (071_json_params.sql), every pass of the worker stopped at "permission denied for schema pgmq".
-- Created here, as 006, 011 and 060 create theirs. Runs after 071 and before 090_policies.sql. Idempotent. Needs 001.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pgmq') then
    perform pgmq.create('cred_sweep');
  end if;
end $$;

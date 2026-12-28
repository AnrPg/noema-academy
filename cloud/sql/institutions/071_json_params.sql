-- noema-api: repair of the JSON values the adapters stored twice encoded (the CNPGHighRollbackRate alerts of 2026-12-28).
-- The `postgres` driver (prepare: false) encodes a parameter that PostgreSQL types as jsonb with JSON.stringify once more,
-- so a value the adapter had already made JSON text (`$5`, or `$5::jsonb`) was kept as one JSON string instead of the
-- object. The outbox's events were such strings: the dispatcher could not read their type, its transaction rolled back
-- every second, and no event was ever dispatched. The adapters now cast through text (`($5::text)::jsonb`, as the other
-- writers already did); this file turns the strings already stored back into what they encode.
-- Runs after 070 and before 090_policies.sql. Idempotent: a value that is not a string holding JSON is left as it is.
-- Needs 001 and 047.

-- the value a jsonb string encodes, or the value itself when it is not a string or its text is not JSON
create or replace function inst.json_unwrap(v jsonb) returns jsonb
  language plpgsql immutable as $$
begin
  if v is null or jsonb_typeof(v) <> 'string' then return v; end if;
  begin
    return (v #>> '{}')::jsonb;
  exception when invalid_text_representation then
    return v;
  end;
end $$;

-- the outbox: every event is an object (a CloudEvent)
update inst.outbox set event = inst.json_unwrap(event)
  where jsonb_typeof(event) = 'string' and jsonb_typeof(inst.json_unwrap(event)) = 'object';

-- the jobs: input, checkpoint, result and error as their handlers wrote them
update inst.jobs set input = inst.json_unwrap(input),
                     checkpoint = inst.json_unwrap(checkpoint),
                     result = inst.json_unwrap(result),
                     error = inst.json_unwrap(error)
  where jsonb_typeof(input) = 'string' or jsonb_typeof(checkpoint) = 'string' or jsonb_typeof(result) = 'string'
     or jsonb_typeof(error) = 'string';

drop function inst.json_unwrap(jsonb);

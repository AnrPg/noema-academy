-- Phase-4 review S3-19: a tenant's logo uploaded as a picture (platform.upload_logo, docs/adr/076 addendum). The API signs
-- a resumable upload straight to the file store, as for a submission's parts (014); the logo is the ref
-- vault:branding/<tenant>/<id>.<ext> and platform.get_branding signs a link to show it. No table: the ref is the branding's.

-- the private bucket of the logos, at most 512 KB a picture, PNG, JPEG or WebP (Supabase Storage; a database without it
-- has no bucket here)
do $$ begin
  if to_regclass('storage.buckets') is not null then
    execute $q$insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
                values ('branding', 'branding', false, 512000, array['image/png', 'image/jpeg', 'image/webp'])
                on conflict (id) do update set public = false, file_size_limit = 512000,
                  allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp']$q$;
  end if;
end $$;

-- ── a logo's file goes once nothing shows it (phase-4 review S1-R2-10) ────────────────────────────────────────────────
-- An upload (platform.upload_logo) puts its file on inst.file_garbage (014) for a day after the upload's link ends: the
-- worker removes it then, unless the tenant's branding shows it (inst.take_file_garbage strikes a shown logo off the
-- list). A logo the branding stops showing (changed, cleared, or the tenant removed: the row's cascade) is put on the
-- list at once. A tenant has at most 20 uploads waiting (SCHOOL_LIMITS.logoUploadsPerDay): more are refused (false).
create or replace function inst.logo_uploaded(p_tenant text, p_path text, p_until bigint) returns boolean
  language plpgsql volatile security definer set search_path = inst, pg_temp as $$
declare
  v_prefix text := p_tenant || '/';
begin
  if inst.current_person() is null or not inst.person_holds(p_tenant, array['owner', 'admin']) then return false; end if;
  if left(p_path, length(v_prefix)) <> v_prefix or p_path !~ '^[A-Za-z0-9_-]+/[A-Za-z0-9_-]+\.(png|jpg|webp)$' then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('logo_uploads:' || p_tenant, 0));
  if (select count(*) from inst.file_garbage g
       where g.bucket = 'branding' and left(g.path, length(v_prefix)) = v_prefix
         and g.at > (extract(epoch from clock_timestamp()) * 1000)::bigint) >= 20 then
    return false;
  end if;
  insert into inst.file_garbage (bucket, path, at) values ('branding', p_path, p_until + 86400000);
  return true;
end $$;
revoke all on function inst.logo_uploaded(text, text, bigint) from public;

create or replace function inst.branding_logo_gone() returns trigger
  language plpgsql security definer set search_path = inst, pg_temp as $$
begin
  if old.logo like 'vault:branding/%' and (tg_op = 'DELETE' or new.logo is distinct from old.logo) then
    insert into inst.file_garbage (bucket, path, at)
    values ('branding', substr(old.logo, length('vault:branding/') + 1), (extract(epoch from clock_timestamp()) * 1000)::bigint);
  end if;
  return null;
end $$;
revoke all on function inst.branding_logo_gone() from public;
drop trigger if exists branding_logo_gone on inst.branding;
create trigger branding_logo_gone after update or delete on inst.branding for each row execute function inst.branding_logo_gone();

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'noema_app') then
    execute 'grant execute on function inst.logo_uploaded(text, text, bigint) to noema_app';
  end if;
end $$;

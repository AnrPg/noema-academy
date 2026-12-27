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

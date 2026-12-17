-- v25: profile pictures and a short "about me" line.
--
--   profiles.avatar_path  where the photo lives in Storage: "<user id>/<random>.jpg"
--   profiles.about        one short line, e.g. "6th grade boys leader"
--   storage bucket "avatars"
--
-- Photos are shrunk on the phone to 256 x 256 before upload (about 20-40 KB).
-- The bucket refuses anything over 512 KB or that isn't a JPEG/WebP, so a
-- full-size camera photo can't slip in even if the shrinking is skipped.
--
-- Each person may only upload, replace or delete photos in their own folder,
-- and only while approved. The bucket is "public" so photos load fast in
-- chat; file names are random, so nobody can guess one.
--
-- Needs v22. Safe to re-run.

alter table profiles add column if not exists avatar_path text;
alter table profiles add column if not exists about text;

alter table profiles drop constraint if exists profiles_about_len;
alter table profiles add constraint profiles_about_len check (about is null or char_length(about) <= 120);

-- Photo paths must be "<their own id>/<name>.jpg|webp": nobody can point
-- their profile at a web address or at someone else's photo.
alter table profiles drop constraint if exists profiles_avatar_path_shape;
alter table profiles add constraint profiles_avatar_path_shape check (
  avatar_path is null or avatar_path ~ ('^' || id::text || '/[A-Za-z0-9_-]{1,64}\.(jpg|webp)$')
);

-- People may now change their name, photo and about line (still never their
-- role or status).
grant update (full_name, avatar_path, about) on profiles to authenticated;

-- ------------------------------------------------------------------ storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 524288, array['image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists avatars_insert_own on storage.objects;
create policy avatars_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and public.is_approved() and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists avatars_update_own on storage.objects;
create policy avatars_update_own on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and public.is_approved() and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and public.is_approved() and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists avatars_delete_own on storage.objects;
create policy avatars_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

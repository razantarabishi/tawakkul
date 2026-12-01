-- Run once in Supabase SQL Editor AFTER customer_auth_setup.sql and
-- customer_profile_edit.sql. No existing tables or buckets are recreated.
-- Creates a PRIVATE avatar bucket. profiles.avatar_url holds a stable object
-- locator; the app signs it for display instead of storing expiring signed URLs.
begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('customer-avatars', 'customer-avatars', false, 2097152,
  array['image/jpeg', 'image/png', 'image/webp']::text[]);

grant update (avatar_url) on public.profiles to authenticated;
-- Own-profile SELECT/UPDATE policies from the previous migrations still apply.
-- No access to IDs, roles, other customers' profiles or timestamps is granted.

-- The restrictive boundary also contains older broad Storage policies for this
-- bucket. Other buckets are unaffected. Only the user's UUID directory is valid.
create policy "Customer avatar ownership boundary" on storage.objects
as restrictive for all to public
using (
  bucket_id <> 'customer-avatars' or (
    (storage.foldername(name))[1] = (select auth.uid())::text
    and array_length(storage.foldername(name), 1) = 1
  )
)
with check (
  bucket_id <> 'customer-avatars' or (
    (storage.foldername(name))[1] = (select auth.uid())::text
    and array_length(storage.foldername(name), 1) = 1
    and storage.filename(name) ~ '^[a-f0-9-]{36}\.(jpg|png|webp)$'
  )
);

create policy "Customers upload their own avatars" on storage.objects
for insert to authenticated with check (
  bucket_id = 'customer-avatars'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
create policy "Customers read their own avatars" on storage.objects
for select to authenticated using (
  bucket_id = 'customer-avatars'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
create policy "Customers clean up their own avatars" on storage.objects
for delete to authenticated using (
  bucket_id = 'customer-avatars'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

commit;

-- Read-only verification:
-- select id, public, file_size_limit, allowed_mime_types from storage.buckets
-- where id = 'customer-avatars';
-- Expected: public = false, 2097152 bytes, JPEG/PNG/WebP only.
-- select has_column_privilege('authenticated','public.profiles','avatar_url','UPDATE'); -- true
-- select has_column_privilege('authenticated','public.profiles','id','UPDATE'); -- false

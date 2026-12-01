-- Run once in Supabase SQL Editor AFTER customer_auth_setup.sql.
-- Adds own-profile editing to the existing profiles table; no table is recreated.
-- Only first_name, last_name and phone become editable by customers.
-- IDs, roles, avatar URLs and timestamps remain outside browser update grants.
begin;

alter table public.profiles enable row level security;
revoke update on public.profiles from public, anon, authenticated;
revoke update (id, first_name, last_name, phone, avatar_url, created_at, updated_at)
  on public.profiles from public, anon, authenticated;
grant update (first_name, last_name, phone) on public.profiles to authenticated;

create policy "Profile update ownership boundary" on public.profiles
as restrictive for update to authenticated
using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy "Customers update own contact details" on public.profiles
for update to authenticated
using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- NOT VALID preserves existing rows; updated/new rows must meet these limits.
alter table public.profiles
  add constraint profiles_first_name_length check (char_length(first_name) <= 120) not valid,
  add constraint profiles_last_name_length check (char_length(last_name) <= 120) not valid,
  add constraint profiles_phone_length check (char_length(phone) <= 40) not valid;

create function public.stamp_profile_updated_at() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function public.stamp_profile_updated_at() from public, anon, authenticated;
create trigger tawakkul_profile_updated_at before update on public.profiles
for each row execute function public.stamp_profile_updated_at();

commit;

-- Safe verification (no profile data):
-- select has_column_privilege('authenticated', 'public.profiles', 'first_name', 'UPDATE'); -- true
-- select has_column_privilege('authenticated', 'public.profiles', 'id', 'UPDATE'); -- false
-- select has_column_privilege('authenticated', 'public.profiles', 'avatar_url', 'UPDATE'); -- false

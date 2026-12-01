-- Run the whole file ONCE in Supabase SQL Editor before testing registration.
-- Uses the existing profiles, roles and user_roles tables supplied for this task.
-- Does not recreate tables, change existing users, or grant admin/manager roles.
-- Browser writes to these tables are closed until dedicated editing flows exist.
-- If an existing auth.users INSERT trigger is detected, stop and review its
-- function first. Do not remove it blindly: it may already provision profiles.
begin;

do $$
begin
  if (select count(*) from public.roles where name = 'customer') <> 1 then
    raise exception 'Expected exactly one customer role. Check public.roles before running.';
  end if;
  if exists (
    select 1 from pg_catalog.pg_trigger
    where tgrelid = 'auth.users'::regclass and not tgisinternal and (tgtype & 4) = 4
  ) then
    raise exception 'An auth.users INSERT trigger already exists. Review existing signup provisioning before applying this migration.';
  end if;
end;
$$;

create schema if not exists tawakkul_private;
revoke all on schema tawakkul_private from public, anon, authenticated;

-- Runs only as an Auth INSERT trigger. It needs definer privileges because a
-- confirming signup has no authenticated session yet. No browser can call it.
create function tawakkul_private.provision_customer() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  customer_role_id bigint;
begin
  select id into strict customer_role_id from public.roles where name = 'customer';

  insert into public.profiles (id, first_name, last_name, phone)
  values (
    new.id,
    nullif(left(btrim(new.raw_user_meta_data ->> 'first_name'), 120), ''),
    nullif(left(btrim(new.raw_user_meta_data ->> 'last_name'), 120), ''),
    nullif(left(btrim(new.raw_user_meta_data ->> 'phone'), 40), '')
  );

  -- Never accept a role name or ID from user-editable signup metadata.
  insert into public.user_roles (user_id, role_id) values (new.id, customer_role_id);
  return new;
end;
$$;
revoke all on function tawakkul_private.provision_customer() from public, anon, authenticated;

create trigger tawakkul_provision_customer
after insert on auth.users
for each row execute function tawakkul_private.provision_customer();

alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.roles enable row level security;

revoke all on public.profiles, public.user_roles, public.roles from public, anon, authenticated;
grant select on public.profiles, public.user_roles, public.roles to authenticated;

-- Restrictive policies also constrain older permissive SELECT policies, if any.
create policy "Customer profile ownership boundary" on public.profiles
as restrictive for select to authenticated using ((select auth.uid()) = id);
create policy "Read own customer profile" on public.profiles
for select to authenticated using ((select auth.uid()) = id);

create policy "Customer role ownership boundary" on public.user_roles
as restrictive for select to authenticated using ((select auth.uid()) = user_id);
create policy "Read own role assignments" on public.user_roles
for select to authenticated using ((select auth.uid()) = user_id);

create policy "Assigned role visibility boundary" on public.roles
as restrictive for select to authenticated using (
  exists (select 1 from public.user_roles ur where ur.role_id = roles.id and ur.user_id = (select auth.uid()))
);
create policy "Read assigned role definitions" on public.roles
for select to authenticated using (
  exists (select 1 from public.user_roles ur where ur.role_id = roles.id and ur.user_id = (select auth.uid()))
);

commit;

-- Configure Supabase Authentication > URL Configuration separately:
-- Site URL = your real storefront origin.
-- Redirect URLs must include the storefront's /login?confirmed=1 URL (also your
-- local dev URL, e.g. http://localhost:4201/login?confirmed=1 when testing).
-- Email confirmation remains controlled by Supabase; do not disable it for this.
-- After registering a customer, inspect these safe checks in SQL Editor:
-- select p.id, r.name from public.profiles p
-- join public.user_roles ur on ur.user_id = p.id
-- join public.roles r on r.id = ur.role_id;
-- Expected: the new customer's profile and one customer assignment.
-- Existing users are not backfilled or reclassified by this script.

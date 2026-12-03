-- ONE-TIME MANAGER SETUP (manual, trusted Supabase SQL Editor only).
-- This file has NOT been applied automatically. Never run it from the browser.
-- 1. In Tawakkul Authentication > Users, create the manager with an email and
--    a strong password, or register and confirm the account through the store.
--    Existing customer provisioning must create the matching public.profiles row.
-- 2. Confirm customer_auth_setup migration is already applied. Do not re-run it
--    blindly: it intentionally stops if a signup trigger already exists.
-- 3. Replace REPLACE_WITH_MANAGER_EMAIL below, then run this file in SQL Editor.
--    Passwords stay in Supabase Auth; never store them in profiles or this file.
-- 4. Sign in at /login. The exact role name used by the app is 'manager'.
--    Other signed-in users go to /. Customers cannot self-assign this role.
-- 5. Sign out and test /admin and /admin/dashboard: both must redirect to /login.
--    Sign in as a customer: direct admin navigation must return to /.
--
-- The existing auth migration protects roles/user_roles with RLS and read-only
-- browser grants. This setup refuses to proceed if those basic protections are
-- missing. Review ALL live policies/functions before connecting future admin
-- data: Angular guards protect navigation; each backend operation still needs
-- its own manager authorization through RLS or a trusted server function.
-- Never use user_metadata, a browser flag, or an email comparison for that.
begin;
do $$
declare
  manager_email text := 'REPLACE_WITH_MANAGER_EMAIL';
  manager_user_id uuid;
  manager_role_id bigint;
begin
  if manager_email = 'REPLACE_WITH_MANAGER_EMAIL' then
    raise exception 'Replace REPLACE_WITH_MANAGER_EMAIL with the intended manager email.';
  end if;
  if exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname in ('roles', 'user_roles') and not c.relrowsecurity
  ) then
    raise exception 'Enable and review RLS on roles and user_roles first.';
  end if;
  if has_table_privilege('authenticated', 'public.roles', 'INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated', 'public.user_roles', 'INSERT,UPDATE,DELETE')
    or has_table_privilege('anon', 'public.roles', 'INSERT,UPDATE,DELETE')
    or has_table_privilege('anon', 'public.user_roles', 'INSERT,UPDATE,DELETE')
    or has_any_column_privilege('authenticated', 'public.roles', 'INSERT,UPDATE')
    or has_any_column_privilege('authenticated', 'public.user_roles', 'INSERT,UPDATE')
    or has_any_column_privilege('anon', 'public.roles', 'INSERT,UPDATE')
    or has_any_column_privilege('anon', 'public.user_roles', 'INSERT,UPDATE') then
    raise exception 'Browser role writes are enabled. Review and revoke them before assigning managers.';
  end if;
  select u.id into strict manager_user_id from auth.users u
    join public.profiles p on p.id = u.id
    where lower(u.email) = lower(btrim(manager_email)) and u.email_confirmed_at is not null;
  insert into public.roles (name, description)
    values ('manager', 'Store manager') on conflict (name) do nothing;
  select id into strict manager_role_id from public.roles where name = 'manager';
  insert into public.user_roles (user_id, role_id)
    values (manager_user_id, manager_role_id) on conflict (user_id, role_id) do nothing;
end;
$$;
commit;

-- Verify assignments without exposing passwords or tokens:
select ur.user_id, r.name from public.user_roles ur
join public.roles r on r.id = ur.role_id where r.name = 'manager';
-- Future admin data must check this same trusted assignment, for auth.uid().
